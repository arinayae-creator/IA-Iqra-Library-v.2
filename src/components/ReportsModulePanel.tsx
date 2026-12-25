import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Edit3,
  ExternalLink,
  Eye,
  FileDown,
  FileSpreadsheet,
  Filter,
  Loader2,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
  Users,
  X
} from 'lucide-react';
import {
  BiblioStatusItem,
  isAvailableBiblioStatus,
  isCheckedOutStatus,
  resolveBiblioStatusDescription
} from '../utils/systemAdminSqlGenerator';
import {
  BillingPosState,
  CashFlowBudgetState,
  DEFAULT_BILLING_POS_STATE,
  DEFAULT_CASHFLOW_STATE,
  loadBillingPosData,
  loadCashFlowData
} from '../types/acquisitionFinance';
import { DEFAULT_NOTIFICATION_TEMPLATES } from '../types/systemAdminPortal';
import {
  buildLibraryContactLine,
  computeDocumentFontMetrics,
  getLibraryDocumentSettings,
  resolvePdfFontStack
} from '../utils/libraryDocumentSettings';
import {
  NotificationDeliveryLogEntry,
  SystemUsageLogEntry,
  loadNotificationDeliveryLogs,
  loadSystemUsageLogs
} from '../utils/systemActivityLog';
import {
  DEFAULT_BRANCHES,
  DEFAULT_RESOURCE_TYPES,
  DEFAULT_STORAGE_LOCATIONS
} from './SystemAdminPanel';
import { AttendanceLogEntry, ComputerUsageLogEntry } from './HomePortalView';
import { ComputerUsageReportPanel } from './ComputerUsageReportPanel';
import { BarcodePrintStudio, BarcodeReportType } from './BarcodePrintStudio';
import {
  ChartSeriesItem,
  InfographicDonutCard,
  InfographicHorizontalBarCard,
  InfographicVerticalBarCard,
  ReportKpiStrip
} from './ReportInfographics';
import {
  ReportExportColumn,
  ReportExportPayload,
  downloadReportTablePdf,
  printReportTableA4
} from '../utils/reportPdfExporter';
import {
  STUDENT_DISPLAY_CONFIRM_EVENT,
  StudentLoanConfirmationRecord,
  findLoanConfirmation,
  formatThaiConfirmDateTime,
  loadStudentLoanConfirmations,
  mergeConfirmationRecords,
  readStudentLoanConfirmationsLocal,
  subscribeStudentDisplayMessages
} from '../utils/studentCheckoutDisplay';

function extractPlainTextFromNode(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) {
    return node
      .map(extractPlainTextFromNode)
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (React.isValidElement(node)) {
    const props = (node.props || {}) as { className?: string; children?: React.ReactNode };
    if (typeof props.className === 'string' && props.className.includes('print:hidden')) {
      return '';
    }
    return extractPlainTextFromNode(props.children);
  }
  return '';
}

function isActionOnlyColumn(col: { key: string; label: string }): boolean {
  const k = String(col.key || '').toLowerCase().trim();
  const l = String(col.label || '').trim();
  return k === 'actions' || k === 'action' || l === 'จัดการ' || l === 'ดำเนินการ';
}

interface ReportsModulePanelProps {
  activeSubItemId: string;
  onSelectSubItemId: (id: string) => void;
  books: any[];
  biblioStatuses?: BiblioStatusItem[];
  storageLocations?: any[];
  resourceTypes?: any[];
  branchesList?: any[];
  librarySettings: {
    libraryNameTh?: string;
    libraryNameEn?: string;
    institutionName?: string;
    taxId?: string;
    address?: string;
    phone?: string;
    lineId?: string;
    email?: string;
    centralEmail?: string;
    headerLogoUrl?: string;
    pdfFontFamily?: string;
    pdfFontSize?: number;
  };
  resolvedAccent: string;
  onOpenBookDetail?: (book: any) => void;
  onNavigateToCatalogBib?: (book: any, mode?: 'manage' | 'edit') => void;
  onOpenMemberProfile?: (mbrid: number) => void;
}

interface ReportCircData {
  history: any[];
  members: any[];
  accounts: any[];
  reservations: any[];
  scans: any[];
  damageLostRecords: any[];
}

// ---------------------------------------------------------------------------
// Report Titles Dictionary (Every report ID -> Readable Title & Group)
// ---------------------------------------------------------------------------
const REPORT_META: Record<string, { title: string; group: string; subtitle: string }> = {
  rpt_overview: { title: 'ภาพรวมระบบรายงานห้องสมุด', group: 'ภาพรวม', subtitle: 'สรุปสถิติทรัพยากร สมาชิก การยืม-คืน การเข้าใช้ห้องสมุด และสถานะการเงินแบบเรียลไทม์' },
  rpt_res_summary: { title: 'รายงานสรุปข้อมูลเกี่ยวกับทรัพยากรสารสนเทศ', group: 'ทรัพยากรสารสนเทศ', subtitle: 'ภาพรวมจำนวนชื่อเรื่อง จำนวนสำเนา สถานะพร้อมบริการ ถูกยืม ซ่อม และสูญหาย' },
  rpt_res_by_type: { title: 'รายงานทรัพยากรทั้งหมดในระบบแยกตามประเภท', group: 'ทรัพยากรสารสนเทศ', subtitle: 'จำแนกจำนวนรายการและสัดส่วนตามประเภททรัพยากรสารสนเทศ (คลิกดูรายการในแต่ละประเภทได้)' },
  rpt_res_by_category: { title: 'รายงานทรัพยากรทั้งหมดในระบบแยกตามหมวดหมู่', group: 'ทรัพยากรสารสนเทศ', subtitle: 'จำแนกจำนวนรายการตามหมวดหมู่และสถานที่จัดเก็บ (คลิกดูรายการในแต่ละหมวดได้)' },
  rpt_res_by_year: { title: 'รายงานทรัพยากรทั้งหมดในระบบแยกตามปีที่จัดพิมพ์หรือเผยแพร่', group: 'ทรัพยากรสารสนเทศ', subtitle: 'แจกแจงจำนวนทรัพยากรตามปีพิมพ์ (รวบเลขเล่ม เช่น 2561 ล.1, 2561 ล.2 เป็นปี 2561 เดียวกัน)' },
  rpt_res_copy_search: { title: 'สืบค้นสำเนา', group: 'ทรัพยากรสารสนเทศ', subtitle: 'ตรวจสอบรายการสำเนา เลขทะเบียน บาร์โค้ด และสาขาที่จัดเก็บ' },
  rpt_res_latest_imports: { title: 'รายงานทรัพยากรที่นำเข้าล่าสุด', group: 'ทรัพยากรสารสนเทศ', subtitle: 'เรียงลำดับทรัพยากรสารสนเทศที่ลงทะเบียนล่าสุด' },
  rpt_res_all_bibs: { title: 'รายงานรายการบรรณานุกรมทั้งหมด', group: 'ทรัพยากรสารสนเทศ', subtitle: 'ทะเบียนรายการบรรณานุกรมทั้งหมดในระบบห้องสมุด' },
  rpt_res_bib_views: { title: 'รายงานการเข้าชมรายการบรรณานุกรม', group: 'ทรัพยากรสารสนเทศ', subtitle: 'สถิติจำนวนครั้งการเปิดดูรายละเอียดหนังสือจากผู้ใช้งาน OPAC' },
  rpt_res_repair_list: { title: 'รายงานรายการทรัพยากรซ่อม', group: 'ทรัพยากรสารสนเทศ', subtitle: 'รายการทรัพยากรที่มีสถานภาพชำรุด / รอซ่อมแซม' },
  rpt_res_status_lost_damaged: { title: 'รายงานสถานภาพทรัพยากร (หาย/ชำรุด)', group: 'ทรัพยากรสารสนเทศ', subtitle: 'สรุปรายการหนังสือสูญหายและหนังสือชำรุดพร้อมมูลค่า' },
  rpt_res_keywords: { title: 'รายงานคำค้น', group: 'ทรัพยากรสารสนเทศ', subtitle: 'คำค้นหาที่ผู้ใช้บริการสืบค้นผ่านหน้า OPAC' },
  rpt_res_failed_imports: { title: 'ทรัพยากรสารสนเทศที่นำเข้าไม่สำเร็จ', group: 'ทรัพยากรสารสนเทศ', subtitle: 'รายการทรัพยากรที่มีข้อมูลสำคัญไม่ครบถ้วน (เช่น ไม่มี ISBN/ผู้แต่ง/เลขเรียก)' },
  rpt_res_no_cover: { title: 'ทรัพยากรสารสนเทศที่ไม่มีภาพปก', group: 'ทรัพยากรสารสนเทศ', subtitle: 'รายการหนังสือที่ยังไม่มีภาพปกเพื่อใช้ดึงปกเพิ่มเติม' },
  rpt_res_system_usage: { title: 'รายงานการใช้งานระบบ', group: 'ทรัพยากรสารสนเทศ', subtitle: 'ประวัติการสแกนหน้าปกและกิจกรรมผู้ดูแลระบบ' },
  rpt_res_computer_usage: { title: 'รายงานสถิติการใช้งานคอมพิวเตอร์', group: 'ทรัพยากรสารสนเทศ', subtitle: 'สถิติการลงชื่อเข้าใช้บริการคอมพิวเตอร์ ค้นหา กรองประเภท ระดับชั้น ช่วงวันที่ ส่งออก Excel และพิมพ์สรุปรายงาน' },
  rpt_res_line_email_logs: { title: 'รายงานการส่งไลน์/อีเมล์', group: 'ทรัพยากรสารสนเทศ', subtitle: 'รายการแจ้งเตือนและการกำหนดค่าการส่งข้อความผ่าน LINE และอีเมล' },

  rpt_mbr_fine_check: { title: 'ตรวจสอบยอดค่าปรับสมาชิก', group: 'สมาชิกห้องสมุด', subtitle: 'ตรวจสอบยอดค่าปรับค้างชำระและประวัติการชำระเงินของสมาชิกแต่ละราย' },
  rpt_mbr_borrow_return_history: { title: 'รายงานประวัติการยืม - คืนของสมาชิก', group: 'สมาชิกห้องสมุด', subtitle: 'ประวัติการยืมและคืนแยกตามรายชื่อสมาชิก' },
  rpt_mbr_by_status: { title: 'รายงานตามสถานะของสมาชิก', group: 'สมาชิกห้องสมุด', subtitle: 'สรุปสมาชิกแยกตามสถานะใช้งานปกติ / ยกเลิก-ระงับ และประเภทสมาชิก' },
  rpt_mbr_top_borrowers_dept: { title: 'รายงานการวิเคราะห์รายชื่อผู้ใช้บริการยืมแยกตามหน่วยงานมากที่สุด', group: 'สมาชิกห้องสมุด', subtitle: 'วิเคราะห์หน่วยงาน/ระดับชั้นที่มีสถิติการยืมสูงสุด' },
  rpt_mbr_circ_items: { title: 'รายการยืม-คืน', group: 'สมาชิกห้องสมุด', subtitle: 'ตารางรายการทรัพยากรที่กำลังถูกยืม-คืนในปัจจุบัน' },
  rpt_mbr_no_photo: { title: 'รายงานสมาชิกที่ไม่มีรูปภาพโปรไฟล์', group: 'สมาชิกห้องสมุด', subtitle: 'รายชื่อสมาชิกที่ยังไม่มีภาพโปรไฟล์สำหรับพิมพ์บัตรสมาชิก' },

  rpt_bor_history_all: { title: 'ประวัติย้อนหลังการยืม - คืนทรัพยากรสารสนเทศ', group: 'การยืม', subtitle: 'ประวัติธุรกรรมการยืมและรับคืนทรัพยากรทั้งหมดตามช่วงเวลา' },
  rpt_bor_never_borrowed: { title: 'รายงานทรัพยากรที่ไม่ถูกยืม', group: 'การยืม', subtitle: 'หนังสือในคลังที่ยังไม่เคยมีการยืมออกในประวัติระบบ' },
  rpt_bor_checkout_history: { title: 'ประวัติย้อนหลังการยืมทรัพยากรสารสนเทศ', group: 'การยืม', subtitle: 'รายการยืมออกทั้งหมดพร้อมกำหนดส่งคืน' },
  rpt_bor_rec_summary: { title: 'รายงานสรุปจำนวนการยืมหนังสือแนะนำ', group: 'การยืม', subtitle: 'ยอดการยืมหนังสือที่ติดสถานะหนังสือแนะนำ' },
  rpt_bor_rec_monthly: { title: 'รายงานการยืมหนังสือแนะนำประจำแต่ละเดือน', group: 'การยืม', subtitle: 'สถิติการยืมหนังสือแนะนำรายเดือน' },
  rpt_bor_popular_books: { title: 'รายงานทรัพยากรห้องสมุดยอดนิยม', group: 'การยืม', subtitle: 'จัดอันดับหนังสือที่มีสถิติถูกยืมสูงสุด' },
  rpt_bor_top_readers: { title: 'รายงานยอดนักอ่าน', group: 'การยืม', subtitle: 'จัดอันดับสมาชิกที่มีจำนวนครั้งการยืมหนังสือมากที่สุด' },
  rpt_bor_renewed: { title: 'รายงานทรัพยากรที่ถูกยืมต่อ', group: 'การยืม', subtitle: 'รายการทรัพยากรที่มีการต่ออายุการยืม (Renewal)' },
  rpt_bor_long_term: { title: 'รายงานการยืมระยะยาว', group: 'การยืม', subtitle: 'รายการที่ยืมต่อเนื่องนานกว่า 14 วัน' },

  rpt_ret_history: { title: 'ประวัติย้อนหลังการคืนทรัพยากรสารสนเทศ', group: 'การคืน', subtitle: 'รายการทรัพยากรที่นำมาส่งคืนเข้าสู่ระบบแล้ว' },
  rpt_ret_overdue: { title: 'รายงานทรัพยากรที่เกินกำหนด', group: 'การคืน', subtitle: 'หนังสือที่กำลังถูกยืมอยู่และเลยวันกำหนดส่งคืน' },

  rpt_hld_current: { title: 'รายการจองปัจจุบัน', group: 'การจอง', subtitle: 'รายชื่อสมาชิกที่กำลังจองหนังสือปัจจุบันและยังไม่ได้ยืมหรือรับหนังสือจอง' },
  rpt_hld_history: { title: 'ประวัติย้อนหลังการจองทรัพยากรห้องสมุด', group: 'การจอง', subtitle: 'ประวัติย้อนหลังรายการที่เคยทำการจองทรัพยากรทั้งหมด' },

  rpt_att_dept_dashboard: { title: 'แดชบอร์ดสถิติการเข้าใช้ห้องสมุดแยกตามระดับชั้น/แผนก', group: 'ผู้เข้าใช้บริการ', subtitle: 'สรุปจำนวนผู้เข้าใช้ห้องสมุดจำแนกตามระดับชั้นและหน่วยงาน' },
  rpt_att_by_time: { title: 'รายงานสถิติการเข้าใช้ห้องสมุดแยกตามเวลา', group: 'ผู้เข้าใช้บริการ', subtitle: 'การกระจายตัวของผู้เข้าใช้บริการตามช่วงเวลาในวัน' },
  rpt_att_count: { title: 'รายงานจำนวนผู้เข้าใช้บริการห้องสมุด', group: 'ผู้เข้าใช้บริการ', subtitle: 'สรุปยอดผู้เข้าใช้บริการรายวัน (คน / ครั้ง)' },
  rpt_att_member_list: { title: 'รายงานรายชื่อสมาชิกเข้าใช้บริการห้องสมุด', group: 'ผู้เข้าใช้บริการ', subtitle: 'บันทึกเวลาเข้าห้องสมุดรายบุคคลทั้งหมด' },
  rpt_att_member_summary: { title: 'รายงานรายชื่อและจำนวนเข้าใช้บริการห้องสมุด', group: 'ผู้เข้าใช้บริการ', subtitle: 'สรุปจำนวนครั้งการเข้าใช้บริการสะสมของสมาชิกแต่ละราย' },

  rpt_cht_service_overview: { title: 'กราฟสถิติการให้บริการห้องสมุด', group: 'กราฟสถิติการให้บริการ', subtitle: 'กราฟเปรียบเทียบสถิติการยืม การคืน และการเข้าใช้ห้องสมุด' },
  rpt_cht_service_table: { title: 'สถิติการให้บริการห้องสมุด', group: 'กราฟสถิติการให้บริการ', subtitle: 'ตารางสรุปตัวเลขการให้บริการรายเดือนเปรียบเทียบย้อนหลัง' },
  rpt_cht_returns_monthly: { title: 'กราฟสถิติการให้บริการคืนจำแนกตามเดือน', group: 'กราฟสถิติการให้บริการ', subtitle: 'แผนภูมิแสดงยอดการรับคืนหนังสือแยกตามเดือน' },
  rpt_cht_borrows_monthly: { title: 'กราฟสถิติการให้บริการยืมจำแนกตามเดือน', group: 'กราฟสถิติการให้บริการ', subtitle: 'แผนภูมิแสดงยอดการยืมออกหนังสือแยกตามเดือน' },
  rpt_cht_borrows_dept: { title: 'กราฟสถิติการให้บริการยืมจำแนกตามหน่วยงาน', group: 'กราฟสถิติการให้บริการ', subtitle: 'แผนภูมิแสดงสถิติการยืมจำแนกตามหน่วยงาน / ระดับชั้น' },
  rpt_cht_by_type: { title: 'กราฟสถิติการให้บริการจำแนกแยกตามประเภท', group: 'กราฟสถิติการให้บริการ', subtitle: 'แผนภูมิแสดงสถิติการยืมและจำนวนหนังสือแยกตามประเภททรัพยากร' },
  rpt_cht_by_category: { title: 'กราฟสถิติการให้บริการจำแนกแยกตามหมวดหมู่', group: 'กราฟสถิติการให้บริการ', subtitle: 'แผนภูมิแสดงสถิติทรัพยากรและบริการแยกตามหมวดหมู่จัดเก็บ' },

  rpt_bcd_horizontal: { title: 'พิมพ์บาร์โค๊ดแนวนอน', group: 'งานพิมพ์บาร์โค๊ด', subtitle: 'สร้างและสั่งพิมพ์สติกเกอร์บาร์โค้ดหนังสือแบบแนวนอน (Code 128)' },
  rpt_bcd_qr_4col: { title: 'พิมพ์ QRcode 4col.', group: 'งานพิมพ์บาร์โค๊ด', subtitle: 'พิมพ์ป้ายรหัส QR Code แบบ 4 คอลัมน์ต่อแถว' },
  rpt_bcd_qr_5col: { title: 'พิมพ์ QRcode 5col.', group: 'งานพิมพ์บาร์โค๊ด', subtitle: 'พิมพ์ป้ายรหัส QR Code แบบ 5 คอลัมน์ต่อแถว' },
  rpt_bcd_vertical: { title: 'พิมพ์บาร์โค๊ดแนวตั้ง', group: 'งานพิมพ์บาร์โค๊ด', subtitle: 'พิมพ์ป้ายบาร์โค้ดแนวตั้งสำหรับติดสันหรือขอบปกหนังสือ' },
  rpt_bcd_callno: { title: 'พิมพ์เลขเรียกหนังสือ', group: 'งานพิมพ์บาร์โค๊ด', subtitle: 'พิมพ์ป้ายเลขเรียกหนังสือมาตรฐาน (Call Number Spine Label)' },
  rpt_bcd_callno_color: { title: 'พิมพ์เลขเรียกหนังสือ (แถบสี)', group: 'งานพิมพ์บาร์โค๊ด', subtitle: 'พิมพ์ป้ายเลขเรียกหนังสือพร้อมแถบสีประจำหมวดสถานที่จัดเก็บ' },

  rpt_fin_member_fines: { title: 'รายงานตรวจสอบยอดค่าปรับสมาชิก', group: 'จัดหา/จัดซื้อ/การเงิน', subtitle: 'สรุปยอดตั้งหนี้ค่าปรับ ยอดชำระแล้ว และยอดค้างชำระคงเหลือรายสมาชิก' },
  rpt_fin_accounting_receipts: { title: 'รายงานการรับเงินฝ่ายบัญชี', group: 'จัดหา/จัดซื้อ/การเงิน', subtitle: 'ทะเบียนรายรับฝ่ายบัญชีจากค่าปรับสมาชิก POS และใบเสร็จรับเงิน' },
  rpt_fin_treasury_deposit: { title: 'รายงานใบนำเงินส่งกองคลัง', group: 'จัดหา/จัดซื้อ/การเงิน', subtitle: 'สรุปยอดนำส่งกองคลังแยกตามช่องทางเงินสด โอน และ QR Payment พร้อมปิดรอบประจำวัน' }
};

const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

function safeNumber(val: any): number {
  const n = Number(String(val ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Merge publication year variants such as "2561 ล.1", "2561 ล.2", "2561 ล.3"
 * into the single canonical year "2561".
 */
function normalizePublicationYear(raw: any): string {
  const s = String(raw ?? '').trim();
  if (!s || s === '-' || s === '0') return 'ไม่ระบุปีพิมพ์';
  if (/^ม\.?\s*ป\.?\s*ป\.?/.test(s)) return 'ม.ป.ป.';
  const yearMatch = s.match(/(?:^|[^\d])((?:19|20|24|25|26)\d{2})(?:[^\d]|$)/);
  if (yearMatch) {
    return yearMatch[1];
  }
  const stripped = s
    .replace(/\s*(?:ล\.?|เล่ม|ฉ\.?|ฉบับที่|v\.?|vol\.?)\s*\d*.*$/i, '')
    .replace(/^[\[\(]+|[\]\)]+$/g, '')
    .trim();
  return stripped || 'ไม่ระบุปีพิมพ์';
}

function formatThaiDateTime(raw?: string | null): string {
  const str = String(raw || '').trim();
  if (!str) return '-';
  const dt = new Date(str);
  if (Number.isNaN(dt.getTime())) {
    return str.slice(0, 16).replace('T', ' ');
  }
  return dt.toLocaleString('th-TH', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatThaiShortDateTimeSlash(raw?: string | null): string {
  const str = String(raw || '').trim();
  if (!str) return '-';
  const dt = new Date(str);
  if (Number.isNaN(dt.getTime())) {
    return str.slice(0, 16).replace('T', ' ');
  }
  const datePart = dt.toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
  const timePart = dt.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  return `${datePart}/${timePart} น.`;
}

function formatDurationInSystem(raw?: string | null): string {
  const str = String(raw || '').trim();
  if (!str) return '-';
  const dt = new Date(str);
  if (Number.isNaN(dt.getTime())) return '-';
  const now = new Date();
  if (dt.getTime() > now.getTime()) return 'วันนี้';

  let years = now.getFullYear() - dt.getFullYear();
  let months = now.getMonth() - dt.getMonth();
  let days = now.getDate() - dt.getDate();

  if (days < 0) {
    months -= 1;
    const prevMonthLastDay = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    days += prevMonthLastDay;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const parts: string[] = [];
  if (years > 0) parts.push(`${years} ปี`);
  if (months > 0) parts.push(`${months} เดือน`);
  if (days > 0 || parts.length === 0) parts.push(`${days} วัน`);
  if (years === 0 && months === 0 && days === 0) return 'วันนี้ (< 1 วัน)';
  return parts.join(' ');
}

function formatThaiShortDateTime(raw?: string | null, includeTime = true): string {
  const str = String(raw || '').trim();
  if (!str) return '-';
  const dt = new Date(str);
  if (Number.isNaN(dt.getTime())) {
    return str.slice(0, 16).replace('T', ' ');
  }
  const day = dt.getDate();
  const month = THAI_MONTHS[dt.getMonth()] || '';
  const beYear = dt.getFullYear() > 2400 ? dt.getFullYear() : dt.getFullYear() + 543;
  if (!includeTime || /^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return `${day} ${month} ${beYear}`;
  }
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${day} ${month} ${beYear}/${hh}:${mm} น.`;
}

function formatDurationBetween(startRaw?: string | null, endRaw?: string | null): { label: string; totalDays: number } {
  const sStr = String(startRaw || '').trim();
  if (!sStr) return { label: '-', totalDays: 0 };
  const startDt = new Date(sStr);
  if (Number.isNaN(startDt.getTime())) return { label: '-', totalDays: 0 };
  const endDt = endRaw && !Number.isNaN(new Date(endRaw).getTime()) ? new Date(endRaw) : new Date();
  if (endDt.getTime() < startDt.getTime()) return { label: '0 วัน', totalDays: 0 };

  const totalDays = Math.floor((endDt.getTime() - startDt.getTime()) / 86400000);
  let years = endDt.getFullYear() - startDt.getFullYear();
  let months = endDt.getMonth() - startDt.getMonth();
  let days = endDt.getDate() - startDt.getDate();

  if (days < 0) {
    months -= 1;
    const prevMonthLastDay = new Date(endDt.getFullYear(), endDt.getMonth(), 0).getDate();
    days += prevMonthLastDay;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const parts: string[] = [];
  if (years > 0) parts.push(`${years} ปี`);
  if (months > 0) parts.push(`${months} เดือน`);
  if (days > 0 || parts.length === 0) parts.push(`${days} วัน`);
  return { label: parts.join(' '), totalDays };
}

/**
 * Group reader degree/department for "รายงานยอดนักอ่าน":
 * - "ประถมศึกษาปีที่ 3/1", "ประถมศึกษาปีที่ 3/2" -> "ประถมศึกษาปีที่ 3"
 * - "มัธยมศึกษาปีที่ 1/2" -> "มัธยมศึกษาปีที่ 1", "อนุบาลปีที่ 2/1" -> "อนุบาลปีที่ 2"
 * - Exempted (keep ungrouped): ศิษย์เก่า (ลาออก), นักศึกษา, จบการศึกษา
 * - All remaining positions/departments -> "บุคลากร"
 */
function classifyReaderGroup(rawDegree?: string | null, rawClass?: string | null): string {
  const deg = String(rawDegree || '').trim();
  const cls = String(rawClass || '').trim();
  const combined = `${deg} ${cls}`.trim();
  if (!deg || deg === '-') {
    if (/ศิษย์เก่า|ลาออก/.test(cls)) return cls;
    if (/นักศึกษา/.test(cls)) return 'นักศึกษา';
    if (/จบการศึกษา/.test(cls)) return 'จบการศึกษา';
    return 'บุคลากร';
  }

  // Exempted categories — keep exact label without grouping into บุคลากร
  if (/ศิษย์เก่า|ลาออก/.test(deg)) return deg;
  if (/นักศึกษา/.test(deg)) return deg;
  if (/จบการศึกษา/.test(deg)) return deg;

  // Grade-level matching (strip "/room")
  const primaryMatch = deg.match(/ประถม(?:ศึกษา)?(?:ปีที่)?\s*(\d+)/);
  if (primaryMatch) return `ประถมศึกษาปีที่ ${primaryMatch[1]}`;
  const shortPrimaryMatch = deg.match(/^ป\.?\s*(\d+)/);
  if (shortPrimaryMatch) return `ประถมศึกษาปีที่ ${shortPrimaryMatch[1]}`;

  const secondaryMatch = deg.match(/มัธยม(?:ศึกษา)?(?:ปีที่)?\s*(\d+)/);
  if (secondaryMatch) return `มัธยมศึกษาปีที่ ${secondaryMatch[1]}`;
  const shortSecondaryMatch = deg.match(/^ม\.?\s*(\d+)/);
  if (shortSecondaryMatch) return `มัธยมศึกษาปีที่ ${shortSecondaryMatch[1]}`;

  const kinderMatch = deg.match(/อนุบาล(?:ปีที่)?\s*(\d+)/);
  if (kinderMatch) return `อนุบาลปีที่ ${kinderMatch[1]}`;
  const shortKinderMatch = deg.match(/^อ\.?\s*(\d+)/);
  if (shortKinderMatch) return `อนุบาลปีที่ ${shortKinderMatch[1]}`;
  if (/เตรียมอนุบาล/.test(deg)) return 'เตรียมอนุบาล';

  const vocMatch = deg.match(/(ปวช\.?|ปวส\.?)\s*(\d+)/);
  if (vocMatch) return `${vocMatch[1].replace(/\.?$/, '.')} ${vocMatch[2]}`;

  if (/ศิษย์เก่า|ลาออก/.test(combined)) return deg;
  if (/นักศึกษา/.test(combined)) return 'นักศึกษา';
  if (/จบการศึกษา/.test(combined)) return 'จบการศึกษา';

  return 'บุคลากร';
}

const LONG_TERM_DURATION_OPTIONS: Array<{ days: number; label: string }> = [
  { days: 14, label: '14 วัน' },
  { days: 30, label: '1 เดือน' },
  { days: 90, label: '3 เดือน' },
  { days: 180, label: '6 เดือน' },
  ...Array.from({ length: 20 }, (_, i) => ({
    days: (i + 1) * 365,
    label: `${i + 1} ปี`
  }))
];

function matchesPeriodFilter(dateStr: string | null | undefined, period: '' | 'day' | 'week' | 'month'): boolean {
  if (!period) return true;
  const s = String(dateStr || '').trim();
  if (!s) return false;
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return false;
  const now = new Date();
  if (period === 'day') {
    return (
      dt.getFullYear() === now.getFullYear() &&
      dt.getMonth() === now.getMonth() &&
      dt.getDate() === now.getDate()
    );
  }
  if (period === 'week') {
    const startOfWindow = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    return dt.getTime() >= startOfWindow.getTime() && dt.getTime() <= now.getTime() + 86400000;
  }
  if (period === 'month') {
    return dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth();
  }
  return true;
}

export const ReportsModulePanel: React.FC<ReportsModulePanelProps> = ({
  activeSubItemId,
  onSelectSubItemId,
  books,
  biblioStatuses,
  storageLocations = [],
  resourceTypes = [],
  branchesList = [],
  librarySettings,
  resolvedAccent,
  onOpenBookDetail,
  onNavigateToCatalogBib,
  onOpenMemberProfile
}) => {
  const reportId = REPORT_META[activeSubItemId] ? activeSubItemId : 'rpt_overview';
  const meta = REPORT_META[reportId];

  const [circData, setCircData] = useState<ReportCircData>({
    history: [],
    members: [],
    accounts: [],
    reservations: [],
    scans: [],
    damageLostRecords: []
  });
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceLogEntry[]>(() => {
    try {
      const saved = localStorage.getItem('iab_library_attendance_logs');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [computerUsageLogs, setComputerUsageLogs] = useState<ComputerUsageLogEntry[]>(() => {
    try {
      const saved = localStorage.getItem('iab_computer_usage_logs');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [systemUsageLogs, setSystemUsageLogs] = useState<SystemUsageLogEntry[]>(() =>
    loadSystemUsageLogs()
  );
  const [notificationDeliveryLogs, setNotificationDeliveryLogs] = useState<NotificationDeliveryLogEntry[]>(() =>
    loadNotificationDeliveryLogs()
  );
  const [cashFlowState, setCashFlowState] = useState<CashFlowBudgetState>(DEFAULT_CASHFLOW_STATE);
  const [, setPosState] = useState<BillingPosState>(DEFAULT_BILLING_POS_STATE);
  const [studentLoanConfirmations, setStudentLoanConfirmations] = useState<StudentLoanConfirmationRecord[]>(() =>
    readStudentLoanConfirmationsLocal()
  );
  const [isLoading, setIsLoading] = useState(false);

  // Common Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [filterResourceType, setFilterResourceType] = useState('');
  const [filterStorageLocation, setFilterStorageLocation] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterBranch, setFilterBranch] = useState('');

  // Report-specific Filter States
  const [periodFilter, setPeriodFilter] = useState<'' | 'day' | 'week' | 'month'>('');
  const [readerGroupFilter, setReaderGroupFilter] = useState('');
  const [longTermMinDays, setLongTermMinDays] = useState<number>(14);
  const [longTermStatusFilter, setLongTermStatusFilter] = useState<'' | 'active' | 'returned'>('');
  const [fineMinAmount, setFineMinAmount] = useState<string>('');
  const [fineStatusFilter, setFineStatusFilter] = useState<'' | 'no_fine' | 'has_history'>('');
  const [fineDegreeFilter, setFineDegreeFilter] = useState<string>('');
  const [fineMemberClassFilter, setFineMemberClassFilter] = useState<string>('');
  const [tableSort, setTableSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);

  // Pagination, PDF & Full-Print States
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [isPrintAllRows, setIsPrintAllRows] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const latestTableSnapshotRef = useRef<{
    columns: ReportExportColumn[];
    rows: string[][];
  } | null>(null);

  // Interactive group drilldown (table-only mode)
  const [drilldownGroup, setDrilldownGroup] = useState<{
    title: string;
    subtitle: string;
    books: any[];
  } | null>(null);

  // Popular Book & Renewed Book History Modals
  const [popularBookHistoryModal, setPopularBookHistoryModal] = useState<{
    title: string;
    barcode: string;
    records: Array<{
      member_name: string;
      member_barcode: string;
      mbrid: number;
      checkout_dt: string;
      due_back_dt: string;
      return_dt: string;
    }>;
  } | null>(null);

  const [renewedBookHistoryModal, setRenewedBookHistoryModal] = useState<{
    title: string;
    barcode: string;
    records: Array<{
      queueNo: number;
      member_name: string;
      member_barcode: string;
      mbrid: number;
      renewal_count: number;
      renew_dt: string;
    }>;
  } | null>(null);

  // Notification recipient detail modal
  const [notifRecipientsModal, setNotifRecipientsModal] = useState<{
    templateTitle: string;
    channels: string[];
    recipients: Array<{
      recipientName: string;
      recipientBarcode: string;
      channel: string;
      recipientContact: string;
      bookTitle: string;
      status: string;
      sentAt: string;
    }>;
  } | null>(null);

  // Member inline edit modal (rpt_mbr_no_photo)
  const [editingMemberModal, setEditingMemberModal] = useState<any | null>(null);
  const [memberEditForm, setMemberEditForm] = useState<{
    pre_name: string;
    first_name: string;
    last_name: string;
    class: string;
    degree: string;
    home_phone: string;
    email: string;
    image_url: string;
    is_active: string;
  }>({
    pre_name: '',
    first_name: '',
    last_name: '',
    class: '',
    degree: '',
    home_phone: '',
    email: '',
    image_url: '',
    is_active: 'Y'
  });
  const [isSavingMemberEdit, setIsSavingMemberEdit] = useState(false);
  const [memberSaveFeedback, setMemberSaveFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    setDrilldownGroup(null);
    setTableSort(null);
    setPeriodFilter('');
    setReaderGroupFilter('');
    setLongTermStatusFilter('');
    setFineMinAmount('');
    setFineStatusFilter('');
    setFineDegreeFilter('');
    setFineMemberClassFilter('');
  }, [reportId]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    reportId,
    searchQuery,
    startDate,
    endDate,
    filterResourceType,
    filterStorageLocation,
    filterStatus,
    filterBranch,
    periodFilter,
    readerGroupFilter,
    longTermMinDays,
    longTermStatusFilter,
    fineMinAmount,
    fineStatusFilter,
    fineDegreeFilter,
    fineMemberClassFilter,
    tableSort,
    drilldownGroup,
    pageSize
  ]);

  useEffect(() => {
    const onBeforePrint = () => setIsPrintAllRows(true);
    const onAfterPrint = () => setIsPrintAllRows(false);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);

    const onUsageUpdated = () => setSystemUsageLogs(loadSystemUsageLogs());
    const onNotifUpdated = () => setNotificationDeliveryLogs(loadNotificationDeliveryLogs());
    window.addEventListener('iab_system_usage_updated', onUsageUpdated);
    window.addEventListener('iab_notification_delivery_updated', onNotifUpdated);

    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      window.removeEventListener('iab_system_usage_updated', onUsageUpdated);
      window.removeEventListener('iab_notification_delivery_updated', onNotifUpdated);
    };
  }, []);

  const loadAllReportData = async () => {
    setIsLoading(true);
    try {
      const [circRes, attRes, pcRes, cfData, posData, confirmRecords] = await Promise.all([
        fetch(`/api/reports/circulation-data?_t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json()).catch(() => null),
        fetch('/api/attendance', { cache: 'no-store' }).then(r => r.json()).catch(() => null),
        fetch('/api/computer-usage', { cache: 'no-store' }).then(r => r.json()).catch(() => null),
        loadCashFlowData().catch(() => DEFAULT_CASHFLOW_STATE),
        loadBillingPosData().catch(() => DEFAULT_BILLING_POS_STATE),
        loadStudentLoanConfirmations(true).catch(() => readStudentLoanConfirmationsLocal())
      ]);
      if (circRes?.success) {
        setCircData({
          history: circRes.history || [],
          members: circRes.members || [],
          accounts: circRes.accounts || [],
          reservations: circRes.reservations || [],
          scans: circRes.scans || [],
          damageLostRecords: circRes.damageLostRecords || []
        });
      }
      if (attRes?.success && Array.isArray(attRes.logs)) {
        setAttendanceLogs(attRes.logs);
      }
      if (pcRes?.success && Array.isArray(pcRes.logs)) {
        setComputerUsageLogs(pcRes.logs);
      }
      setCashFlowState(cfData);
      setPosState(posData);
      if (Array.isArray(confirmRecords)) {
        setStudentLoanConfirmations(prev => mergeConfirmationRecords(confirmRecords, prev));
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAllReportData();
    const handleFinanceSync = () => {
      void loadAllReportData();
    };
    const handleConfirmSync = () => {
      loadStudentLoanConfirmations(true)
        .then(records => {
          if (Array.isArray(records)) {
            setStudentLoanConfirmations(prev => mergeConfirmationRecords(records, prev));
          }
        })
        .catch(() => {});
    };
    const unsubStudentDisplay = subscribeStudentDisplayMessages(msg => {
      if (msg.type === 'STUDENT_CONFIRMED' && Array.isArray(msg.records)) {
        setStudentLoanConfirmations(prev => mergeConfirmationRecords(msg.records, prev));
      }
    });
    window.addEventListener('iab-member-account-updated', handleFinanceSync);
    window.addEventListener('iab-cashflow-updated', handleFinanceSync);
    window.addEventListener('iab-billing-pos-updated', handleFinanceSync);
    window.addEventListener('iab-book-status-updated', handleFinanceSync);
    window.addEventListener(STUDENT_DISPLAY_CONFIRM_EVENT, handleConfirmSync);
    return () => {
      unsubStudentDisplay();
      window.removeEventListener('iab-member-account-updated', handleFinanceSync);
      window.removeEventListener('iab-cashflow-updated', handleFinanceSync);
      window.removeEventListener('iab-billing-pos-updated', handleFinanceSync);
      window.removeEventListener('iab-book-status-updated', handleFinanceSync);
      window.removeEventListener(STUDENT_DISPLAY_CONFIRM_EVENT, handleConfirmSync);
    };
  }, []);

  const getHistoryRowConfirmation = (r: any) =>
    findLoanConfirmation(studentLoanConfirmations, {
      mbrid: r.mbrid,
      memberBarcode: r.member_barcode,
      memberName: r.member_name,
      bookId: r.book_id || r.bibid,
      bookBarcode: r.book_barcode || r.copyid,
      checkoutDate: r.checkout_dt || r.status_begin_dt
    });

  const renderStudentConfirmCell = (r: any) => {
    const confirmRec = getHistoryRowConfirmation(r);
    if (!confirmRec) {
      return <span className="text-slate-300 dark:text-slate-600">-</span>;
    }
    return (
      <span
        title={`ผู้ยืมกดยืนยันด้วยตนเองเมื่อ ${formatThaiConfirmDateTime(confirmRec.confirmedAt)}`}
        className="inline-flex items-center justify-center text-emerald-600 dark:text-emerald-400"
      >
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span className="sr-only">✓</span>
      </span>
    );
  };

  const exportRowsToExcel = (rows: Array<Record<string, any>>, filenamePrefix: string) => {
    if (!rows || rows.length === 0) return;
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Report');
    const stamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `${filenamePrefix}_${stamp}.xlsx`);
  };

  const inDateRange = (dateStr?: string | null) => {
    if (!startDate && !endDate) return true;
    const d = String(dateStr || '').slice(0, 10);
    if (!d) return false;
    if (startDate && d < startDate) return false;
    if (endDate && d > endDate) return false;
    return true;
  };

  // Lookup maps for matching books & members by id / copyid / bibid / barcode (defensive fallback)
  const holdLookupMaps = useMemo(() => {
    const hashPosInt = (str: string): number => {
      let hash = 2166136261;
      for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
      return 100000000 + (Math.abs(hash) % 1900000000);
    };

    const bookById = new Map<string, any>();
    const bookByCopyId = new Map<number, any>();
    const bookByBibCopy = new Map<string, any>();
    const bookByBibId = new Map<number, any>();
    const bookByBarcode = new Map<string, any>();

    for (const b of books) {
      const idStr = String(b?.id || '').trim();
      if (idStr && !bookById.has(idStr)) bookById.set(idStr, b);

      const rawAcc = String(b?.accession_no || b?.barcode || '').trim();
      const rawBar = String(b?.barcode || '').trim();
      for (const code of [rawAcc, rawBar]) {
        const clean = code.toLowerCase();
        if (clean && !bookByBarcode.has(clean)) bookByBarcode.set(clean, b);
        const stripped = clean.replace(/^0+/, '');
        if (stripped && !bookByBarcode.has(stripped)) bookByBarcode.set(stripped, b);
      }

      const digits = rawAcc.replace(/\D/g, '');
      const parsedNum = digits.length > 0 && digits.length <= 10 ? parseInt(digits, 10) : 0;
      const copyidShort = digits.length > 0 && digits.length <= 8 ? parseInt(digits, 10) : 0;
      const idHash = idStr ? hashPosInt(idStr) : 0;
      const primaryCopyId = copyidShort > 0 ? copyidShort : idHash || parsedNum;
      const bibKey = String(b?.isbn || b?.title || idStr || primaryCopyId).trim().toLowerCase();
      const bibid = b?.isbn || b?.title ? hashPosInt(bibKey) : primaryCopyId;

      for (const cid of [primaryCopyId, parsedNum, idHash]) {
        if (cid > 0 && !Number.isNaN(cid)) {
          if (!bookByCopyId.has(cid)) bookByCopyId.set(cid, b);
          if (bibid > 0 && !bookByBibCopy.has(`${bibid}_${cid}`)) bookByBibCopy.set(`${bibid}_${cid}`, b);
        }
      }
      if (bibid > 0 && !bookByBibId.has(bibid)) bookByBibId.set(bibid, b);
    }

    const memberById = new Map<number, any>();
    const memberByBarcode = new Map<string, any>();
    for (const m of circData.members || []) {
      const mid = Number(m?.mbrid || 0);
      if (mid > 0 && !memberById.has(mid)) memberById.set(mid, m);
      const mb = String(m?.barcode_nmbr || '').trim().toLowerCase();
      if (mb && !memberByBarcode.has(mb)) memberByBarcode.set(mb, m);
    }

    return { bookById, bookByCopyId, bookByBibCopy, bookByBibId, bookByBarcode, memberById, memberByBarcode };
  }, [books, circData.members]);

  // Helper: Find a full book object from catalog for linking straight to หน้าจัดการบรรณานุกรม
  const findBookRecord = (candidate: {
    id?: any;
    book_id?: any;
    bibid?: any;
    copyid?: any;
    accession_no?: any;
    book_barcode?: any;
    barcode?: any;
    title?: any;
    book_title?: any;
  }) => {
    if (candidate && (candidate as any).call_number !== undefined && (candidate as any).id && !String((candidate as any).id).startsWith('hold_')) {
      return candidate;
    }
    const targetId = String(candidate?.book_id || (candidate?.id && !String(candidate.id).startsWith('hold_') ? candidate.id : '') || '').trim();
    if (targetId && holdLookupMaps.bookById.has(targetId)) {
      return holdLookupMaps.bookById.get(targetId);
    }
    const bid = Number(candidate?.bibid || 0);
    const cid = Number(candidate?.copyid || 0);
    if (bid > 0 && cid > 0 && holdLookupMaps.bookByBibCopy.has(`${bid}_${cid}`)) {
      return holdLookupMaps.bookByBibCopy.get(`${bid}_${cid}`);
    }
    if (cid > 0 && holdLookupMaps.bookByCopyId.has(cid)) {
      return holdLookupMaps.bookByCopyId.get(cid);
    }
    const targetBarcode = String(candidate?.book_barcode || candidate?.accession_no || candidate?.barcode || '').trim().toLowerCase();
    if (targetBarcode) {
      const byBar =
        holdLookupMaps.bookByBarcode.get(targetBarcode) ||
        holdLookupMaps.bookByBarcode.get(targetBarcode.replace(/^0+/, ''));
      if (byBar) return byBar;
    }
    if (bid > 0 && holdLookupMaps.bookByBibId.has(bid)) {
      return holdLookupMaps.bookByBibId.get(bid);
    }
    const targetTitle = String(candidate?.book_title || candidate?.title || '').trim().toLowerCase();
    return (
      books.find(b => targetTitle && String(b.title || '').trim().toLowerCase() === targetTitle) ||
      null
    );
  };

  const handleOpenCatalogBib = (bookLike: any) => {
    const resolved = findBookRecord(bookLike) || bookLike;
    if (onNavigateToCatalogBib && resolved) {
      onNavigateToCatalogBib(resolved, 'manage');
    } else if (resolved) {
      onOpenBookDetail?.(resolved);
    }
  };

  const handleEditCatalogBib = (bookLike: any) => {
    const resolved = findBookRecord(bookLike) || bookLike;
    if (onNavigateToCatalogBib && resolved) {
      onNavigateToCatalogBib(resolved, 'edit');
    } else if (resolved) {
      onOpenBookDetail?.(resolved);
    }
  };

  const renderCatalogBookTitleLink = (bookLike: any, displayTitle?: string) => {
    const titleText = displayTitle || bookLike?.title || bookLike?.book_title || '-';
    const resolved = findBookRecord(bookLike);
    if (!resolved && !onNavigateToCatalogBib) {
      return <span className="font-semibold text-slate-900 dark:text-slate-100">{titleText}</span>;
    }
    return (
      <span className="inline-flex items-center gap-1.5 group">
        <button
          type="button"
          onClick={() => handleOpenCatalogBib(resolved || bookLike)}
          className="text-left font-bold text-blue-700 dark:text-blue-300 hover:text-amber-700 dark:hover:text-amber-300 hover:underline cursor-pointer transition"
          title="คลิกเพื่อไปยังหน้าจัดการบรรณานุกรมของรายการนี้"
        >
          {titleText}
        </button>
        {resolved && onOpenBookDetail && (
          <button
            type="button"
            onClick={() => onOpenBookDetail(resolved)}
            className="opacity-60 hover:opacity-100 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer print:hidden"
            title="ดูรายละเอียดหน้า OPAC"
          >
            <ExternalLink className="w-3 h-3" />
          </button>
        )}
      </span>
    );
  };

  // Global Filter Options (Resource Type, Storage Location, Status, Branch)
  const resourceTypeOptions = useMemo(() => {
    const set = new Set<string>();
    const list = resourceTypes.length > 0 ? resourceTypes : DEFAULT_RESOURCE_TYPES;
    for (const rt of list) {
      const label = String(rt?.description || rt?.name || rt || '').trim();
      if (label) set.add(label);
    }
    for (const b of books) {
      const label = String(b.resource_type || '').trim();
      if (label && label !== '-') set.add(label);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [books, resourceTypes]);

  const storageLocationOptions = useMemo(() => {
    const set = new Set<string>();
    const list = storageLocations.length > 0 ? storageLocations : DEFAULT_STORAGE_LOCATIONS;
    for (const loc of list) {
      const label = String(loc?.description || loc?.name || loc || '').trim();
      if (label) set.add(label);
    }
    for (const b of books) {
      const label = String(b.storage_location || b.category || '').trim();
      if (label && label !== '-') set.add(label);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [books, storageLocations]);

  const statusOptions = useMemo(() => {
    const set = new Set<string>();
    if (Array.isArray(biblioStatuses)) {
      for (const st of biblioStatuses) {
        const d = String(st?.description || '').trim();
        if (d) set.add(d);
      }
    }
    for (const b of books) {
      const d = resolveBiblioStatusDescription(b.status, biblioStatuses).trim();
      if (d) set.add(d);
    }
    return Array.from(set);
  }, [books, biblioStatuses]);

  const branchOptions = useMemo(() => {
    const set = new Set<string>();
    const list = branchesList.length > 0 ? branchesList : DEFAULT_BRANCHES;
    for (const br of list) {
      const label = String(br?.description || br?.name || br || '').trim();
      if (label) set.add(label);
    }
    for (const b of books) {
      const label = String(b.library_branch || '').trim();
      if (label && label !== '-') set.add(label);
    }
    return Array.from(set);
  }, [books, branchesList]);

  const defaultBranchLabel = branchOptions[0] || 'สาขาห้องสมุดอิกเราะอฺ';

  // Lookup storage location color map for category charts
  const storageColorLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const loc of storageLocations) {
      const desc = String(loc?.description || loc?.name || '').trim();
      if (desc && loc?.color1 && !loc?.noColor) {
        map.set(desc, String(loc.color1));
      }
    }
    return map;
  }, [storageLocations]);

  // Apply the 4 Global Filters across Books & History
  const filteredBooks = useMemo(() => {
    return books.filter(b => {
      if (filterResourceType) {
        const rt = String(b.resource_type || '').trim();
        if (rt !== filterResourceType) return false;
      }
      if (filterStorageLocation) {
        const loc = String(b.storage_location || b.category || '').trim();
        if (loc !== filterStorageLocation) return false;
      }
      if (filterStatus) {
        const st = resolveBiblioStatusDescription(b.status, biblioStatuses).trim();
        if (st !== filterStatus) return false;
      }
      if (filterBranch) {
        const br = String(b.library_branch || defaultBranchLabel).trim();
        if (br !== filterBranch) return false;
      }
      return true;
    });
  }, [books, filterResourceType, filterStorageLocation, filterStatus, filterBranch, biblioStatuses, defaultBranchLabel]);

  const filteredHistory = useMemo(() => {
    return circData.history.filter(h => {
      if (filterResourceType && String(h.resource_type || '').trim() !== filterResourceType) return false;
      if (filterStorageLocation && String(h.storage_location || '').trim() !== filterStorageLocation) return false;
      if (filterBranch) {
        const br = String(h.library_branch || defaultBranchLabel).trim();
        if (br !== filterBranch) return false;
      }
      if (filterStatus) {
        const hDesc = String(h.status_description || '').trim();
        const linkedBook = findBookRecord(h);
        const bkDesc = linkedBook ? resolveBiblioStatusDescription(linkedBook.status, biblioStatuses).trim() : '';
        if (hDesc !== filterStatus && bkDesc !== filterStatus) return false;
      }
      return true;
    });
  }, [circData.history, filterResourceType, filterStorageLocation, filterBranch, filterStatus, books, biblioStatuses, defaultBranchLabel]);

  // Borrow counts & latest status change date per book from circulation history
  const bookActivityLookup = useMemo(() => {
    const borrowCounts = new Map<string, number>();
    const latestStatusDt = new Map<string, string>();

    for (const h of circData.history) {
      const idKey = h.book_id ? `id:${String(h.book_id)}` : '';
      const barKey = h.book_barcode ? `bar:${String(h.book_barcode).trim().toLowerCase()}` : '';
      const cd = String(h.status_cd || '').toLowerCase();
      const dt = String(h.status_begin_dt || '').trim();

      if (['out', 'rnw'].includes(cd)) {
        if (idKey) borrowCounts.set(idKey, (borrowCounts.get(idKey) || 0) + 1);
        if (barKey) borrowCounts.set(barKey, (borrowCounts.get(barKey) || 0) + 1);
      }

      if (dt) {
        if (idKey && (!latestStatusDt.has(idKey) || dt > String(latestStatusDt.get(idKey)))) {
          latestStatusDt.set(idKey, dt);
        }
        if (barKey && (!latestStatusDt.has(barKey) || dt > String(latestStatusDt.get(barKey)))) {
          latestStatusDt.set(barKey, dt);
        }
      }
    }

    return { borrowCounts, latestStatusDt };
  }, [circData.history]);

  const getBookBorrowCount = (b: any): number => {
    const idCount = b?.id ? bookActivityLookup.borrowCounts.get(`id:${String(b.id)}`) || 0 : 0;
    const rawBar = String(b?.accession_no || b?.barcode || '').trim().toLowerCase();
    const barCount = rawBar ? bookActivityLookup.borrowCounts.get(`bar:${rawBar}`) || 0 : 0;
    return Math.max(idCount, barCount, Number(b?.borrow_count || 0));
  };

  const getBookStatusUpdatedAt = (b: any): string => {
    const idDt = b?.id ? bookActivityLookup.latestStatusDt.get(`id:${String(b.id)}`) : '';
    const rawBar = String(b?.accession_no || b?.barcode || '').trim().toLowerCase();
    const barDt = rawBar ? bookActivityLookup.latestStatusDt.get(`bar:${rawBar}`) : '';
    return b?.status_updated_at || b?.updated_at || idDt || barDt || b?.created_at || '';
  };

  // Derived Datasets (using filteredBooks & filteredHistory)
  const bookStats = useMemo(() => {
    let available = 0;
    let checkedOut = 0;
    let damagedRepair = 0;
    let lost = 0;
    let noCover = 0;

    for (const b of filteredBooks) {
      const desc = resolveBiblioStatusDescription(b.status, biblioStatuses);
      const lower = desc.toLowerCase();
      if (isCheckedOutStatus(desc, biblioStatuses)) checkedOut++;
      else if (lower.includes('หาย') || lower.includes('lost')) lost++;
      else if (lower.includes('ชำรุด') || lower.includes('ซ่อม') || lower.includes('mend') || lower.includes('dmg')) damagedRepair++;
      else if (isAvailableBiblioStatus(desc, biblioStatuses)) available++;

      const cov = String(b.cover_image || '').trim();
      if (!cov || cov === '-' || cov.includes('default-cover')) noCover++;
    }
    return { total: filteredBooks.length, available, checkedOut, damagedRepair, lost, noCover };
  }, [filteredBooks, biblioStatuses]);

  const checkoutHistory = useMemo(
    () =>
      filteredHistory.filter(
        h => ['out', 'rnw'].includes(String(h.status_cd || '').toLowerCase()) && inDateRange(h.status_begin_dt)
      ),
    [filteredHistory, startDate, endDate]
  );

  const returnHistory = useMemo(
    () =>
      filteredHistory.filter(
        h => ['in', 'crt'].includes(String(h.status_cd || '').toLowerCase()) && inDateRange(h.status_begin_dt)
      ),
    [filteredHistory, startDate, endDate]
  );

  const overdueBooks = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    return filteredBooks
      .filter(b => {
        if (!isCheckedOutStatus(b.status, biblioStatuses)) return false;
        const due = String(b.due_date || b.due_back_dt || '').slice(0, 10);
        return due && due < todayIso;
      })
      .map(b => {
        const due = String(b.due_date || b.due_back_dt || '').slice(0, 10);
        const days = Math.max(1, Math.floor((Date.now() - new Date(due).getTime()) / 86400000));
        return { ...b, overdueDays: days, dueStr: due };
      });
  }, [filteredBooks, biblioStatuses]);

  const buildActiveFilterSummary = (): string[] => {
    const parts: string[] = [];
    if (searchQuery.trim()) parts.push(`คำค้น: "${searchQuery.trim()}"`);
    if (reportId === 'rpt_hld_current') {
      return parts;
    }
    if (startDate || endDate) parts.push(`ช่วงวันที่: ${startDate || '...'} ถึง ${endDate || '...'}`);
    if (reportId === 'rpt_mbr_fine_check' || reportId === 'rpt_fin_member_fines') {
      if (fineMinAmount) parts.push(`ยอดคงเหลือขั้นต่ำ: ${fineMinAmount} บาท`);
      if (fineStatusFilter) {
        parts.push(
          `สถานะค่าปรับ: ${fineStatusFilter === 'no_fine' ? 'ไม่มีค่าปรับ' : 'มีประวัติรายการค่าปรับ'}`
        );
      }
      if (fineMemberClassFilter) parts.push(`ประเภทสมาชิก: ${fineMemberClassFilter}`);
      if (fineDegreeFilter) parts.push(`ระดับชั้น/หน่วยงาน: ${fineDegreeFilter}`);
    } else if (reportId === 'rpt_bor_top_readers') {
      if (periodFilter) {
        parts.push(`ช่วงเวลา: ${periodFilter === 'day' ? 'รายวัน' : periodFilter === 'week' ? 'สัปดาห์' : 'เดือน'}`);
      }
      if (readerGroupFilter) parts.push(`กลุ่มระดับชั้น: ${readerGroupFilter}`);
    } else if (reportId === 'rpt_bor_long_term') {
      if (periodFilter) {
        parts.push(`ช่วงเวลา: ${periodFilter === 'day' ? 'รายวัน' : periodFilter === 'week' ? 'สัปดาห์' : 'เดือน'}`);
      }
      parts.push(`ยืมมากกว่า ${longTermMinDays} วัน`);
      if (longTermStatusFilter) {
        parts.push(`สถานะ: ${longTermStatusFilter === 'active' ? 'อยู่ระหว่างการยืม' : 'คืนแล้ว'}`);
      }
    } else {
      if (filterResourceType) parts.push(`ประเภททรัพยากร: ${filterResourceType}`);
      if (filterStorageLocation) parts.push(`สถานที่จัดเก็บ: ${filterStorageLocation}`);
      if (filterStatus) parts.push(`สถานภาพ: ${filterStatus}`);
      if (filterBranch) parts.push(`สาขา: ${filterBranch}`);
    }
    return parts;
  };

  const buildReportExportPayload = (overrideSnapshot?: {
    columns: ReportExportColumn[];
    rows: string[][];
  }): ReportExportPayload | null => {
    const snap = overrideSnapshot || latestTableSnapshotRef.current;
    if (!snap || snap.columns.length === 0) return null;
    const docCfg = getLibraryDocumentSettings(librarySettings);
    return {
      reportId,
      title: drilldownGroup ? drilldownGroup.title : meta.title,
      group: meta.group,
      institutionName: docCfg.institutionName,
      taxId: docCfg.taxId,
      libraryName: docCfg.libraryNameTh,
      librarySubtitle: docCfg.libraryNameEn,
      branchName: filterBranch || defaultBranchLabel || 'ห้องสมุดกลาง',
      logoUrl: docCfg.headerLogoUrl,
      address: docCfg.address,
      phone: docCfg.phone,
      lineId: docCfg.lineId,
      email: docCfg.email,
      pdfFontFamily: docCfg.pdfFontFamily,
      pdfFontSize: docCfg.pdfFontSize,
      filterSummary: buildActiveFilterSummary(),
      columns: snap.columns,
      rows: snap.rows
    };
  };

  const handlePrintA4Report = async (overrideSnapshot?: {
    columns: ReportExportColumn[];
    rows: string[][];
  }) => {
    const payload = buildReportExportPayload(overrideSnapshot);
    if (payload) {
      await printReportTableA4(payload);
      return;
    }
    setIsPrintAllRows(true);
    setTimeout(() => {
      window.print();
    }, 80);
  };

  const handleDownloadPdfReport = async (overrideSnapshot?: {
    columns: ReportExportColumn[];
    rows: string[][];
  }) => {
    const payload = buildReportExportPayload(overrideSnapshot);
    if (!payload || isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    try {
      await downloadReportTablePdf(payload);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Resolve member mbrid from barcode/name/id so clicking member names navigates cleanly to member profile
  const resolveMemberMbrid = (candidate: { mbrid?: any; member_barcode?: any; borrower_id?: any; member_name?: any; borrower_name?: any }): number => {
    const directId = Number(candidate?.mbrid || 0);
    if (directId > 0) return directId;
    const targetBar = String(candidate?.member_barcode || candidate?.borrower_id || '').trim().toLowerCase();
    if (targetBar) {
      const m = circData.members.find(
        mem =>
          String(mem.barcode_nmbr || '').trim().toLowerCase() === targetBar ||
          String(mem.mbrid || '').trim() === targetBar
      );
      if (m?.mbrid) return Number(m.mbrid);
    }
    const targetName = String(candidate?.member_name || candidate?.borrower_name || '').trim().toLowerCase();
    if (targetName && targetName !== '-') {
      const m = circData.members.find(mem => {
        const full1 = `${mem.pre_name && mem.pre_name !== 'ไม่ระบุ' ? mem.pre_name : ''}${mem.first_name || ''} ${mem.last_name || ''}`.trim().toLowerCase();
        const full2 = `${mem.first_name || ''} ${mem.last_name || ''}`.trim().toLowerCase();
        return full1 === targetName || full2 === targetName || full1.includes(targetName) || targetName.includes(full2);
      });
      if (m?.mbrid) return Number(m.mbrid);
    }
    return 0;
  };

  const renderMemberProfileLink = (candidate: any, displayLabel?: string) => {
    const label = displayLabel || candidate?.member_name || candidate?.borrower_name || '-';
    if (!label || label === '-') return <span className="text-slate-400">-</span>;
    const mbrid = resolveMemberMbrid(candidate);
    if (mbrid > 0 && onOpenMemberProfile) {
      return (
        <button
          type="button"
          onClick={() => onOpenMemberProfile(mbrid)}
          className="text-left font-bold text-blue-700 dark:text-blue-300 hover:text-amber-700 dark:hover:text-amber-300 hover:underline cursor-pointer transition"
          title="คลิกเพื่อเปิดข้อมูลสมาชิก"
        >
          {label}
        </button>
      );
    }
    return <span className="font-semibold text-slate-800 dark:text-slate-100">{label}</span>;
  };

  // Reader group options for rpt_bor_top_readers
  const readerGroupOptions = useMemo(() => {
    const set = new Set<string>();
    for (const m of circData.members) {
      set.add(classifyReaderGroup(m.degree || m.academy || m.workplace, m.class));
    }
    for (const h of circData.history) {
      if (h.member_degree || h.member_class) {
        set.add(classifyReaderGroup(h.member_degree, h.member_class));
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [circData.members, circData.history]);

  // Filter options for member fine reports (rpt_mbr_fine_check & rpt_fin_member_fines)
  const fineDegreeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const m of circData.members) {
      const deg = String(m.degree || m.academy || m.workplace || '').trim();
      if (deg && deg !== '-') set.add(deg);
    }
    for (const a of circData.accounts) {
      const deg = String(a.member_degree || '').trim();
      if (deg && deg !== '-') set.add(deg);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th', { numeric: true }));
  }, [circData.members, circData.accounts]);

  const fineMemberClassOptions = useMemo(() => {
    const set = new Set<string>();
    for (const m of circData.members) {
      const cls = String(m.class || '').trim();
      if (cls && cls !== '-') set.add(cls);
    }
    for (const a of circData.accounts) {
      const cls = String(a.member_class || '').trim();
      if (cls && cls !== '-') set.add(cls);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [circData.members, circData.accounts]);

  // Resolve lost/damaged reporter (ชื่อผู้แจ้งหาย) for rpt_res_status_lost_damaged
  const resolveLostReporterInfo = (book: any): { name: string; mbrid: number; member_barcode: string } => {
    const bookIdNum = Number(book?.id || 0);
    const normBar = String(book?.accession_no || book?.barcode || '').trim().toLowerCase();
    const normTitle = String(book?.title || '').trim().toLowerCase();

    // 1. Check member_damage_lost records (newest first)
    if (Array.isArray(circData.damageLostRecords) && circData.damageLostRecords.length > 0) {
      const sorted = [...circData.damageLostRecords].sort((a, b) =>
        String(b?.reported_at || b?.created_at || '').localeCompare(String(a?.reported_at || a?.created_at || ''))
      );
      const matched = sorted.find(rec => {
        if (bookIdNum > 0 && Number(rec?.book_id || 0) === bookIdNum) return true;
        const rBar = String(rec?.barcode || rec?.accession_no || '').trim().toLowerCase();
        if (normBar && rBar && rBar === normBar) return true;
        const rTitle = String(rec?.title || '').trim().toLowerCase();
        if (normTitle && rTitle && rTitle === normTitle) return true;
        return false;
      });
      if (matched && String(matched.member_name || '').trim()) {
        return {
          name: String(matched.member_name).trim(),
          mbrid: Number(matched.mbrid || 0),
          member_barcode: String(matched.member_barcode || '').trim()
        };
      }
    }

    // 2. Fallback to book.borrower_name if present
    const directBorrower = String(book?.borrower_name || '').trim();
    if (directBorrower && directBorrower !== '-') {
      return {
        name: directBorrower,
        mbrid: Number(book?.borrower_id || 0),
        member_barcode: String(book?.borrower_barcode || '').trim()
      };
    }

    // 3. Check member_account entries referencing lost/damaged + book barcode or title
    if (Array.isArray(circData.accounts) && circData.accounts.length > 0) {
      const accMatch = circData.accounts.find(acc => {
        const desc = String(acc?.description || '').toLowerCase();
        const cat = String(acc?.account_category || '').toLowerCase();
        const isLostOrDmg = /(หาย|สูญหาย|ชำรุด|lost|damage)/.test(desc) || /(หาย|ชำรุด)/.test(cat);
        if (!isLostOrDmg) return false;
        if (normBar && desc.includes(normBar)) return true;
        if (normTitle && normTitle.length >= 4 && desc.includes(normTitle)) return true;
        return false;
      });
      if (accMatch && String(accMatch.member_name || '').trim()) {
        return {
          name: String(accMatch.member_name).trim(),
          mbrid: Number(accMatch.mbrid || 0),
          member_barcode: String(accMatch.member_barcode || '').trim()
        };
      }
    }

    // 4. Fallback to latest circulation history record for this book
    if (Array.isArray(circData.history) && circData.history.length > 0) {
      const histMatch = circData.history.find(h => {
        if (bookIdNum > 0 && Number(h?.book_id || 0) === bookIdNum) return true;
        const hBar = String(h?.book_barcode || '').trim().toLowerCase();
        if (normBar && hBar && hBar === normBar) return true;
        return false;
      });
      if (histMatch && String(histMatch.member_name || '').trim()) {
        return {
          name: String(histMatch.member_name).trim(),
          mbrid: Number(histMatch.mbrid || 0),
          member_barcode: String(histMatch.member_barcode || '').trim()
        };
      }
    }

    return { name: '-', mbrid: 0, member_barcode: '' };
  };

  // -------------------------------------------------------------------------
  // Generic Report Table Renderer Helper (with Pagination, Sorting & A4 Print Support)
  // -------------------------------------------------------------------------
  const renderDataTable = (
    columns: Array<{
      key: string;
      label: string;
      align?: 'left' | 'center' | 'right';
      render?: (row: any, idx: number) => React.ReactNode;
      sortValue?: (row: any) => string | number;
    }>,
    rows: any[],
    exportMapper: (row: any, idx: number) => Record<string, any>,
    options?: { enableColumnSort?: boolean }
  ) => {
    const q = searchQuery.trim().toLowerCase();
    const searchedRows = q
      ? rows.filter(r => JSON.stringify(r).toLowerCase().includes(q))
      : rows;

    const enableSort = Boolean(options?.enableColumnSort);
    let filteredRows = searchedRows;
    if (enableSort && tableSort) {
      const sortCol = columns.find(c => c.key === tableSort.key);
      if (sortCol) {
        filteredRows = [...searchedRows].sort((a, b) => {
          const va = sortCol.sortValue ? sortCol.sortValue(a) : a?.[sortCol.key] ?? '';
          const vb = sortCol.sortValue ? sortCol.sortValue(b) : b?.[sortCol.key] ?? '';
          let cmp = 0;
          if (typeof va === 'number' && typeof vb === 'number') {
            cmp = va - vb;
          } else {
            cmp = String(va ?? '').localeCompare(String(vb ?? ''), 'th', { numeric: true });
          }
          return tableSort.dir === 'asc' ? cmp : -cmp;
        });
      }
    }

    const toggleColumnSort = (colKey: string) => {
      setTableSort(prev => {
        if (!prev || prev.key !== colKey) return { key: colKey, dir: 'asc' };
        if (prev.dir === 'asc') return { key: colKey, dir: 'desc' };
        return null;
      });
    };

    const totalRows = filteredRows.length;
    const effectiveSize = isPrintAllRows || pageSize === 0 ? Math.max(1, totalRows) : pageSize;
    const totalPages = Math.max(1, Math.ceil(totalRows / effectiveSize));
    const safePage = Math.min(Math.max(1, currentPage), totalPages);
    const startIdx = isPrintAllRows || pageSize === 0 ? 0 : (safePage - 1) * pageSize;
    const visibleRows =
      isPrintAllRows || pageSize === 0
        ? filteredRows
        : filteredRows.slice(startIdx, startIdx + pageSize);

    // Build compact page number list
    const pageButtons: Array<number | 'ellipsis'> = [];
    if (totalPages <= 7) {
      for (let p = 1; p <= totalPages; p++) pageButtons.push(p);
    } else {
      pageButtons.push(1);
      if (safePage > 3) pageButtons.push('ellipsis');
      for (let p = Math.max(2, safePage - 1); p <= Math.min(totalPages - 1, safePage + 1); p++) {
        pageButtons.push(p);
      }
      if (safePage < totalPages - 2) pageButtons.push('ellipsis');
      pageButtons.push(totalPages);
    }

    // Build clean table-only snapshot (filtered & sorted rows currently displayed in the table) for PDF & A4 Print
    const printableCols = columns.filter(col => !isActionOnlyColumn(col));
    const tableExportSnapshot = {
      columns: printableCols.map(col => ({
        label: col.label,
        align: col.align
      })),
      rows: filteredRows.map((row, idx) =>
        printableCols.map(col => {
          const text = col.render
            ? extractPlainTextFromNode(col.render(row, idx))
            : String(row[col.key] ?? '-');
          return text || '-';
        })
      )
    };
    latestTableSnapshotRef.current = tableExportSnapshot;

    return (
      <div className="space-y-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden print:rounded-none print:border-slate-400 print:shadow-none print:bg-white">
          <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3 print:hidden">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                พบข้อมูลทั้งหมด {totalRows.toLocaleString()} รายการ
              </span>
              {totalRows > 0 && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  (แสดง {(startIdx + 1).toLocaleString()}–{Math.min(startIdx + visibleRows.length, totalRows).toLocaleString()})
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 mr-1">
                <span>แสดงหน้าละ:</span>
                <select
                  value={pageSize}
                  onChange={e => setPageSize(Number(e.target.value))}
                  className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={0}>ทั้งหมด</option>
                </select>
              </div>
              <button
                type="button"
                disabled={filteredRows.length === 0}
                onClick={() => exportRowsToExcel(filteredRows.map(exportMapper), reportId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer disabled:opacity-40"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>ส่งออก Excel</span>
              </button>
              <button
                type="button"
                disabled={filteredRows.length === 0 || isGeneratingPdf}
                onClick={() => void handleDownloadPdfReport(tableExportSnapshot)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer disabled:opacity-40"
                title="ดาวน์โหลดไฟล์ PDF เฉพาะข้อมูลในตารางพร้อมหัวกระดาษมาตรฐาน"
              >
                {isGeneratingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileDown className="w-3.5 h-3.5" />
                )}
                <span>{isGeneratingPdf ? 'กำลังสร้าง PDF...' : 'ดาวน์โหลด PDF'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handlePrintA4Report(tableExportSnapshot)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-bold transition cursor-pointer"
                title="พิมพ์เฉพาะข้อมูลในตารางขนาด A4 พร้อมหัวกระดาษมาตรฐาน"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>พิมพ์รายงาน (A4)</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[620px] print:overflow-visible print:max-h-none">
            <table className="w-full text-left text-xs border-collapse print:text-[11px] report-printable-table">
              <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80 sticky top-0 z-10 print:static print:table-header-group">
                <tr>
                  <th className="py-3 px-3 font-bold w-12 text-center border-b border-slate-200 dark:border-slate-700/80">#</th>
                  {columns.map(col => {
                    const isSorted = enableSort && tableSort?.key === col.key;
                    return (
                      <th
                        key={col.key}
                        className={`py-3 px-3 font-bold whitespace-nowrap border-b border-slate-200 dark:border-slate-700/80 ${
                          col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                        }`}
                      >
                        {enableSort ? (
                          <button
                            type="button"
                            onClick={() => toggleColumnSort(col.key)}
                            className={`inline-flex items-center gap-1.5 hover:text-amber-700 dark:hover:text-amber-300 transition cursor-pointer ${
                              col.align === 'right' ? 'flex-row-reverse' : ''
                            }`}
                            title={`เรียงข้อมูลตาม ${col.label}`}
                          >
                            <span>{col.label}</span>
                            {isSorted ? (
                              tableSort?.dir === 'asc' ? (
                                <ArrowUp className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 print:hidden" />
                              ) : (
                                <ArrowDown className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 print:hidden" />
                              )
                            ) : (
                              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0 print:hidden" />
                            )}
                          </button>
                        ) : (
                          col.label
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 print:divide-slate-200">
                {visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={columns.length + 1} className="py-12 text-center text-slate-400">
                      ไม่พบข้อมูลในเงื่อนไขที่เลือก
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((row, idx) => {
                    const globalIdx = startIdx + idx;
                    const rowKey = `${row.id ?? row.transid ?? row.copyid ?? row.mbrid ?? 'row'}_${globalIdx}`;
                    return (
                      <tr key={rowKey} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition-colors break-inside-avoid">
                        <td className="py-2.5 px-3 text-center text-slate-500 dark:text-slate-400 tabular-nums">{globalIdx + 1}</td>
                        {columns.map(col => (
                          <td
                            key={col.key}
                            className={`py-2.5 px-3 ${
                              col.align === 'right' ? 'text-right tabular-nums' : col.align === 'center' ? 'text-center' : 'text-left'
                            }`}
                          >
                            {col.render ? col.render(row, globalIdx) : String(row[col.key] ?? '-')}
                          </td>
                        ))}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {totalRows > 0 && pageSize !== 0 && totalPages > 1 && (
            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3 print:hidden">
              <span className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                หน้า <strong className="text-slate-900 dark:text-slate-100">{safePage}</strong> จาก <strong className="text-slate-900 dark:text-slate-100">{totalPages}</strong> (ทั้งหมด {totalRows.toLocaleString()} รายการ)
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage(1)}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                  title="หน้าแรก"
                >
                  <ChevronsLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                  title="หน้าก่อนหน้า"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                {pageButtons.map((btn, i) =>
                  btn === 'ellipsis' ? (
                    <span key={`el-${i}`} className="px-2 text-xs text-slate-400">
                      ...
                    </span>
                  ) : (
                    <button
                      key={btn}
                      type="button"
                      onClick={() => setCurrentPage(btn)}
                      className={`min-w-[30px] h-[30px] px-2 rounded-lg text-xs font-bold transition cursor-pointer tabular-nums ${
                        btn === safePage
                          ? 'bg-slate-900 dark:bg-slate-700 text-white shadow-xs'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {btn}
                    </button>
                  )
                )}
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                  title="หน้าถัดไป"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage(totalPages)}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                  title="หน้าสุดท้าย"
                >
                  <ChevronsRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  // -------------------------------------------------------------------------
  // Interactive SVG Chart Renderer for Grp 7 (กราฟสถิติการให้บริการ)
  // -------------------------------------------------------------------------
  const renderBarChartSection = (
    title: string,
    series: Array<{ label: string; value: number; secondary?: number }>,
    primaryLabel = 'จำนวนรายการ',
    secondaryLabel?: string,
    onBarClick?: (item: ChartSeriesItem) => void
  ) => {
    const totalPrimary = series.reduce((s, i) => s + i.value, 0);
    const totalSecondary = series.reduce((s, i) => s + (i.secondary || 0), 0);
    const peak = series.reduce(
      (best, cur) => (cur.value > best.value ? cur : best),
      series[0] || { label: '-', value: 0 }
    );

    return (
      <div className="space-y-5">
        <ReportKpiStrip
          resolvedAccent={resolvedAccent}
          items={[
            { label: `รวม${primaryLabel}`, value: totalPrimary.toLocaleString(), sub: `${series.length} กลุ่มข้อมูล` },
            ...(secondaryLabel
              ? [{ label: `รวม${secondaryLabel}`, value: totalSecondary.toLocaleString(), accent: '#0d9488' }]
              : []),
            { label: 'กลุ่มที่มีสถิติสูงสุด', value: `${peak.value.toLocaleString()}`, sub: peak.label, accent: '#3b82f6' },
            {
              label: 'ค่าเฉลี่ยต่อกลุ่ม',
              value: (series.length > 0 ? totalPrimary / series.length : 0).toFixed(1),
              accent: '#8b5cf6'
            }
          ]}
        />

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="xl:col-span-2">
            <InfographicVerticalBarCard
              title={title}
              series={series}
              primaryLabel={primaryLabel}
              secondaryLabel={secondaryLabel}
              resolvedAccent={resolvedAccent}
              onItemClick={onBarClick}
            />
          </div>
          <InfographicDonutCard
            title="สัดส่วนเปรียบเทียบ (%)"
            items={[...series].sort((a, b) => b.value - a.value).slice(0, 7)}
            centerValue={totalPrimary.toLocaleString()}
            onItemClick={onBarClick}
          />
        </div>

        {renderDataTable(
          [
            { key: 'label', label: 'รายการจำแนก' },
            { key: 'value', label: primaryLabel, align: 'right', render: r => r.value.toLocaleString() },
            ...(secondaryLabel
              ? [{ key: 'secondary', label: secondaryLabel, align: 'right' as const, render: (r: any) => Number(r.secondary || 0).toLocaleString() }]
              : [])
          ],
          series,
          r => ({ รายการจำแนก: r.label, [primaryLabel]: r.value, ...(secondaryLabel ? { [secondaryLabel]: r.secondary || 0 } : {}) })
        )}
      </div>
    );
  };

  // Reusable helper for book-list status + storage charts
  const renderBookSubsetCharts = (subset: any[], labelPrefix: string) => {
    let avail = 0;
    let out = 0;
    let other = 0;
    const locMap = new Map<string, number>();

    for (const b of subset) {
      const desc = resolveBiblioStatusDescription(b.status, biblioStatuses).toLowerCase();
      if (isCheckedOutStatus(b.status, biblioStatuses)) out++;
      else if (desc.includes('หาย') || desc.includes('ชำรุด') || desc.includes('ซ่อม') || desc.includes('lost') || desc.includes('mend')) other++;
      else avail++;

      const loc = String(b.storage_location || b.category || 'ไม่ระบุหมวดหมู่').trim();
      locMap.set(loc, (locMap.get(loc) || 0) + 1);
    }

    const topLocs: ChartSeriesItem[] = Array.from(locMap.entries())
      .map(([label, value]) => ({ label, value, color: storageColorLookup.get(label) }))
      .sort((a, b) => b.value - a.value);

    return (
      <div className="space-y-4">
        <ReportKpiStrip
          resolvedAccent={resolvedAccent}
          items={[
            { label: `${labelPrefix}ทั้งหมด`, value: `${subset.length.toLocaleString()} เล่ม` },
            { label: 'พร้อมบริการบนชั้น', value: `${avail.toLocaleString()} เล่ม`, accent: '#10b981' },
            { label: 'ถูกยืมออก', value: `${out.toLocaleString()} เล่ม`, accent: '#3b82f6' },
            { label: 'ซ่อม / สูญหาย / อื่นๆ', value: `${other.toLocaleString()} เล่ม`, accent: '#f97316' }
          ]}
        />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <InfographicDonutCard
            title="สัดส่วนสถานภาพทรัพยากร"
            items={[
              { label: 'พร้อมให้บริการ', value: avail, color: '#10b981' },
              { label: 'ถูกยืมออก', value: out, color: '#3b82f6' },
              { label: 'ซ่อม / ชำรุด / สูญหาย', value: other, color: '#f97316' }
            ]}
            centerValue={subset.length.toLocaleString()}
          />
          <InfographicHorizontalBarCard
            title="จำแนกตามสถานที่จัดเก็บ / หมวดหมู่ (Top 6)"
            items={topLocs}
            unitLabel="เล่ม"
            maxItems={6}
            resolvedAccent={resolvedAccent}
          />
        </div>
      </div>
    );
  };

  // Render active drilldown book list (table-only: NO charts or infographics)
  const renderDrilldownView = () => {
    if (!drilldownGroup) return null;
    return (
      <div className="space-y-4">
        <div className="bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setDrilldownGroup(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 hover:bg-amber-100 dark:hover:bg-amber-900/45 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>กลับหน้ารวมรายงาน</span>
            </button>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-amber-700 dark:text-amber-300" />
                <span>{drilldownGroup.title}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">{drilldownGroup.subtitle}</p>
            </div>
          </div>
          <span className="text-xs font-extrabold text-amber-900 dark:text-amber-200 bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 px-3 py-1 rounded-xl tabular-nums">
            ทั้งหมด {drilldownGroup.books.length.toLocaleString()} รายการ
          </span>
        </div>

        {renderDataTable(
          [
            { key: 'accession_no', label: 'เลขทะเบียน / บาร์โค้ด', render: r => <span className="font-mono font-bold">{r.accession_no || r.barcode || '-'}</span> },
            {
              key: 'title',
              label: 'ชื่อหนังสือ (คลิกเพื่อจัดการบรรณานุกรม)',
              render: r => renderCatalogBookTitleLink(r)
            },
            { key: 'author', label: 'ผู้แต่ง', render: r => r.author || '-' },
            { key: 'call_number', label: 'เลขเรียกหนังสือ', render: r => <span className="font-mono">{r.call_number || '-'}</span> },
            { key: 'storage_location', label: 'หมวดหมู่ / สถานที่จัดเก็บ', render: r => r.storage_location || r.category || '-' },
            { key: 'publication_year', label: 'ปีพิมพ์', align: 'center', render: r => normalizePublicationYear(r.publication_year) },
            { key: 'status', label: 'สถานภาพ', render: r => resolveBiblioStatusDescription(r.status, biblioStatuses) },
            {
              key: 'actions',
              label: 'จัดการบรรณานุกรม',
              align: 'right',
              render: r => (
                <button
                  type="button"
                  onClick={() => handleOpenCatalogBib(r)}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-amber-600 text-white text-[11px] font-bold cursor-pointer transition print:hidden"
                >
                  จัดการบรรณานุกรม →
                </button>
              )
            }
          ],
          drilldownGroup.books,
          r => ({
            เลขทะเบียน: r.accession_no || r.barcode || '-',
            ชื่อเรื่อง: r.title,
            ผู้แต่ง: r.author || '-',
            เลขเรียก: r.call_number || '-',
            สถานที่จัดเก็บ: r.storage_location || r.category || '-',
            ปีพิมพ์: normalizePublicationYear(r.publication_year),
            สถานภาพ: resolveBiblioStatusDescription(r.status, biblioStatuses)
          })
        )}
      </div>
    );
  };

  // -------------------------------------------------------------------------
  // Render Selected Report Body
  // -------------------------------------------------------------------------
  const renderReportContent = () => {
    if (drilldownGroup) {
      return renderDrilldownView();
    }

    // GROUP 8: งานพิมพ์บาร์โค๊ด (Barcode / QR / Call Number Print Studio)
    if (reportId.startsWith('rpt_bcd_')) {
      return (
        <BarcodePrintStudio
          reportId={reportId as BarcodeReportType}
          books={books}
          storageLocations={storageLocations}
          librarySettings={librarySettings}
          resolvedAccent={resolvedAccent}
          searchQuery={searchQuery}
        />
      );
    }

    // -----------------------------------------------------------------------
    // REPORT 1: ภาพรวม (rpt_overview)
    // -----------------------------------------------------------------------
    if (reportId === 'rpt_overview') {
      const fineCharges = circData.accounts
        .filter(a => a.transaction_type_cd === '+c')
        .reduce((s, a) => s + Math.abs(Number(a.amount || 0)), 0);
      const finePayments = circData.accounts
        .filter(a => a.transaction_type_cd === '-p')
        .reduce((s, a) => s + Math.abs(Number(a.amount || 0)), 0);

      const quickCards = [
        { id: 'rpt_res_summary', title: 'ทรัพยากรสารสนเทศ', metric: `${bookStats.total.toLocaleString()} เล่ม`, sub: `พร้อมบริการ ${bookStats.available.toLocaleString()} · ยืมออก ${bookStats.checkedOut.toLocaleString()}` },
        { id: 'rpt_mbr_by_status', title: 'สมาชิกห้องสมุด', metric: `${circData.members.length.toLocaleString()} คน`, sub: `ใช้งานปกติ ${circData.members.filter(m => m.is_active !== 'N').length.toLocaleString()} คน` },
        { id: 'rpt_bor_checkout_history', title: 'สถิติการยืม-คืน', metric: `${circData.history.length.toLocaleString()} รายการ`, sub: `เกินกำหนด ${overdueBooks.length.toLocaleString()} เล่ม · จอง ${circData.reservations.length.toLocaleString()}` },
        { id: 'rpt_att_member_list', title: 'ผู้เข้าใช้บริการห้องสมุด', metric: `${attendanceLogs.length.toLocaleString()} ครั้ง`, sub: `บันทึกเข้าใช้ผ่านเคาน์เตอร์/คีออส` },
        { id: 'rpt_cht_service_overview', title: 'กราฟสถิติการให้บริการ', metric: 'ดูกราฟสถิติ', sub: 'แนวโน้มยืม-คืนรายเดือน หน่วยงาน และหมวดหมู่' },
        { id: 'rpt_bcd_horizontal', title: 'งานพิมพ์บาร์โค๊ด & QR', metric: '6 รูปแบบพิมพ์', sub: 'บาร์โค้ดแนวนอน/ตั้ง QR 4-5 คอลัมน์ และแถบสี' },
        { id: 'rpt_fin_member_fines', title: 'การเงินและค่าปรับ', metric: `${finePayments.toLocaleString('th-TH', { minimumFractionDigits: 2 })} ฿`, sub: `ตั้งหนี้รวม ${fineCharges.toLocaleString('th-TH', { minimumFractionDigits: 2 })} ฿` },
        { id: 'rpt_fin_treasury_deposit', title: 'ใบนำเงินส่งกองคลัง', metric: `${cashFlowState.entries.filter(e => !e.isVoided && e.type === 'income').reduce((s, e) => s + e.amount, 0).toLocaleString('th-TH', { minimumFractionDigits: 2 })} ฿`, sub: 'รายรับรวมในระบบกระแสเงินสด' }
      ];

      const monthlyOverviewSeries = THAI_MONTHS.map((m, idx) => ({
        label: m,
        value: filteredHistory.filter(h => {
          const dt = new Date(h.status_begin_dt);
          return ['out', 'rnw'].includes(String(h.status_cd).toLowerCase()) && !Number.isNaN(dt.getTime()) && dt.getMonth() === idx;
        }).length,
        secondary: filteredHistory.filter(h => {
          const dt = new Date(h.status_begin_dt);
          return ['in', 'crt'].includes(String(h.status_cd).toLowerCase()) && !Number.isNaN(dt.getTime()) && dt.getMonth() === idx;
        }).length
      }));

      const typeCountsMap = new Map<string, number>();
      for (const b of filteredBooks) {
        const rt = String(b.resource_type || 'หนังสือทั่วไป (000-900)').trim();
        typeCountsMap.set(rt, (typeCountsMap.get(rt) || 0) + 1);
      }
      const topTypesSeries: ChartSeriesItem[] = Array.from(typeCountsMap.entries())
        .map(([label, value]) => ({ label, value }))
        .sort((a, b) => b.value - a.value);

      return (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {quickCards.map(card => (
              <button
                key={card.id}
                type="button"
                onClick={() => onSelectSubItemId(card.id)}
                className="text-left bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 hover:border-amber-400 shadow-xs p-5 space-y-2 transition cursor-pointer"
              >
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">{card.title}</div>
                <div className="text-xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">{card.metric}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{card.sub}</div>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <InfographicDonutCard
              title="สถานภาพทรัพยากรสารสนเทศในคลัง"
              subtitle="ภาพรวมความพร้อมให้บริการของหนังสือทั้งหมด"
              items={[
                { label: 'พร้อมให้บริการบนชั้น', value: bookStats.available, color: '#10b981' },
                { label: 'ถูกยืมออก', value: bookStats.checkedOut, color: '#3b82f6' },
                { label: 'ชำรุด / รอซ่อม', value: bookStats.damagedRepair, color: '#f97316' },
                { label: 'สูญหาย', value: bookStats.lost, color: '#ef4444' }
              ]}
              centerValue={bookStats.total.toLocaleString()}
            />
            <InfographicHorizontalBarCard
              title="จำนวนทรัพยากรแยกตามประเภท (คลิกดูรายชื่อหนังสือ)"
              items={topTypesSeries}
              unitLabel="เล่ม"
              maxItems={6}
              resolvedAccent={resolvedAccent}
              onItemClick={item => {
                const matched = filteredBooks.filter(
                  b => String(b.resource_type || 'หนังสือทั่วไป (000-900)').trim() === item.label
                );
                setDrilldownGroup({
                  title: `รายการทรัพยากรประเภท: ${item.label}`,
                  subtitle: 'คลิกที่ชื่อหนังสือเพื่อไปยังหน้าจัดการบรรณานุกรมของรายการนั้น',
                  books: matched
                });
              }}
            />
          </div>

          <InfographicVerticalBarCard
            title="แนวโน้มสถิติการยืม - คืนรายเดือน"
            series={monthlyOverviewSeries}
            primaryLabel="ยืมออก (ครั้ง)"
            secondaryLabel="รับคืน (ครั้ง)"
            resolvedAccent={resolvedAccent}
          />

          {renderDataTable(
            [
              { key: 'status_begin_dt', label: 'วันเวลาทำรายการ', render: r => formatThaiDateTime(r.status_begin_dt) },
              { key: 'book_barcode', label: 'เลขทะเบียน', render: r => <span className="font-mono font-bold">{r.book_barcode}</span> },
              { key: 'book_title', label: 'ชื่อเรื่อง', render: r => renderCatalogBookTitleLink(r, r.book_title) },
              { key: 'member_name', label: 'สมาชิก' },
              { key: 'status_description', label: 'สถานะรายการ' },
              { key: 'due_back_dt', label: 'กำหนดคืน', render: r => (r.due_back_dt ? String(r.due_back_dt).slice(0, 10) : '-') }
            ],
            filteredHistory.slice(0, 100),
            r => ({
              วันเวลา: r.status_begin_dt,
              เลขทะเบียน: r.book_barcode,
              ชื่อเรื่อง: r.book_title,
              สมาชิก: r.member_name,
              สถานะ: r.status_description,
              กำหนดคืน: r.due_back_dt || '-'
            })
          )}
        </div>
      );
    }

    // -----------------------------------------------------------------------
    // GROUP 1: รายงานสรุปข้อมูลเกี่ยวกับทรัพยากรสารสนเทศ
    // -----------------------------------------------------------------------
    if (reportId === 'rpt_res_summary') {
      const summaryRows = [
        { key: 'all', metric: 'ทรัพยากรสารสนเทศทั้งหมดในระบบ', count: bookStats.total, note: 'รวมทุกเล่มและทุกสถานภาพ', matchedBooks: filteredBooks },
        {
          key: 'avail',
          metric: 'พร้อมให้บริการบนชั้น',
          count: bookStats.available,
          note: 'สามารถยืมออกได้ทันที',
          matchedBooks: filteredBooks.filter(b => {
            const desc = resolveBiblioStatusDescription(b.status, biblioStatuses);
            return !isCheckedOutStatus(desc, biblioStatuses) && isAvailableBiblioStatus(desc, biblioStatuses);
          })
        },
        {
          key: 'out',
          metric: 'ถูกยืมออกอยู่ในปัจจุบัน',
          count: bookStats.checkedOut,
          note: `เกินกำหนดคืน ${overdueBooks.length} เล่ม`,
          matchedBooks: filteredBooks.filter(b => isCheckedOutStatus(resolveBiblioStatusDescription(b.status, biblioStatuses), biblioStatuses))
        },
        {
          key: 'repair',
          metric: 'ชำรุด / รอซ่อมแซม',
          count: bookStats.damagedRepair,
          note: 'สถานภาพซ่อมบำรุง',
          matchedBooks: filteredBooks.filter(b => {
            const lower = resolveBiblioStatusDescription(b.status, biblioStatuses).toLowerCase();
            return lower.includes('ชำรุด') || lower.includes('ซ่อม') || lower.includes('mend') || lower.includes('dmg');
          })
        },
        {
          key: 'lost',
          metric: 'สูญหาย',
          count: bookStats.lost,
          note: 'รายการแจ้งหาย',
          matchedBooks: filteredBooks.filter(b => {
            const lower = resolveBiblioStatusDescription(b.status, biblioStatuses).toLowerCase();
            return lower.includes('หาย') || lower.includes('lost');
          })
        },
        {
          key: 'nocover',
          metric: 'รายการที่ไม่มีภาพปก',
          count: bookStats.noCover,
          note: 'แนะนำดึงภาพปกด้วย AI Cover',
          matchedBooks: filteredBooks.filter(b => {
            const cov = String(b.cover_image || '').trim();
            return !cov || cov === '-' || cov.includes('default-cover');
          })
        }
      ];

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'ทรัพยากรทั้งหมด', value: `${bookStats.total.toLocaleString()} เล่ม` },
              { label: 'พร้อมให้บริการ', value: `${bookStats.available.toLocaleString()} เล่ม`, sub: `${bookStats.total > 0 ? ((bookStats.available / bookStats.total) * 100).toFixed(1) : '0.0'}% ของคลัง`, accent: '#10b981' },
              { label: 'ถูกยืมออก', value: `${bookStats.checkedOut.toLocaleString()} เล่ม`, sub: `เกินกำหนด ${overdueBooks.length} เล่ม`, accent: '#3b82f6' },
              { label: 'ซ่อม / สูญหาย / ไม่มีปก', value: `${(bookStats.damagedRepair + bookStats.lost).toLocaleString()} / ${bookStats.noCover.toLocaleString()}`, accent: '#f97316' }
            ]}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <InfographicDonutCard
              title="สัดส่วนสถานภาพทรัพยากรสารสนเทศ"
              items={[
                { label: 'พร้อมให้บริการบนชั้น', value: bookStats.available, color: '#10b981' },
                { label: 'ถูกยืมออกอยู่ในปัจจุบัน', value: bookStats.checkedOut, color: '#3b82f6' },
                { label: 'ชำรุด / รอซ่อมแซม', value: bookStats.damagedRepair, color: '#f97316' },
                { label: 'สูญหาย', value: bookStats.lost, color: '#ef4444' }
              ]}
              centerValue={bookStats.total.toLocaleString()}
            />
            <InfographicHorizontalBarCard
              title="เปรียบเทียบจำนวนตามสถานะ (คลิกเพื่อดูรายการหนังสือ)"
              items={summaryRows.slice(1).map((r, i) => ({
                label: r.metric,
                value: r.count,
                color: ['#10b981', '#3b82f6', '#f97316', '#ef4444', '#6366f1'][i]
              }))}
              unitLabel="เล่ม"
              resolvedAccent={resolvedAccent}
              onItemClick={item => {
                const found = summaryRows.find(r => r.metric === item.label);
                if (found) {
                  setDrilldownGroup({
                    title: `รายการทรัพยากร: ${found.metric}`,
                    subtitle: 'คลิกที่ชื่อหนังสือเพื่อไปยังหน้าจัดการบรรณานุกรมของรายการนั้น',
                    books: found.matchedBooks
                  });
                }
              }}
            />
          </div>

          {renderDataTable(
            [
              {
                key: 'metric',
                label: 'รายการสรุปสถานะทรัพยากร (คลิกเพื่อดูรายชื่อหนังสือ)',
                render: r => (
                  <button
                    type="button"
                    onClick={() =>
                      setDrilldownGroup({
                        title: `รายการทรัพยากร: ${r.metric}`,
                        subtitle: 'คลิกที่ชื่อหนังสือเพื่อไปยังหน้าจัดการบรรณานุกรมของรายการนั้น',
                        books: r.matchedBooks
                      })
                    }
                    className="font-bold text-blue-700 dark:text-blue-300 hover:text-amber-700 dark:hover:text-amber-300 hover:underline text-left cursor-pointer"
                  >
                    {r.metric}
                  </button>
                )
              },
              {
                key: 'count',
                label: 'จำนวน (เล่ม)',
                align: 'right',
                render: r => (
                  <button
                    type="button"
                    onClick={() =>
                      setDrilldownGroup({
                        title: `รายการทรัพยากร: ${r.metric}`,
                        subtitle: 'คลิกที่ชื่อหนังสือเพื่อไปยังหน้าจัดการบรรณานุกรมของรายการนั้น',
                        books: r.matchedBooks
                      })
                    }
                    className="font-bold text-slate-900 dark:text-slate-100 hover:text-amber-700 dark:hover:text-amber-300 underline cursor-pointer"
                  >
                    {r.count.toLocaleString()}
                  </button>
                )
              },
              { key: 'note', label: 'หมายเหตุ' }
            ],
            summaryRows,
            r => ({ รายการ: r.metric, จำนวน: r.count, หมายเหตุ: r.note })
          )}
        </div>
      );
    }

    if (reportId === 'rpt_res_by_type' || reportId === 'rpt_res_by_category' || reportId === 'rpt_res_by_year') {
      const groupMap = new Map<
        string,
        { label: string; count: number; available: number; out: number; matchedBooks: any[] }
      >();

      for (const b of filteredBooks) {
        const key =
          reportId === 'rpt_res_by_type'
            ? String(b.resource_type || 'หนังสือทั่วไป (000-900)').trim() || 'หนังสือทั่วไป (000-900)'
            : reportId === 'rpt_res_by_category'
              ? String(b.storage_location || b.category || 'ไม่ระบุหมวดหมู่').trim() || 'ไม่ระบุหมวดหมู่'
              : normalizePublicationYear(b.publication_year);

        const entry = groupMap.get(key) || {
          label: key,
          count: 0,
          available: 0,
          out: 0,
          matchedBooks: []
        };
        entry.count++;
        if (isCheckedOutStatus(b.status, biblioStatuses)) entry.out++;
        else entry.available++;
        entry.matchedBooks.push(b);
        groupMap.set(key, entry);
      }

      const rows = Array.from(groupMap.values()).sort((a, b) => {
        if (reportId === 'rpt_res_by_year') {
          const numA = /^\d{4}$/.test(a.label) ? Number(a.label) : -1;
          const numB = /^\d{4}$/.test(b.label) ? Number(b.label) : -1;
          if (numA !== -1 && numB !== -1) return numB - numA;
          if (numA !== -1) return -1;
          if (numB !== -1) return 1;
          return a.label.localeCompare(b.label, 'th');
        }
        return b.count - a.count;
      });

      const topGroup = rows.reduce((best, cur) => (cur.count > best.count ? cur : best), rows[0] || { label: '-', count: 0 });
      const chartItems: ChartSeriesItem[] = (reportId === 'rpt_res_by_year'
        ? [...rows].sort((a, b) => b.count - a.count)
        : rows
      ).map(r => ({
        label: r.label,
        value: r.count,
        secondary: r.out,
        color: reportId === 'rpt_res_by_category' ? storageColorLookup.get(r.label) : undefined
      }));

      const openRowDrilldown = (row: { label: string; matchedBooks: any[] }) => {
        setDrilldownGroup({
          title: `รายการทรัพยากรสารสนเทศ: ${row.label}`,
          subtitle: `พบทั้งหมด ${row.matchedBooks.length.toLocaleString()} รายการ — คลิกที่ชื่อหนังสือเพื่อไปยังหน้าจัดการบรรณานุกรมของรายการนั้น`,
          books: row.matchedBooks
        });
      };

      const yearBarSeries = reportId === 'rpt_res_by_year'
        ? [...rows]
            .filter(r => /^\d{4}$/.test(r.label))
            .slice(0, 14)
            .reverse()
            .map(r => ({ label: r.label, value: r.count, secondary: r.out }))
        : chartItems.slice(0, 12);

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              {
                label:
                  reportId === 'rpt_res_by_type'
                    ? 'จำนวนประเภททรัพยากร'
                    : reportId === 'rpt_res_by_category'
                      ? 'จำนวนหมวดหมู่จัดเก็บ'
                      : 'จำนวนปีที่จัดพิมพ์ (หลังรวบเล่ม)',
                value: `${rows.length.toLocaleString()} กลุ่ม`
              },
              { label: 'ทรัพยากรรวมทั้งหมด', value: `${filteredBooks.length.toLocaleString()} เล่ม`, accent: '#10b981' },
              {
                label: reportId === 'rpt_res_by_year' ? 'ปีพิมพ์ที่มีหนังสือมากสุด' : 'กลุ่มที่มีหนังสือมากสุด',
                value: `${topGroup.count.toLocaleString()} เล่ม`,
                sub: topGroup.label,
                accent: '#3b82f6'
              },
              {
                label: 'พร้อมบริการ / ถูกยืม',
                value: `${bookStats.available.toLocaleString()} / ${bookStats.checkedOut.toLocaleString()}`,
                accent: '#8b5cf6'
              }
            ]}
          />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              {reportId === 'rpt_res_by_year' ? (
                <InfographicVerticalBarCard
                  title="กราฟจำนวนทรัพยากรแยกตามปีที่จัดพิมพ์/เผยแพร่"
                  subtitle="รวบข้อมูลที่มีเลขเล่ม เช่น 2561 ล.1, 2561 ล.2, 2561 ล.3 เป็นปี 2561 เดียวกัน (คลิกแท่งกราฟเพื่อดูรายชื่อหนังสือ)"
                  series={yearBarSeries}
                  primaryLabel="จำนวนทั้งหมด (เล่ม)"
                  secondaryLabel="ถูกยืมออก"
                  resolvedAccent={resolvedAccent}
                  onItemClick={item => {
                    const matched = rows.find(r => r.label === item.label);
                    if (matched) openRowDrilldown(matched);
                  }}
                />
              ) : (
                <InfographicHorizontalBarCard
                  title={
                    reportId === 'rpt_res_by_type'
                      ? 'แผนภูมิจำนวนทรัพยากรแยกตามประเภท'
                      : 'แผนภูมิจำนวนทรัพยากรแยกตามหมวดหมู่ / สถานที่จัดเก็บ'
                  }
                  subtitle="คลิกที่รายการเพื่อแสดงรายชื่อหนังสือทั้งหมดในกลุ่มนั้น"
                  items={chartItems}
                  unitLabel="เล่ม"
                  maxItems={10}
                  resolvedAccent={resolvedAccent}
                  onItemClick={item => {
                    const matched = rows.find(r => r.label === item.label);
                    if (matched) openRowDrilldown(matched);
                  }}
                />
              )}
            </div>
            <InfographicDonutCard
              title="สัดส่วนร้อยละของกลุ่มหลัก"
              items={chartItems.slice(0, 7)}
              centerValue={filteredBooks.length.toLocaleString()}
              onItemClick={item => {
                const matched = rows.find(r => r.label === item.label);
                if (matched) openRowDrilldown(matched);
              }}
            />
          </div>

          {renderDataTable(
            [
              {
                key: 'label',
                label:
                  reportId === 'rpt_res_by_type'
                    ? 'ประเภททรัพยากร (คลิกเพื่อดูรายการหนังสือ)'
                    : reportId === 'rpt_res_by_category'
                      ? 'หมวดหมู่ / สถานที่จัดเก็บ (คลิกเพื่อดูรายการหนังสือ)'
                      : 'ปีที่จัดพิมพ์/เผยแพร่ (คลิกเพื่อดูรายการหนังสือ)',
                render: r => (
                  <button
                    type="button"
                    onClick={() => openRowDrilldown(r)}
                    className="font-bold text-blue-700 dark:text-blue-300 hover:text-amber-700 dark:hover:text-amber-300 hover:underline text-left cursor-pointer"
                    title={`คลิกเพื่อดูรายการหนังสือทั้งหมดใน ${r.label}`}
                  >
                    {r.label}
                  </button>
                )
              },
              {
                key: 'count',
                label: 'จำนวนทั้งหมด (เล่ม)',
                align: 'right',
                render: r => (
                  <button
                    type="button"
                    onClick={() => openRowDrilldown(r)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/45 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 font-bold cursor-pointer"
                  >
                    <span>{r.count.toLocaleString()}</span>
                    <span className="text-[11px] font-semibold">ดูรายการ</span>
                  </button>
                )
              },
              { key: 'available', label: 'พร้อมบริการ', align: 'right', render: r => r.available.toLocaleString() },
              { key: 'out', label: 'ถูกยืมออก', align: 'right', render: r => r.out.toLocaleString() },
              {
                key: 'pct',
                label: 'สัดส่วน (%)',
                align: 'right',
                render: r => `${filteredBooks.length > 0 ? ((r.count / filteredBooks.length) * 100).toFixed(1) : '0.0'}%`
              }
            ],
            rows,
            r => ({ กลุ่มข้อมูล: r.label, จำนวนทั้งหมด: r.count, พร้อมบริการ: r.available, ถูกยืมออก: r.out })
          )}
        </div>
      );
    }

    if (
      reportId === 'rpt_res_copy_search' ||
      reportId === 'rpt_res_latest_imports' ||
      reportId === 'rpt_res_all_bibs' ||
      reportId === 'rpt_res_repair_list' ||
      reportId === 'rpt_res_status_lost_damaged' ||
      reportId === 'rpt_res_failed_imports' ||
      reportId === 'rpt_res_no_cover'
    ) {
      let subset = filteredBooks;
      if (reportId === 'rpt_res_latest_imports') {
        subset = [...filteredBooks].sort((a, b) =>
          String(b.created_at || b.date_added || b.updated_at || '').localeCompare(
            String(a.created_at || a.date_added || a.updated_at || '')
          )
        );
      } else if (reportId === 'rpt_res_repair_list') {
        subset = filteredBooks.filter(b => {
          const d = resolveBiblioStatusDescription(b.status, biblioStatuses).toLowerCase();
          return d.includes('ชำรุด') || d.includes('ซ่อม') || d.includes('mend');
        });
      } else if (reportId === 'rpt_res_status_lost_damaged') {
        subset = filteredBooks.filter(b => {
          const d = resolveBiblioStatusDescription(b.status, biblioStatuses).toLowerCase();
          return d.includes('หาย') || d.includes('ชำรุด') || d.includes('ซ่อม') || d.includes('lost') || d.includes('mend');
        });
      } else if (reportId === 'rpt_res_failed_imports') {
        subset = filteredBooks.filter(
          b => !String(b.title || '').trim() || !String(b.accession_no || b.barcode || '').trim() || !String(b.call_number || '').trim()
        );
      } else if (reportId === 'rpt_res_no_cover') {
        subset = filteredBooks.filter(b => {
          const cov = String(b.cover_image || '').trim();
          return !cov || cov === '-' || cov.includes('default-cover');
        });
      }

      if (startDate || endDate) {
        subset = subset.filter(b => {
          const dtStr =
            reportId === 'rpt_res_repair_list' || reportId === 'rpt_res_status_lost_damaged'
              ? getBookStatusUpdatedAt(b)
              : b.created_at || b.date_added || b.updated_at || '';
          return !dtStr || inDateRange(dtStr);
        });
      }

      // Reports that must NOT display charts/infographics:
      const hideCharts = reportId === 'rpt_res_copy_search' || reportId === 'rpt_res_no_cover';

      // Specific column definitions per report
      if (reportId === 'rpt_res_no_cover') {
        return (
          <div className="space-y-4">
            {renderDataTable(
              [
                {
                  key: 'accession_no',
                  label: 'เลขทะเบียน / บาร์โค้ด',
                  render: r => <span className="font-mono font-bold">{r.accession_no || r.barcode || '-'}</span>
                },
                {
                  key: 'title',
                  label: 'ชื่อเรื่อง',
                  render: r => renderCatalogBookTitleLink(r)
                },
                {
                  key: 'actions',
                  label: 'จัดการ',
                  align: 'center',
                  render: r => (
                    <button
                      type="button"
                      onClick={() => handleEditCatalogBib(r)}
                      className="p-1.5 rounded-lg text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer transition print:hidden"
                      title="แก้ไขข้อมูลรายการบรรณานุกรม"
                      aria-label="แก้ไขข้อมูลรายการบรรณานุกรม"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )
                }
              ],
              subset,
              r => ({
                'เลขทะเบียน / บาร์โค้ด': r.accession_no || r.barcode || '-',
                ชื่อเรื่อง: r.title || '-'
              })
            )}
          </div>
        );
      }

      if (reportId === 'rpt_res_failed_imports') {
        return (
          <div className="space-y-5">
            {renderBookSubsetCharts(subset, 'รายการที่นำเข้าไม่สำเร็จ')}
            {renderDataTable(
              [
                {
                  key: 'accession_no',
                  label: 'เลขทะเบียน / บาร์โค้ด',
                  render: r => <span className="font-mono font-bold">{r.accession_no || r.barcode || '-'}</span>
                },
                {
                  key: 'title',
                  label: 'ชื่อเรื่อง',
                  render: r => renderCatalogBookTitleLink(r)
                },
                {
                  key: 'isbn',
                  label: 'ISBN',
                  render: r => <span className="font-mono">{r.isbn || '-'}</span>
                },
                {
                  key: 'copies',
                  label: 'จำนวนสำเนา',
                  align: 'right',
                  render: r => `${Number(r.copies || r.copies_list?.length || 1).toLocaleString()} เล่ม`
                },
                {
                  key: 'created_at',
                  label: 'วันที่เพิ่มเข้าระบบ',
                  render: r => formatThaiDateTime(r.created_at || r.date_added || r.updated_at)
                },
                {
                  key: 'edit_action',
                  label: 'จัดการ (แก้ไข)',
                  align: 'center',
                  render: r => (
                    <button
                      type="button"
                      onClick={() => handleEditCatalogBib(r)}
                      className="p-1.5 rounded-lg text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer transition print:hidden"
                      title="แก้ไขข้อมูลรายการบรรณานุกรม"
                      aria-label="แก้ไขข้อมูลรายการบรรณานุกรม"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )
                },
                {
                  key: 'opac_action',
                  label: 'OPAC',
                  align: 'center',
                  render: r => (
                    <button
                      type="button"
                      onClick={() => onOpenBookDetail?.(r)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer transition print:hidden"
                    >
                      <Eye className="w-3 h-3" />
                      <span>OPAC</span>
                    </button>
                  )
                }
              ],
              subset,
              r => ({
                'เลขทะเบียน / บาร์โค้ด': r.accession_no || r.barcode || '-',
                ชื่อเรื่อง: r.title || '-',
                ISBN: r.isbn || '-',
                จำนวนสำเนา: Number(r.copies || r.copies_list?.length || 1),
                วันที่เพิ่มเข้าระบบ: formatThaiDateTime(r.created_at || r.date_added || r.updated_at)
              })
            )}
          </div>
        );
      }

      if (reportId === 'rpt_res_latest_imports') {
        return (
          <div className="space-y-5">
            {renderBookSubsetCharts(subset, 'รายการนำเข้าล่าสุด')}
            {renderDataTable(
              [
                { key: 'accession_no', label: 'เลขทะเบียน / บาร์โค้ด', render: r => <span className="font-mono font-bold">{r.accession_no || r.barcode || '-'}</span> },
                { key: 'title', label: 'ชื่อเรื่อง (คลิกเพื่อจัดการบรรณานุกรม)', render: r => renderCatalogBookTitleLink(r) },
                { key: 'author', label: 'ผู้แต่ง', render: r => r.author || '-' },
                { key: 'call_number', label: 'เลขเรียกหนังสือ', render: r => <span className="font-mono">{r.call_number || '-'}</span> },
                { key: 'storage_location', label: 'หมวดหมู่/สถานที่จัดเก็บ', render: r => r.storage_location || r.category || '-' },
                { key: 'created_at', label: 'วันเวลาบันทึก', render: r => formatThaiDateTime(r.created_at || r.date_added || r.updated_at) },
                { key: 'duration', label: 'อยู่ในระบบมาแล้ว', render: r => <span className="font-semibold text-indigo-700 dark:text-indigo-300">{formatDurationInSystem(r.created_at || r.date_added || r.updated_at)}</span> },
                { key: 'borrow_count', label: 'จำนวนครั้งถูกยืมออก', align: 'right', render: r => <span className="font-bold text-emerald-700 dark:text-emerald-300">{getBookBorrowCount(r).toLocaleString()} ครั้ง</span> },
                { key: 'status', label: 'สถานภาพ', render: r => resolveBiblioStatusDescription(r.status, biblioStatuses) }
              ],
              subset,
              r => ({
                เลขทะเบียน: r.accession_no || r.barcode || '-',
                ชื่อเรื่อง: r.title,
                ผู้แต่ง: r.author || '-',
                เลขเรียก: r.call_number || '-',
                สถานที่จัดเก็บ: r.storage_location || r.category || '-',
                วันเวลาบันทึก: formatThaiDateTime(r.created_at || r.date_added || r.updated_at),
                อยู่ในระบบมาแล้ว: formatDurationInSystem(r.created_at || r.date_added || r.updated_at),
                จำนวนครั้งถูกยืมออก: getBookBorrowCount(r),
                สถานภาพ: resolveBiblioStatusDescription(r.status, biblioStatuses)
              })
            )}
          </div>
        );
      }

      if (reportId === 'rpt_res_all_bibs') {
        return (
          <div className="space-y-5">
            {renderBookSubsetCharts(subset, 'รายการบรรณานุกรม')}
            {renderDataTable(
              [
                { key: 'accession_no', label: 'เลขทะเบียน / บาร์โค้ด', render: r => <span className="font-mono font-bold">{r.accession_no || r.barcode || '-'}</span> },
                { key: 'title', label: 'ชื่อเรื่อง (คลิกเพื่อจัดการบรรณานุกรม)', render: r => renderCatalogBookTitleLink(r) },
                { key: 'author', label: 'ผู้แต่ง', render: r => r.author || '-' },
                { key: 'call_number', label: 'เลขเรียกหนังสือ', render: r => <span className="font-mono">{r.call_number || '-'}</span> },
                { key: 'storage_location', label: 'หมวดหมู่/สถานที่จัดเก็บ', render: r => r.storage_location || r.category || '-' },
                { key: 'copies', label: 'จำนวนเล่ม', align: 'right', render: r => `${Number(r.copies || r.copies_list?.length || 1).toLocaleString()} เล่ม` },
                { key: 'created_at', label: 'วันเวลาบันทึก', render: r => formatThaiDateTime(r.created_at || r.date_added || r.updated_at) },
                { key: 'status', label: 'สถานภาพ', render: r => resolveBiblioStatusDescription(r.status, biblioStatuses) }
              ],
              subset,
              r => ({
                เลขทะเบียน: r.accession_no || r.barcode || '-',
                ชื่อเรื่อง: r.title,
                ผู้แต่ง: r.author || '-',
                เลขเรียก: r.call_number || '-',
                สถานที่จัดเก็บ: r.storage_location || r.category || '-',
                จำนวนเล่ม: Number(r.copies || r.copies_list?.length || 1),
                วันเวลาบันทึก: formatThaiDateTime(r.created_at || r.date_added || r.updated_at),
                สถานภาพ: resolveBiblioStatusDescription(r.status, biblioStatuses)
              })
            )}
          </div>
        );
      }

      if (reportId === 'rpt_res_repair_list') {
        return (
          <div className="space-y-5">
            {renderBookSubsetCharts(subset, 'รายการในรายงาน')}
            {renderDataTable(
              [
                { key: 'accession_no', label: 'เลขทะเบียน / บาร์โค้ด', render: r => <span className="font-mono font-bold">{r.accession_no || r.barcode || '-'}</span> },
                { key: 'title', label: 'ชื่อเรื่อง (คลิกเพื่อจัดการบรรณานุกรม)', render: r => renderCatalogBookTitleLink(r) },
                { key: 'author', label: 'ผู้แต่ง', render: r => r.author || '-' },
                { key: 'call_number', label: 'เลขเรียกหนังสือ', render: r => <span className="font-mono">{r.call_number || '-'}</span> },
                { key: 'storage_location', label: 'หมวดหมู่/สถานที่จัดเก็บ', render: r => r.storage_location || r.category || '-' },
                { key: 'status', label: 'สถานภาพ', render: r => resolveBiblioStatusDescription(r.status, biblioStatuses) },
                { key: 'status_updated_at', label: 'วันเวลาที่เปลี่ยนสถานภาพ', render: r => formatThaiDateTime(getBookStatusUpdatedAt(r)) }
              ],
              subset,
              r => ({
                เลขทะเบียน: r.accession_no || r.barcode || '-',
                ชื่อเรื่อง: r.title,
                ผู้แต่ง: r.author || '-',
                เลขเรียก: r.call_number || '-',
                สถานที่จัดเก็บ: r.storage_location || r.category || '-',
                สถานภาพ: resolveBiblioStatusDescription(r.status, biblioStatuses),
                วันเวลาที่เปลี่ยนสถานภาพ: formatThaiDateTime(getBookStatusUpdatedAt(r))
              })
            )}
          </div>
        );
      }

      if (reportId === 'rpt_res_status_lost_damaged') {
        const lostDamagedRows = subset.map(b => {
          const reporter = resolveLostReporterInfo(b);
          const branchName = String(b.library_branch || defaultBranchLabel || '-').trim();
          return {
            ...b,
            _branch_name: branchName,
            _reporter_name: reporter.name,
            _reporter_mbrid: reporter.mbrid,
            _reporter_barcode: reporter.member_barcode
          };
        });

        return (
          <div className="space-y-5">
            {renderBookSubsetCharts(subset, 'รายการในรายงาน')}
            {renderDataTable(
              [
                {
                  key: 'accession_no',
                  label: 'เลขทะเบียน / บาร์โค้ด',
                  sortValue: r => String(r.accession_no || r.barcode || ''),
                  render: r => <span className="font-mono font-bold">{r.accession_no || r.barcode || '-'}</span>
                },
                {
                  key: 'title',
                  label: 'ชื่อเรื่อง (คลิกเพื่อจัดการบรรณานุกรม)',
                  sortValue: r => String(r.title || ''),
                  render: r => renderCatalogBookTitleLink(r)
                },
                {
                  key: 'author',
                  label: 'ผู้แต่ง',
                  sortValue: r => String(r.author || ''),
                  render: r => r.author || '-'
                },
                {
                  key: 'call_number',
                  label: 'เลขเรียกหนังสือ',
                  sortValue: r => String(r.call_number || ''),
                  render: r => <span className="font-mono">{r.call_number || '-'}</span>
                },
                {
                  key: 'storage_location',
                  label: 'หมวดหมู่/สถานที่จัดเก็บ',
                  sortValue: r => String(r.storage_location || r.category || ''),
                  render: r => r.storage_location || r.category || '-'
                },
                {
                  key: 'library_branch',
                  label: 'สาขา',
                  sortValue: r => String(r._branch_name || ''),
                  render: r => <span className="text-slate-700 dark:text-slate-200 font-medium">{r._branch_name || '-'}</span>
                },
                {
                  key: 'reporter_name',
                  label: 'ชื่อผู้แจ้งหาย',
                  sortValue: r => String(r._reporter_name || ''),
                  render: r =>
                    r._reporter_name && r._reporter_name !== '-'
                      ? renderMemberProfileLink(
                          {
                            mbrid: r._reporter_mbrid,
                            member_barcode: r._reporter_barcode,
                            member_name: r._reporter_name
                          },
                          r._reporter_name
                        )
                      : <span className="text-slate-400">-</span>
                },
                {
                  key: 'status',
                  label: 'สถานภาพ',
                  sortValue: r => resolveBiblioStatusDescription(r.status, biblioStatuses),
                  render: r => resolveBiblioStatusDescription(r.status, biblioStatuses)
                },
                {
                  key: 'status_updated_at',
                  label: 'วันเวลาที่เปลี่ยนสถานภาพ',
                  sortValue: r => String(getBookStatusUpdatedAt(r) || ''),
                  render: r => formatThaiDateTime(getBookStatusUpdatedAt(r))
                }
              ],
              lostDamagedRows,
              r => ({
                เลขทะเบียน: r.accession_no || r.barcode || '-',
                ชื่อเรื่อง: r.title,
                ผู้แต่ง: r.author || '-',
                เลขเรียก: r.call_number || '-',
                สถานที่จัดเก็บ: r.storage_location || r.category || '-',
                สาขา: r._branch_name || '-',
                ชื่อผู้แจ้งหาย: r._reporter_name || '-',
                สถานภาพ: resolveBiblioStatusDescription(r.status, biblioStatuses),
                วันเวลาที่เปลี่ยนสถานภาพ: formatThaiDateTime(getBookStatusUpdatedAt(r))
              }),
              { enableColumnSort: true }
            )}
          </div>
        );
      }

      // rpt_res_copy_search (table-only, no charts)
      return (
        <div className="space-y-5">
          {!hideCharts && renderBookSubsetCharts(subset, 'รายการในรายงาน')}
          {renderDataTable(
            [
              { key: 'accession_no', label: 'เลขทะเบียน / บาร์โค้ด', render: r => <span className="font-mono font-bold">{r.accession_no || r.barcode || '-'}</span> },
              {
                key: 'title',
                label: 'ชื่อเรื่อง (คลิกเพื่อจัดการบรรณานุกรม)',
                render: r => renderCatalogBookTitleLink(r)
              },
              { key: 'author', label: 'ผู้แต่ง', render: r => r.author || '-' },
              { key: 'call_number', label: 'เลขเรียกหนังสือ', render: r => <span className="font-mono">{r.call_number || '-'}</span> },
              { key: 'resource_type', label: 'ประเภททรัพยากร', render: r => r.resource_type || '-' },
              { key: 'storage_location', label: 'สถานที่จัดเก็บ', render: r => r.storage_location || r.category || '-' },
              { key: 'library_branch', label: 'สาขา', render: r => r.library_branch || defaultBranchLabel },
              { key: 'status', label: 'สถานภาพ', render: r => resolveBiblioStatusDescription(r.status, biblioStatuses) }
            ],
            subset,
            r => ({
              เลขทะเบียน: r.accession_no || r.barcode || '-',
              ชื่อเรื่อง: r.title,
              ผู้แต่ง: r.author || '-',
              เลขเรียก: r.call_number || '-',
              ประเภททรัพยากร: r.resource_type || '-',
              สถานที่จัดเก็บ: r.storage_location || r.category || '-',
              สาขา: r.library_branch || defaultBranchLabel,
              สถานภาพ: resolveBiblioStatusDescription(r.status, biblioStatuses)
            })
          )}
        </div>
      );
    }

    if (reportId === 'rpt_res_bib_views') {
      let viewedList: any[] = [];
      try {
        const raw = JSON.parse(localStorage.getItem('iab_bib_view_counts') || '{}');
        viewedList = Object.values(raw).sort((a: any, b: any) => (b.views || 0) - (a.views || 0));
      } catch {}
      const totalViews = viewedList.reduce((s, r) => s + Number(r.views || 0), 0);

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'จำนวนการเข้าชมสะสม', value: `${totalViews.toLocaleString()} ครั้ง` },
              { label: 'จำนวนเรื่องที่มีผู้เข้าชม', value: `${viewedList.length.toLocaleString()} เรื่อง`, accent: '#10b981' },
              {
                label: 'เรื่องที่เข้าชมสูงสุด',
                value: viewedList[0] ? `${Number(viewedList[0].views || 0).toLocaleString()} ครั้ง` : '0',
                sub: viewedList[0]?.title || '-',
                accent: '#3b82f6'
              }
            ]}
          />
          <InfographicHorizontalBarCard
            title="อันดับรายการบรรณานุกรมที่มีการเข้าชมสูงสุด (Top 8)"
            items={viewedList.map(v => ({ label: v.title || v.accession_no || '-', value: Number(v.views || 0) }))}
            unitLabel="ครั้ง"
            resolvedAccent={resolvedAccent}
          />
          {renderDataTable(
            [
              { key: 'accession_no', label: 'เลขทะเบียน', render: r => <span className="font-mono font-bold">{r.accession_no || '-'}</span> },
              { key: 'title', label: 'ชื่อเรื่อง', render: r => renderCatalogBookTitleLink(r) },
              { key: 'author', label: 'ผู้แต่ง' },
              { key: 'views', label: 'จำนวนการเข้าชม (ครั้ง)', align: 'right', render: r => (r.views || 0).toLocaleString() },
              { key: 'lastViewedAt', label: 'เข้าชมล่าสุด', render: r => String(r.lastViewedAt || '').slice(0, 16).replace('T', ' ') }
            ],
            viewedList,
            r => ({ เลขทะเบียน: r.accession_no || '-', ชื่อเรื่อง: r.title, ผู้แต่ง: r.author || '-', จำนวนเข้าชม: r.views || 0 })
          )}
        </div>
      );
    }

    if (reportId === 'rpt_res_keywords') {
      let kwLogs: any[] = [];
      try {
        kwLogs = JSON.parse(localStorage.getItem('iab_opac_search_keywords') || '[]');
      } catch {}
      const aggMap = new Map<string, { keyword: string; count: number; lastAt: string }>();
      for (const item of kwLogs) {
        const k = String(item.keyword || '').trim();
        if (!k) continue;
        const cur = aggMap.get(k) || { keyword: k, count: 0, lastAt: item.searchedAt || '' };
        cur.count++;
        aggMap.set(k, cur);
      }
      const rows = Array.from(aggMap.values()).sort((a, b) => b.count - a.count);
      const totalSearches = rows.reduce((s, r) => s + r.count, 0);

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'จำนวนคำค้นที่ไม่ซ้ำ', value: `${rows.length.toLocaleString()} คำ` },
              { label: 'จำนวนครั้งการสืบค้นรวม', value: `${totalSearches.toLocaleString()} ครั้ง`, accent: '#10b981' },
              { label: 'คำค้นหายอดนิยมอันดับ 1', value: rows[0]?.keyword || '-', sub: rows[0] ? `${rows[0].count} ครั้ง` : undefined, accent: '#3b82f6' }
            ]}
          />
          <InfographicHorizontalBarCard
            title="กราฟคำค้นหายอดนิยมบนหน้า OPAC (Top 10)"
            items={rows.map(r => ({ label: r.keyword, value: r.count }))}
            unitLabel="ครั้ง"
            maxItems={10}
            resolvedAccent={resolvedAccent}
          />
          {renderDataTable(
            [
              { key: 'keyword', label: 'คำค้นหา (Keyword)', render: r => <span className="font-bold text-slate-900 dark:text-slate-100">{r.keyword}</span> },
              { key: 'count', label: 'จำนวนครั้งที่สืบค้น', align: 'right', render: r => r.count.toLocaleString() },
              { key: 'lastAt', label: 'สืบค้นล่าสุด', render: r => String(r.lastAt || '').slice(0, 16).replace('T', ' ') }
            ],
            rows,
            r => ({ คำค้นหา: r.keyword, จำนวนครั้ง: r.count, สืบค้นล่าสุด: r.lastAt })
          )}
        </div>
      );
    }

    if (reportId === 'rpt_res_system_usage') {
      // Combine recorded real user activities (login, catalog edit/add/delete, etc.) + cover scans
      const combinedUsageRows = [
        ...systemUsageLogs.map(log => ({
          id: log.id,
          activity: log.activity,
          userName: log.userName || 'admin.fosiiz',
          ipAddress: log.ipAddress || '127.0.0.1',
          timestamp: log.timestamp
        })),
        ...circData.scans.map((s: any, idx: number) => ({
          id: `scan_${s.id || idx}`,
          activity: `สแกนหน้าปกหนังสือ - ${s.detected_title || s.extracted_text || 'ตรวจสอบข้อมูลหนังสือ'}`,
          userName: s.operator_name || s.username || 'ผู้ใช้งานระบบ',
          ipAddress: s.ip_address || '-',
          timestamp: s.created_at || ''
        }))
      ]
        .filter(r => inDateRange(r.timestamp))
        .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));

      return (
        <div className="space-y-4">
          {renderDataTable(
            [
              {
                key: 'activity',
                label: 'รายการ / กิจกรรม',
                render: r => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.activity}</span>
              },
              {
                key: 'userName',
                label: 'ชื่อ (ผู้ลงชื่อใช้ระบบ)',
                render: r => <span className="font-medium text-slate-800 dark:text-slate-100">{r.userName || '-'}</span>
              },
              {
                key: 'ipAddress',
                label: 'IP Address',
                render: r => <span className="font-mono text-slate-700 dark:text-slate-200">{r.ipAddress || '-'}</span>
              },
              {
                key: 'timestamp',
                label: 'วันที่',
                render: r => <span className="tabular-nums text-slate-700 dark:text-slate-200">{formatThaiDateTime(r.timestamp)}</span>
              }
            ],
            combinedUsageRows,
            r => ({
              'รายการ / กิจกรรม': r.activity,
              'ชื่อ (ผู้ลงชื่อใช้ระบบ)': r.userName,
              'IP Address': r.ipAddress,
              วันที่: formatThaiDateTime(r.timestamp)
            })
          )}
        </div>
      );
    }

    if (reportId === 'rpt_res_computer_usage') {
      return (
        <ComputerUsageReportPanel
          logs={computerUsageLogs}
          members={circData.members}
          librarySettings={librarySettings}
          resolvedAccent={resolvedAccent}
          isLoading={isLoading}
          onRefresh={loadAllReportData}
          embeddedInReports={true}
        />
      );
    }

    if (reportId === 'rpt_res_line_email_logs') {
      let templates: any[] = [];
      try {
        const cfg = JSON.parse(localStorage.getItem('iab_sys_notification_settings') || '{}');
        if (Array.isArray(cfg.templates) && cfg.templates.length > 0) {
          templates = cfg.templates;
        }
      } catch {}
      if (templates.length === 0) {
        templates = DEFAULT_NOTIFICATION_TEMPLATES;
      }

      const memberByName = new Map<string, any>();
      for (const m of circData.members) {
        const fullName = `${m.pre_name && m.pre_name !== 'ไม่ระบุ' ? m.pre_name : ''}${m.first_name || ''} ${m.last_name || ''}`.trim();
        if (fullName) memberByName.set(fullName, m);
      }

      // Build recipient details per template combining logged sends + live eligible member targets
      const enrichedTemplates = templates.map(tpl => {
        const channels: string[] = Array.isArray(tpl.channels) ? tpl.channels : [];
        const sentLogs = notificationDeliveryLogs.filter(l => l.templateId === tpl.id);
        const recipients: Array<{
          recipientName: string;
          recipientBarcode: string;
          channel: string;
          recipientContact: string;
          bookTitle: string;
          status: string;
          sentAt: string;
        }> = sentLogs.map(l => ({
          recipientName: l.recipientName || '-',
          recipientBarcode: l.recipientBarcode || '-',
          channel: l.channel,
          recipientContact: l.recipientContact || '-',
          bookTitle: l.bookTitle || '-',
          status: l.status || 'ส่งแจ้งเตือนแล้ว',
          sentAt: l.sentAt
        }));

        // Match eligible live circulation members for this template's eventKey
        const evKey = String(tpl.eventKey || '').toLowerCase();
        if (evKey.includes('overdue')) {
          for (const ob of overdueBooks) {
            const mbr = ob.borrower_name ? memberByName.get(String(ob.borrower_name).trim()) : null;
            recipients.push({
              recipientName: ob.borrower_name || mbr ? `${mbr?.first_name || ''} ${mbr?.last_name || ''}`.trim() : 'ผู้ยืมเกินกำหนด',
              recipientBarcode: ob.borrower_id || mbr?.barcode_nmbr || '-',
              channel: channels.map(c => c.toUpperCase()).join(' / ') || 'LINE / EMAIL',
              recipientContact: mbr?.email || mbr?.home_phone || '-',
              bookTitle: ob.title || '-',
              status: `เกินกำหนด ${ob.overdueDays} วัน`,
              sentAt: ob.dueStr || ''
            });
          }
        } else if (evKey.includes('return') || evKey.includes('due')) {
          const activeCheckedOut = filteredBooks.filter(b => isCheckedOutStatus(b.status, biblioStatuses));
          for (const bk of activeCheckedOut.slice(0, 50)) {
            const mbr = bk.borrower_name ? memberByName.get(String(bk.borrower_name).trim()) : null;
            recipients.push({
              recipientName: bk.borrower_name || 'ผู้ยืมปัจจุบัน',
              recipientBarcode: bk.borrower_id || mbr?.barcode_nmbr || '-',
              channel: channels.map(c => c.toUpperCase()).join(' / ') || 'LINE / EMAIL',
              recipientContact: mbr?.email || mbr?.home_phone || '-',
              bookTitle: bk.title || '-',
              status: 'รอกำหนดคืน',
              sentAt: bk.due_date || bk.due_back_dt || ''
            });
          }
        } else if (evKey.includes('reserv') || evKey.includes('hold')) {
          for (const h of circData.reservations.slice(0, 50)) {
            recipients.push({
              recipientName: h.member_name || '-',
              recipientBarcode: h.member_barcode || '-',
              channel: channels.map(c => c.toUpperCase()).join(' / ') || 'LINE / EMAIL',
              recipientContact: '-',
              bookTitle: h.book_title || h.title || '-',
              status: 'รายการจองหนังสือ',
              sentAt: h.hold_begin_dt || h.created_at || ''
            });
          }
        } else if (evKey.includes('checkout') || evKey.includes('borrow')) {
          for (const h of checkoutHistory.slice(0, 30)) {
            recipients.push({
              recipientName: h.member_name || '-',
              recipientBarcode: h.member_barcode || '-',
              channel: channels.map(c => c.toUpperCase()).join(' / ') || 'LINE / EMAIL',
              recipientContact: '-',
              bookTitle: h.book_title || '-',
              status: 'ยืมทรัพยากร',
              sentAt: h.status_begin_dt || ''
            });
          }
        }

        const lastSent = sentLogs[0]?.sentAt || recipients[0]?.sentAt || '';

        return {
          ...tpl,
          sentCount: sentLogs.length,
          totalMatchedCount: recipients.length,
          lastSentAt: lastSent,
          recipients
        };
      });

      const enabledCount = enrichedTemplates.filter(t => t.enabled).length;
      const disabledCount = enrichedTemplates.length - enabledCount;
      const lineCount = enrichedTemplates.filter(t => Array.isArray(t.channels) && t.channels.some((c: string) => c.toLowerCase().includes('line'))).length;
      const emailCount = enrichedTemplates.filter(t => Array.isArray(t.channels) && t.channels.some((c: string) => c.toLowerCase().includes('email'))).length;
      const totalSentLogs = enrichedTemplates.reduce((s, t) => s + Number(t.sentCount || 0), 0);

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'ต้นแบบแจ้งเตือนทั้งหมด', value: `${enrichedTemplates.length.toLocaleString()} รายการ` },
              { label: 'เปิดใช้งานอัตโนมัติ', value: `${enabledCount.toLocaleString()} รายการ`, accent: '#10b981' },
              { label: 'ช่องทาง LINE / Email', value: `${lineCount} / ${emailCount}`, accent: '#3b82f6' },
              { label: 'ประวัติการส่งแจ้งเตือนทั้งหมด', value: `${totalSentLogs.toLocaleString()} ครั้ง`, accent: '#f59e0b' }
            ]}
          />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <InfographicDonutCard
              title="สถานะการเปิดใช้งานแจ้งเตือน"
              items={[
                { label: 'เปิดใช้งาน', value: enabledCount, color: '#10b981' },
                { label: 'ปิดใช้งาน', value: disabledCount, color: '#94a3b8' }
              ]}
              centerValue={enrichedTemplates.length.toLocaleString()}
            />
            <InfographicHorizontalBarCard
              title="การกระจายตัวตามช่องทางการส่ง"
              items={[
                { label: 'LINE Notification', value: lineCount, color: '#10b981' },
                { label: 'Email Notification', value: emailCount, color: '#3b82f6' }
              ]}
              unitLabel="ต้นแบบ"
              resolvedAccent={resolvedAccent}
            />
          </div>
          {renderDataTable(
            [
              { key: 'title', label: 'หัวข้อต้นแบบแจ้งเตือน', render: r => <span className="font-bold text-slate-900 dark:text-slate-100">{r.title}</span> },
              { key: 'channels', label: 'ช่องทาง', render: r => (Array.isArray(r.channels) ? r.channels.join(', ').toUpperCase() : '-') },
              { key: 'triggerTimingLabel', label: 'เงื่อนไขการส่ง' },
              { key: 'sendTime', label: 'เวลาส่งอัตโนมัติ' },
              { key: 'enabled', label: 'สถานะ', render: r => (r.enabled ? 'เปิดใช้งาน' : 'ปิดใช้งาน') },
              {
                key: 'sentCount',
                label: 'จำนวนการส่งแจ้งเตือน / ผู้รับ',
                align: 'center',
                render: r => (
                  <button
                    type="button"
                    onClick={() =>
                      setNotifRecipientsModal({
                        templateTitle: r.title,
                        channels: Array.isArray(r.channels) ? r.channels : [],
                        recipients: r.recipients || []
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/45 border border-blue-200 dark:border-blue-800/70 text-blue-800 dark:text-blue-300 text-[11px] font-bold cursor-pointer transition"
                    title="คลิกเพื่อดูรายละเอียดว่าแจ้งเตือนไปยังใครบ้าง"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>
                      ส่งแล้ว {Number(r.sentCount || 0).toLocaleString()} ครั้ง (ผู้รับ {Number(r.totalMatchedCount || 0).toLocaleString()} ราย)
                    </span>
                  </button>
                )
              },
              {
                key: 'lastSentAt',
                label: 'แจ้งเตือนล่าสุด',
                render: r => formatThaiDateTime(r.lastSentAt)
              }
            ],
            enrichedTemplates,
            r => ({
              รายการแจ้งเตือน: r.title,
              ช่องทาง: (r.channels || []).join(', '),
              สถานะ: r.enabled ? 'เปิดใช้งาน' : 'ปิด',
              จำนวนการส่ง: r.sentCount || 0,
              จำนวนรายชื่อผู้รับ: r.totalMatchedCount || 0,
              แจ้งเตือนล่าสุด: formatThaiDateTime(r.lastSentAt)
            })
          )}
        </div>
      );
    }

    // -----------------------------------------------------------------------
    // GROUP 2: รายงานสมาชิกห้องสมุด
    // -----------------------------------------------------------------------
    if (reportId === 'rpt_mbr_fine_check' || reportId === 'rpt_fin_member_fines') {
      // Group live member_account transactions by mbrid (consistent with หน้าประวัติรายการย้อนหลัง)
      const accountsByMbrid = new Map<number, any[]>();
      for (const acc of circData.accounts) {
        const mbrid = Number(acc?.mbrid || 0);
        if (!mbrid) continue;
        if (!accountsByMbrid.has(mbrid)) accountsByMbrid.set(mbrid, []);
        accountsByMbrid.get(mbrid)!.push(acc);
      }

      const memberById = new Map<number, any>();
      for (const m of circData.members) {
        const mbrid = Number(m?.mbrid || 0);
        if (mbrid) memberById.set(mbrid, m);
      }

      // Include every member + any mbrid present in member_account
      const allMbrids = new Set<number>([
        ...Array.from(memberById.keys()),
        ...Array.from(accountsByMbrid.keys())
      ]);

      const hasDateRangeFilter = Boolean(startDate || endDate);

      const enrichedRows: any[] = [];
      for (const mbrid of allMbrids) {
        const m = memberById.get(mbrid);
        const allTxs = accountsByMbrid.get(mbrid) || [];

        const matchedTxs = hasDateRangeFilter
          ? allTxs.filter(tx => inDateRange(String(tx?.create_dt || '')))
          : allTxs;

        if (hasDateRangeFilter && matchedTxs.length === 0) continue;

        // Always compute true remaining fine balance across ALL member_account entries of this member
        let chargedTotal = 0;
        let paidTotal = 0;
        let netBalanceAllRaw = 0;
        for (const tx of allTxs) {
          const amt = Number(tx?.amount || 0);
          netBalanceAllRaw += amt;
          if (amt > 0) chargedTotal += amt;
          else if (amt < 0) paidTotal += Math.abs(amt);
        }

        const fineBalance =
          allTxs.length > 0
            ? Math.max(0, Number(netBalanceAllRaw.toFixed(2)))
            : Math.max(0, Number(m?.fine_balance || 0));

        // Latest transaction date (within active range if date range is set, else overall)
        let lastTxDt = '';
        for (const tx of matchedTxs) {
          const dt = String(tx?.create_dt || '');
          if (dt && (!lastTxDt || dt > lastTxDt)) {
            lastTxDt = dt;
          }
        }

        const firstTx = matchedTxs[0] || allTxs[0];
        const fullName = m
          ? `${m.pre_name && m.pre_name !== 'ไม่ระบุ' ? m.pre_name : ''}${m.first_name || ''} ${m.last_name || ''}`.trim()
          : String(firstTx?.member_name || '-').trim();
        const barcodeNmbr = String(m?.barcode_nmbr || firstTx?.member_barcode || '').trim();
        const memberClass = String(m?.class || firstTx?.member_class || '').trim();
        const memberDegree = String(m?.degree || m?.academy || m?.workplace || firstTx?.member_degree || '').trim();

        const deptParts: string[] = [];
        if (memberClass && memberClass !== '-') deptParts.push(memberClass);
        if (memberDegree && memberDegree !== '-' && memberDegree !== memberClass) deptParts.push(memberDegree);
        const departmentDisplay = deptParts.length > 0 ? deptParts.join(', ') : '-';

        enrichedRows.push({
          mbrid,
          barcode_nmbr: barcodeNmbr || String(mbrid),
          full_name: fullName || barcodeNmbr || '-',
          member_class: memberClass || '-',
          degree: memberDegree || '-',
          department_display: departmentDisplay,
          last_transaction_dt: lastTxDt || String(m?.last_transaction_dt || ''),
          tx_count: allTxs.length,
          fine_charged_total:
            allTxs.length > 0 ? Number(chargedTotal.toFixed(2)) : fineBalance,
          fine_paid_total: Number(paidTotal.toFixed(2)),
          fine_balance: fineBalance
        });
      }

      const parsedMinAmount = fineMinAmount.trim() !== '' ? Number(fineMinAmount) : null;

      const filteredFineRows = enrichedRows
        .filter(r => {
          if (fineStatusFilter === 'no_fine' && r.fine_balance > 0) return false;
          if (fineStatusFilter === 'has_history' && r.fine_balance <= 0) return false;
          if (parsedMinAmount !== null && !Number.isNaN(parsedMinAmount) && r.fine_balance < parsedMinAmount) {
            return false;
          }
          if (fineDegreeFilter && r.degree !== fineDegreeFilter) return false;
          if (fineMemberClassFilter && r.member_class !== fineMemberClassFilter) return false;
          return true;
        })
        .sort((a, b) => {
          if (b.fine_balance !== a.fine_balance) return b.fine_balance - a.fine_balance;
          if (b.last_transaction_dt !== a.last_transaction_dt) {
            return String(b.last_transaction_dt || '').localeCompare(String(a.last_transaction_dt || ''));
          }
          if (b.fine_charged_total !== a.fine_charged_total) return b.fine_charged_total - a.fine_charged_total;
          return String(a.barcode_nmbr || '').localeCompare(String(b.barcode_nmbr || ''), 'th', { numeric: true });
        });

      const debtors = filteredFineRows.filter(m => m.fine_balance > 0);
      const totalCharged = filteredFineRows.reduce((s, m) => s + m.fine_charged_total, 0);
      const totalPaid = filteredFineRows.reduce((s, m) => s + m.fine_paid_total, 0);
      const totalOutstanding = debtors.reduce((s, m) => s + m.fine_balance, 0);

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'จำนวนสมาชิกในรายการ', value: `${filteredFineRows.length.toLocaleString()} คน`, accent: '#3b82f6' },
              { label: 'สมาชิกค้างชำระค่าปรับ', value: `${debtors.length.toLocaleString()} คน`, accent: '#ef4444' },
              { label: 'ยอดตั้งหนี้ค่าปรับรวม', value: `${totalCharged.toLocaleString('th-TH', { minimumFractionDigits: 2 })} ฿`, accent: '#f59e0b' },
              { label: 'ยอดชำระแล้วรวม', value: `${totalPaid.toLocaleString('th-TH', { minimumFractionDigits: 2 })} ฿`, accent: '#10b981' },
              { label: 'ยอดคงเหลือรวม', value: `${totalOutstanding.toLocaleString('th-TH', { minimumFractionDigits: 2 })} ฿`, accent: '#dc2626' }
            ]}
          />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <InfographicDonutCard
              title="สัดส่วนสมาชิกค้างชำระ vs ไม่มีค่าปรับ"
              items={[
                { label: 'มียอดคงเหลือค้างชำระ', value: debtors.length, color: '#ef4444' },
                { label: 'ไม่มีค่าปรับค้างชำระ', value: Math.max(0, filteredFineRows.length - debtors.length), color: '#10b981' }
              ]}
              centerValue={filteredFineRows.length.toLocaleString()}
            />
            <InfographicHorizontalBarCard
              title="รายชื่อสมาชิกที่มียอดคงเหลือสูงสุด"
              items={[...debtors]
                .sort((a, b) => b.fine_balance - a.fine_balance)
                .map(m => ({
                  label: m.full_name || m.barcode_nmbr,
                  value: m.fine_balance,
                  color: '#ef4444'
                }))}
              unitLabel="บาท"
              maxItems={6}
              resolvedAccent={resolvedAccent}
            />
          </div>
          {renderDataTable(
            [
              {
                key: 'barcode_nmbr',
                label: 'รหัสสมาชิก',
                sortValue: r => String(r.barcode_nmbr || ''),
                render: r => <span className="font-mono font-bold">{r.barcode_nmbr}</span>
              },
              {
                key: 'full_name',
                label: 'ชื่อ - สกุล',
                sortValue: r => String(r.full_name || ''),
                render: r =>
                  renderMemberProfileLink(
                    { mbrid: r.mbrid, member_barcode: r.barcode_nmbr, member_name: r.full_name },
                    r.full_name
                  )
              },
              {
                key: 'department_display',
                label: 'ระดับชั้น / หน่วยงาน',
                sortValue: r => String(r.department_display || ''),
                render: r => r.department_display || '-'
              },
              {
                key: 'fine_charged_total',
                label: 'ค่าปรับทั้งหมด (บาท)',
                align: 'right',
                sortValue: r => Number(r.fine_charged_total || 0),
                render: r => (
                  <span
                    className={`font-semibold tabular-nums ${
                      Number(r.fine_charged_total || 0) > 0
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {Number(r.fine_charged_total || 0).toLocaleString('th-TH', { minimumFractionDigits: 2 })}
                  </span>
                )
              },
              {
                key: 'fine_balance',
                label: 'ยอดคงเหลือ (บาท)',
                align: 'right',
                sortValue: r => Number(r.fine_balance || 0),
                render: r => (
                  <span
                    className={`font-bold tabular-nums ${
                      Number(r.fine_balance || 0) > 0
                        ? 'text-rose-700 dark:text-rose-300'
                        : 'text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {Number(r.fine_balance || 0).toLocaleString('th-TH', { minimumFractionDigits: 2 })}
                  </span>
                )
              },
              {
                key: 'last_transaction_dt',
                label: 'วันที่',
                sortValue: r => String(r.last_transaction_dt || ''),
                render: r =>
                  r.last_transaction_dt ? (
                    <span className="tabular-nums text-slate-700 dark:text-slate-200">
                      {formatThaiShortDateTimeSlash(r.last_transaction_dt)}
                    </span>
                  ) : (
                    <span className="text-slate-400">-</span>
                  )
              }
            ],
            filteredFineRows,
            r => ({
              รหัสสมาชิก: r.barcode_nmbr,
              'ชื่อ - สกุล': r.full_name,
              'ระดับชั้น / หน่วยงาน': r.department_display || '-',
              'ค่าปรับทั้งหมด (บาท)': Number(r.fine_charged_total || 0).toFixed(2),
              'ยอดคงเหลือ (บาท)': Number(r.fine_balance || 0).toFixed(2),
              วันที่: r.last_transaction_dt ? formatThaiShortDateTimeSlash(r.last_transaction_dt) : '-'
            }),
            { enableColumnSort: true }
          )}
        </div>
      );
    }

    if (reportId === 'rpt_mbr_no_photo') {
      const rows = circData.members.filter(m => !String(m.image_url || '').trim());

      return (
        <div className="space-y-4">
          {memberSaveFeedback && (
            <div
              className={`px-4 py-3 rounded-xl text-xs font-bold flex items-center justify-between print:hidden ${
                memberSaveFeedback.ok
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70'
                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70'
              }`}
            >
              <span>{memberSaveFeedback.msg}</span>
              <button
                type="button"
                onClick={() => setMemberSaveFeedback(null)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {renderDataTable(
            [
              { key: 'barcode_nmbr', label: 'รหัสสมาชิก', render: r => <span className="font-mono font-bold">{r.barcode_nmbr}</span> },
              {
                key: 'name',
                label: 'ชื่อ - สกุล',
                render: r => (
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    {`${r.pre_name && r.pre_name !== 'ไม่ระบุ' ? r.pre_name : ''}${r.first_name || ''} ${r.last_name || ''}`.trim()}
                  </span>
                )
              },
              { key: 'class', label: 'ประเภทสมาชิก', render: r => r.class || '-' },
              { key: 'degree', label: 'ระดับชั้น / หน่วยงาน', render: r => r.degree || r.academy || '-' },
              { key: 'home_phone', label: 'เบอร์โทร / อีเมล', render: r => r.home_phone || r.email || '-' },
              { key: 'is_active', label: 'สถานะสมาชิก', render: r => (r.is_active === 'N' ? 'ยกเลิก / ระงับ' : 'ใช้งานปกติ') },
              {
                key: 'actions',
                label: 'จัดการข้อมูลสมาชิก',
                align: 'center',
                render: r => (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMemberModal(r);
                      setMemberEditForm({
                        pre_name: r.pre_name || '',
                        first_name: r.first_name || '',
                        last_name: r.last_name || '',
                        class: r.class || '',
                        degree: r.degree || r.academy || '',
                        home_phone: r.home_phone || '',
                        email: r.email || '',
                        image_url: r.image_url || '',
                        is_active: r.is_active === 'N' ? 'N' : 'Y'
                      });
                    }}
                    className="p-1.5 rounded-lg text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer transition print:hidden"
                    title="แก้ไขข้อมูลสมาชิก"
                    aria-label="แก้ไขข้อมูลสมาชิก"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                )
              }
            ],
            rows,
            r => ({
              รหัสสมาชิก: r.barcode_nmbr,
              ชื่อสกุล: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
              ประเภท: r.class || '-',
              หน่วยงาน: r.degree || r.academy || '-',
              เบอร์โทร: r.home_phone || '-',
              สถานะ: r.is_active === 'N' ? 'ระงับ' : 'ปกติ'
            })
          )}
        </div>
      );
    }

    if (reportId === 'rpt_mbr_by_status') {
      const rows = circData.members;
      const activeCount = rows.filter(m => m.is_active !== 'N').length;
      const suspendedCount = rows.length - activeCount;

      const classMap = new Map<string, number>();
      for (const m of rows) {
        const cls = String(m.class || 'ไม่ระบุประเภท').trim();
        classMap.set(cls, (classMap.get(cls) || 0) + 1);
      }
      const classItems: ChartSeriesItem[] = Array.from(classMap.entries())
        .map(([label, value]) => ({ label, value }))
        .sort((a, b) => b.value - a.value);

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'จำนวนสมาชิกในรายงาน', value: `${rows.length.toLocaleString()} คน` },
              { label: 'ใช้งานปกติ', value: `${activeCount.toLocaleString()} คน`, accent: '#10b981' },
              { label: 'ยกเลิก / ระงับสิทธิ์', value: `${suspendedCount.toLocaleString()} คน`, accent: '#ef4444' },
              { label: 'จำนวนกลุ่มประเภทสมาชิก', value: `${classItems.length} ประเภท`, accent: '#3b82f6' }
            ]}
          />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <InfographicDonutCard
              title="สัดส่วนสถานะสมาชิก"
              items={[
                { label: 'ใช้งานปกติ', value: activeCount, color: '#10b981' },
                { label: 'ยกเลิก / ระงับ', value: suspendedCount, color: '#ef4444' }
              ]}
              centerValue={rows.length.toLocaleString()}
            />
            <InfographicHorizontalBarCard
              title="จำแนกตามประเภทสมาชิก"
              items={classItems}
              unitLabel="คน"
              resolvedAccent={resolvedAccent}
            />
          </div>
          {renderDataTable(
            [
              { key: 'barcode_nmbr', label: 'รหัสสมาชิก', render: r => <span className="font-mono font-bold">{r.barcode_nmbr}</span> },
              { key: 'name', label: 'ชื่อ - สกุล', render: r => <span className="font-bold text-slate-900 dark:text-slate-100">{`${r.pre_name && r.pre_name !== 'ไม่ระบุ' ? r.pre_name : ''}${r.first_name || ''} ${r.last_name || ''}`.trim()}</span> },
              { key: 'class', label: 'ประเภทสมาชิก' },
              { key: 'degree', label: 'ระดับชั้น / หน่วยงาน', render: r => r.degree || r.academy || '-' },
              { key: 'is_active', label: 'สถานะสมาชิก', render: r => (r.is_active === 'N' ? 'ยกเลิก / ระงับ' : 'ใช้งานปกติ') }
            ],
            rows,
            r => ({
              รหัสสมาชิก: r.barcode_nmbr,
              ชื่อสกุล: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
              ประเภท: r.class || '-',
              หน่วยงาน: r.degree || '-',
              สถานะ: r.is_active === 'N' ? 'ระงับ' : 'ปกติ'
            })
          )}
        </div>
      );
    }

    if (reportId === 'rpt_mbr_top_borrowers_dept') {
      const deptMap = new Map<string, { dept: string; borrows: number; uniqueMembers: Set<number> }>();
      for (const h of checkoutHistory) {
        const dept = String(h.member_degree || 'ไม่ระบุหน่วยงาน');
        const cur = deptMap.get(dept) || { dept, borrows: 0, uniqueMembers: new Set<number>() };
        cur.borrows++;
        if (h.mbrid) cur.uniqueMembers.add(Number(h.mbrid));
        deptMap.set(dept, cur);
      }
      const rows = Array.from(deptMap.values())
        .map(d => ({ dept: d.dept, borrows: d.borrows, memberCount: d.uniqueMembers.size }))
        .sort((a, b) => b.borrows - a.borrows);

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'จำนวนหน่วยงานที่ยืม', value: `${rows.length.toLocaleString()} หน่วยงาน` },
              { label: 'จำนวนครั้งการยืมรวม', value: `${checkoutHistory.length.toLocaleString()} ครั้ง`, accent: '#10b981' },
              { label: 'หน่วยงานที่ยืมสูงสุด', value: rows[0]?.dept || '-', sub: rows[0] ? `${rows[0].borrows.toLocaleString()} ครั้ง` : undefined, accent: '#3b82f6' }
            ]}
          />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <InfographicHorizontalBarCard
              title="อันดับหน่วยงาน / ระดับชั้นที่มีสถิติการยืมสูงสุด"
              items={rows.map(r => ({ label: r.dept, value: r.borrows }))}
              unitLabel="ครั้ง"
              maxItems={8}
              resolvedAccent={resolvedAccent}
            />
            <InfographicDonutCard
              title="สัดส่วนการยืมตามหน่วยงาน"
              items={rows.slice(0, 7).map(r => ({ label: r.dept, value: r.borrows }))}
              centerValue={checkoutHistory.length.toLocaleString()}
            />
          </div>
          {renderDataTable(
            [
              { key: 'dept', label: 'หน่วยงาน / ระดับชั้น', render: r => <span className="font-bold text-slate-900 dark:text-slate-100">{r.dept}</span> },
              { key: 'memberCount', label: 'จำนวนสมาชิกที่ยืม (คน)', align: 'right', render: r => r.memberCount.toLocaleString() },
              { key: 'borrows', label: 'จำนวนครั้งการยืมรวม', align: 'right', render: r => r.borrows.toLocaleString() }
            ],
            rows,
            r => ({ หน่วยงาน: r.dept, จำนวนสมาชิก: r.memberCount, จำนวนยืมรวม: r.borrows })
          )}
        </div>
      );
    }

    // -----------------------------------------------------------------------
    // GROUP 2: Member History & Active Circulation Items
    // -----------------------------------------------------------------------
    if (reportId === 'rpt_mbr_borrow_return_history' || reportId === 'rpt_mbr_circ_items') {
      const rows = filteredHistory.filter(h => inDateRange(h.status_begin_dt));

      const monthlyTrend = THAI_MONTHS.map((m, idx) => ({
        label: m,
        value: rows.filter(h => {
          const dt = new Date(h.status_begin_dt);
          return !Number.isNaN(dt.getTime()) && dt.getMonth() === idx;
        }).length
      }));

      const deptMap = new Map<string, number>();
      for (const h of rows) {
        const d = String(h.member_degree || 'ไม่ระบุระดับชั้น');
        deptMap.set(d, (deptMap.get(d) || 0) + 1);
      }
      const deptSeries: ChartSeriesItem[] = Array.from(deptMap.entries())
        .map(([label, value]) => ({ label, value }))
        .sort((a, b) => b.value - a.value);

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'จำนวนรายการธุรกรรมทั้งหมด', value: `${rows.length.toLocaleString()} ครั้ง` },
              { label: 'จำนวนหน่วยงาน/ชั้นที่ทำรายการ', value: `${deptSeries.length} กลุ่ม`, accent: '#10b981' },
              { label: 'หน่วยงานทำรายการสูงสุด', value: deptSeries[0]?.label || '-', sub: deptSeries[0] ? `${deptSeries[0].value} ครั้ง` : undefined, accent: '#3b82f6' }
            ]}
          />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <InfographicVerticalBarCard
                title={`แนวโน้มรายเดือน (${meta.title})`}
                series={monthlyTrend}
                primaryLabel="จำนวนรายการ (ครั้ง)"
                resolvedAccent={resolvedAccent}
              />
            </div>
            <InfographicHorizontalBarCard
              title="จำแนกตามระดับชั้น / หน่วยงาน"
              items={deptSeries}
              unitLabel="ครั้ง"
              maxItems={6}
              resolvedAccent={resolvedAccent}
            />
          </div>
          {renderDataTable(
            [
              { key: 'status_begin_dt', label: 'วันที่ทำรายการ', render: r => formatThaiDateTime(r.status_begin_dt) },
              { key: 'book_barcode', label: 'เลขทะเบียน', render: r => <span className="font-mono font-bold">{r.book_barcode}</span> },
              { key: 'book_title', label: 'ชื่อเรื่อง (คลิกเพื่อจัดการบรรณานุกรม)', render: r => renderCatalogBookTitleLink(r, r.book_title) },
              { key: 'member_name', label: 'สมาชิก / ผู้ยืม', render: r => renderMemberProfileLink(r, r.member_name) },
              { key: 'member_degree', label: 'ระดับชั้น / หน่วยงาน' },
              { key: 'status_description', label: 'สถานะรายการ' },
              { key: 'due_back_dt', label: 'กำหนดคืน', render: r => (r.due_back_dt ? String(r.due_back_dt).slice(0, 10) : '-') }
            ],
            rows,
            r => ({
              วันที่ทำรายการ: r.status_begin_dt,
              เลขทะเบียน: r.book_barcode,
              ชื่อเรื่อง: r.book_title,
              สมาชิก: r.member_name,
              หน่วยงาน: r.member_degree,
              สถานะ: r.status_description,
              กำหนดคืน: r.due_back_dt || '-'
            })
          )}
        </div>
      );
    }

    // -----------------------------------------------------------------------
    // GROUP 3: ประวัติย้อนหลังการยืม - คืนทรัพยากรสารสนเทศ (No charts/infographics)
    // -----------------------------------------------------------------------
    if (reportId === 'rpt_bor_history_all') {
      const rows = filteredHistory.filter(h => inDateRange(h.checkout_dt || h.status_begin_dt));

      return (
        <div className="space-y-4">
          {renderDataTable(
            [
              { key: 'book_barcode', label: 'รหัสบาร์โค้ด', render: r => <span className="font-mono font-bold">{r.book_barcode || '-'}</span> },
              { key: 'call_number', label: 'เลขเรียกหนังสือ', render: r => <span className="font-mono">{r.call_number || '-'}</span> },
              { key: 'book_title', label: 'ชื่อเรื่อง', render: r => renderCatalogBookTitleLink(r, r.book_title) },
              { key: 'book_author', label: 'ผู้แต่ง', render: r => r.book_author || '-' },
              { key: 'resource_type', label: 'ประเภททรัพยากร', render: r => r.resource_type || '-' },
              { key: 'storage_location', label: 'สถานที่จัดเก็บ', render: r => r.storage_location || '-' },
              { key: 'library_branch', label: 'สาขาห้องสมุด', render: r => (r.library_branch && r.library_branch !== '-' ? r.library_branch : defaultBranchLabel) },
              { key: 'member_name', label: 'ชื่อสมาชิก', render: r => renderMemberProfileLink(r, r.member_name) },
              { key: 'checkout_dt', label: 'วันที่ยืม', render: r => formatThaiShortDateTime(r.checkout_dt || (['out', 'rnw'].includes(String(r.status_cd)) ? r.status_begin_dt : null)) },
              { key: 'due_back_dt', label: 'กำหนดคืน', render: r => formatThaiShortDateTime(r.due_back_dt, false) },
              { key: 'return_dt', label: 'วันที่คืน', render: r => formatThaiShortDateTime(r.return_dt) },
              {
                key: 'status_description',
                label: 'สถานะ',
                render: r => {
                  const cd = String(r.status_cd || '').trim().toLowerCase();
                  const label = r.status_description || resolveBiblioStatusDescription(cd, biblioStatuses) || '-';
                  const cls =
                    cd === 'in'
                      ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                      : cd === 'crt'
                      ? 'text-amber-700 dark:text-amber-300 font-semibold'
                      : cd === 'out' || cd === 'rnw'
                      ? 'text-indigo-700 dark:text-indigo-300 font-semibold'
                      : cd === 'lst' || cd === 'mnd'
                      ? 'text-rose-700 dark:text-rose-300 font-semibold'
                      : 'text-slate-700 dark:text-slate-300';
                  return <span className={cls}>{label}</span>;
                }
              },
              {
                key: 'student_confirmed',
                label: 'ยืนยันการยืม',
                align: 'center',
                render: r => renderStudentConfirmCell(r)
              },
              { key: 'operator_name', label: 'ผู้ให้บริการ', render: r => r.operator_name || '-' }
            ],
            rows,
            r => {
              const confirmRec = getHistoryRowConfirmation(r);
              return {
                รหัสบาร์โค้ด: r.book_barcode || '-',
                เลขเรียกหนังสือ: r.call_number || '-',
                ชื่อเรื่อง: r.book_title || '-',
                ผู้แต่ง: r.book_author || '-',
                ประเภททรัพยากร: r.resource_type || '-',
                สถานที่จัดเก็บ: r.storage_location || '-',
                สาขาห้องสมุด: r.library_branch && r.library_branch !== '-' ? r.library_branch : defaultBranchLabel,
                ชื่อสมาชิก: r.member_name || '-',
                วันที่ยืม: formatThaiShortDateTime(r.checkout_dt || (['out', 'rnw'].includes(String(r.status_cd)) ? r.status_begin_dt : null)),
                กำหนดคืน: formatThaiShortDateTime(r.due_back_dt, false),
                วันที่คืน: formatThaiShortDateTime(r.return_dt),
                สถานะ: r.status_description || resolveBiblioStatusDescription(r.status_cd, biblioStatuses) || '-',
                ยืนยันการยืม: confirmRec ? `✓ (${formatThaiConfirmDateTime(confirmRec.confirmedAt)})` : '-',
                ผู้ให้บริการ: r.operator_name || '-'
              };
            }
          )}
        </div>
      );
    }

    // -----------------------------------------------------------------------
    // GROUP 3: รายงานทรัพยากรที่ไม่ถูกยืม (Matches image 1, no charts)
    // -----------------------------------------------------------------------
    if (reportId === 'rpt_bor_never_borrowed') {
      const borrowedBookIds = new Set(circData.history.map(h => String(h.book_id || '')));
      const borrowedBarcodes = new Set(
        circData.history.map(h => String(h.book_barcode || '').trim().toLowerCase()).filter(Boolean)
      );
      const rows = filteredBooks
        .filter(b => {
          const bar = String(b.accession_no || b.barcode || '').trim().toLowerCase();
          return (
            !borrowedBookIds.has(String(b.id)) &&
            (!bar || !borrowedBarcodes.has(bar)) &&
            !isCheckedOutStatus(b.status, biblioStatuses)
          );
        })
        .sort((a, b) =>
          String(b.created_at || b.date_added || b.updated_at || '').localeCompare(
            String(a.created_at || a.date_added || a.updated_at || '')
          )
        );

      return (
        <div className="space-y-4">
          {renderDataTable(
            [
              {
                key: 'title',
                label: 'หนังสือ',
                render: r => renderCatalogBookTitleLink(r)
              },
              {
                key: 'created_at',
                label: 'วันที่บันทึก',
                align: 'center',
                render: r => (
                  <span className="tabular-nums text-slate-700 dark:text-slate-200">
                    {formatThaiShortDateTime(r.created_at || r.date_added || r.updated_at)}
                  </span>
                )
              }
            ],
            rows,
            r => ({
              หนังสือ: r.title || '-',
              วันที่บันทึก: formatThaiShortDateTime(r.created_at || r.date_added || r.updated_at)
            })
          )}
        </div>
      );
    }

    // -----------------------------------------------------------------------
    // GROUP 3 & 4: Checkout-Only & Return-Only History Reports (Exact 7 Columns)
    // - rpt_bor_checkout_history (ยืมออกเท่านั้น)
    // - rpt_bor_rec_summary (หนังสือแนะนำที่ยืมออกเท่านั้น)
    // - rpt_bor_rec_monthly (หนังสือแนะนำประจำเดือนที่ยืมออกเท่านั้น)
    // - rpt_ret_history (รายการที่คืนแล้วเท่านั้น)
    // -----------------------------------------------------------------------
    if (
      reportId === 'rpt_bor_checkout_history' ||
      reportId === 'rpt_bor_rec_summary' ||
      reportId === 'rpt_bor_rec_monthly' ||
      reportId === 'rpt_ret_history'
    ) {
      let recommendedIds = new Set<string>();
      try {
        const savedRec = JSON.parse(localStorage.getItem('iab_recommended_book_ids') || '[]');
        if (Array.isArray(savedRec)) recommendedIds = new Set(savedRec.map(String));
      } catch {}

      const isRecommendedRow = (h: any) => {
        if (h.is_recommended) return true;
        if (h.book_id && recommendedIds.has(String(h.book_id))) return true;
        const bk = findBookRecord(h);
        return Boolean(bk?.is_recommended || (bk?.id && recommendedIds.has(String(bk.id))));
      };

      const rows =
        reportId === 'rpt_ret_history'
          ? returnHistory
          : reportId === 'rpt_bor_checkout_history'
            ? checkoutHistory
            : checkoutHistory.filter(isRecommendedRow);

      const monthlySeries = THAI_MONTHS.map((m, idx) => ({
        label: m,
        value: rows.filter(h => {
          const dt = new Date(reportId === 'rpt_ret_history' ? h.return_dt || h.status_begin_dt : h.checkout_dt || h.status_begin_dt);
          return !Number.isNaN(dt.getTime()) && dt.getMonth() === idx;
        }).length
      }));

      const deptMap = new Map<string, number>();
      for (const h of rows) {
        const d = String(h.member_degree || 'ไม่ระบุระดับชั้น');
        deptMap.set(d, (deptMap.get(d) || 0) + 1);
      }
      const deptSeries: ChartSeriesItem[] = Array.from(deptMap.entries())
        .map(([label, value]) => ({ label, value }))
        .sort((a, b) => b.value - a.value);

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              {
                label: reportId === 'rpt_ret_history' ? 'จำนวนรายการคืนทั้งหมด' : 'จำนวนรายการยืมออกทั้งหมด',
                value: `${rows.length.toLocaleString()} ครั้ง`
              },
              { label: 'จำนวนระดับชั้น / แผนก', value: `${deptSeries.length} กลุ่ม`, accent: '#10b981' },
              {
                label: 'ระดับชั้น / แผนกสูงสุด',
                value: deptSeries[0]?.label || '-',
                sub: deptSeries[0] ? `${deptSeries[0].value} ครั้ง` : undefined,
                accent: '#3b82f6'
              }
            ]}
          />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <InfographicVerticalBarCard
                title={`แนวโน้มรายเดือน (${meta.title})`}
                series={monthlySeries}
                primaryLabel={reportId === 'rpt_ret_history' ? 'จำนวนคืน (ครั้ง)' : 'จำนวนยืมออก (ครั้ง)'}
                resolvedAccent={resolvedAccent}
              />
            </div>
            <InfographicHorizontalBarCard
              title="จำแนกตามระดับชั้น / แผนก"
              items={deptSeries}
              unitLabel="ครั้ง"
              maxItems={6}
              resolvedAccent={resolvedAccent}
            />
          </div>
          {renderDataTable(
            [
              { key: 'book_barcode', label: 'เลขทะเบียน', render: r => <span className="font-mono font-bold">{r.book_barcode || '-'}</span> },
              { key: 'book_title', label: 'ชื่อเรื่อง', render: r => renderCatalogBookTitleLink(r, r.book_title) },
              { key: 'member_name', label: 'ชื่อสมาชิก', render: r => renderMemberProfileLink(r, r.member_name) },
              { key: 'member_degree', label: 'ระดับชั้น/แผนก', render: r => r.member_degree || '-' },
              {
                key: 'checkout_dt',
                label: 'วันที่ยืม',
                render: r => formatThaiShortDateTime(r.checkout_dt || (reportId !== 'rpt_ret_history' ? r.status_begin_dt : null))
              },
              {
                key: 'return_dt',
                label: 'วันที่คืน',
                render: r => formatThaiShortDateTime(r.return_dt || (reportId === 'rpt_ret_history' ? r.status_begin_dt : null))
              },
              {
                key: 'student_confirmed',
                label: 'ยืนยันการยืม',
                align: 'center',
                render: r => renderStudentConfirmCell(r)
              },
              { key: 'operator_name', label: 'ผู้ให้บริการ', render: r => r.operator_name || '-' }
            ],
            rows,
            r => {
              const confirmRec = getHistoryRowConfirmation(r);
              return {
                เลขทะเบียน: r.book_barcode || '-',
                ชื่อเรื่อง: r.book_title || '-',
                ชื่อสมาชิก: r.member_name || '-',
                'ระดับชั้น/แผนก': r.member_degree || '-',
                วันที่ยืม: formatThaiShortDateTime(r.checkout_dt || (reportId !== 'rpt_ret_history' ? r.status_begin_dt : null)),
                วันที่คืน: formatThaiShortDateTime(r.return_dt || (reportId === 'rpt_ret_history' ? r.status_begin_dt : null)),
                ยืนยันการยืม: confirmRec ? `✓ (${formatThaiConfirmDateTime(confirmRec.confirmedAt)})` : '-',
                ผู้ให้บริการ: r.operator_name || '-'
              };
            }
          )}
        </div>
      );
    }

    // -----------------------------------------------------------------------
    // GROUP 3: รายงานทรัพยากรห้องสมุดยอดนิยม (with Borrower History Modal)
    // -----------------------------------------------------------------------
    if (reportId === 'rpt_bor_popular_books') {
      const map = new Map<
        string,
        {
          id: string;
          barcode: string;
          call_number: string;
          title: string;
          author: string;
          resource_type: string;
          storage_location: string;
          latestCheckoutDt: string;
          count: number;
          book_id?: any;
          borrowRecords: Array<{
            member_name: string;
            member_barcode: string;
            mbrid: number;
            checkout_dt: string;
            due_back_dt: string;
            return_dt: string;
          }>;
        }
      >();

      for (const h of checkoutHistory) {
        const key = String(h.book_barcode || h.book_id || h.book_title);
        const cur = map.get(key) || {
          id: key,
          barcode: h.book_barcode || '-',
          call_number: h.call_number || '-',
          title: h.book_title || '-',
          author: h.book_author || '-',
          resource_type: h.resource_type || '-',
          storage_location: h.storage_location || '-',
          latestCheckoutDt: h.checkout_dt || h.status_begin_dt || '',
          count: 0,
          book_id: h.book_id,
          borrowRecords: [] as Array<{
            member_name: string;
            member_barcode: string;
            mbrid: number;
            checkout_dt: string;
            due_back_dt: string;
            return_dt: string;
          }>
        };
        cur.count++;
        const dt = h.checkout_dt || h.status_begin_dt || '';
        if (dt && (!cur.latestCheckoutDt || dt > cur.latestCheckoutDt)) {
          cur.latestCheckoutDt = dt;
        }
        cur.borrowRecords.push({
          member_name: h.member_name || '-',
          member_barcode: h.member_barcode || '-',
          mbrid: Number(h.mbrid || 0),
          checkout_dt: dt,
          due_back_dt: h.due_back_dt || '',
          return_dt: h.return_dt || ''
        });
        map.set(key, cur);
      }

      const rows = Array.from(map.values()).sort((a, b) => b.count - a.count);
      const totalCheckouts = rows.reduce((s, r) => s + r.count, 0);

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'จำนวนชื่อเรื่องที่ถูกยืม', value: `${rows.length.toLocaleString()} เรื่อง` },
              { label: 'ยอดยืมสะสมทั้งหมด', value: `${totalCheckouts.toLocaleString()} ครั้ง`, accent: '#10b981' },
              { label: 'หนังสือยอดนิยมอันดับ 1', value: rows[0] ? `${rows[0].count} ครั้ง` : '0', sub: rows[0]?.title || '-', accent: '#f59e0b' }
            ]}
          />
          <InfographicHorizontalBarCard
            title="กราฟ 10 อันดับหนังสือยอดนิยมที่มีผู้ยืมมากที่สุด"
            items={rows.map(r => ({ label: r.title, value: r.count }))}
            unitLabel="ครั้ง"
            maxItems={10}
            resolvedAccent={resolvedAccent}
          />
          {renderDataTable(
            [
              { key: 'barcode', label: 'เลขรหัสบาร์โค๊ด', render: r => <span className="font-mono font-bold">{r.barcode}</span> },
              { key: 'call_number', label: 'เลขเรียกหนังสือ', render: r => <span className="font-mono">{r.call_number}</span> },
              { key: 'title', label: 'ชื่อเรื่อง', render: r => renderCatalogBookTitleLink(r) },
              { key: 'author', label: 'ผู้แต่ง', render: r => r.author || '-' },
              { key: 'resource_type', label: 'ประเภททรัพยากร', render: r => r.resource_type || '-' },
              { key: 'storage_location', label: 'สถานที่จัดเก็บ', render: r => r.storage_location || '-' },
              { key: 'latestCheckoutDt', label: 'วันที่ยืม', render: r => formatThaiShortDateTime(r.latestCheckoutDt) },
              {
                key: 'count',
                label: 'จำนวนครั้งที่ถูกยืม',
                align: 'center',
                render: r => (
                  <button
                    type="button"
                    onClick={() =>
                      setPopularBookHistoryModal({
                        title: r.title,
                        barcode: r.barcode,
                        records: r.borrowRecords
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/45 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 font-bold cursor-pointer transition"
                    title="คลิกเพื่อดูรายชื่อสมาชิกที่เคยยืมหนังสือเล่มนี้"
                  >
                    <span>{r.count.toLocaleString()} ครั้ง</span>
                    <span className="text-[10px] font-semibold underline print:hidden">ดูผู้ยืม</span>
                  </button>
                )
              }
            ],
            rows,
            r => ({
              เลขรหัสบาร์โค๊ด: r.barcode,
              เลขเรียกหนังสือ: r.call_number,
              ชื่อเรื่อง: r.title,
              ผู้แต่ง: r.author,
              ประเภททรัพยากร: r.resource_type,
              สถานที่จัดเก็บ: r.storage_location,
              วันที่ยืม: formatThaiShortDateTime(r.latestCheckoutDt),
              จำนวนครั้งที่ถูกยืม: r.count
            })
          )}
        </div>
      );
    }

    // -----------------------------------------------------------------------
    // GROUP 3: รายงานยอดนักอ่าน (Period + Reader Grade/Position Group Filters)
    // -----------------------------------------------------------------------
    if (reportId === 'rpt_bor_top_readers') {
      const readerCheckouts = circData.history.filter(h => {
        if (!['out', 'rnw'].includes(String(h.status_cd || '').toLowerCase())) return false;
        const dt = h.checkout_dt || h.status_begin_dt;
        if (!inDateRange(dt)) return false;
        if (!matchesPeriodFilter(dt, periodFilter)) return false;
        if (readerGroupFilter) {
          const grp = classifyReaderGroup(h.member_degree, h.member_class);
          if (grp !== readerGroupFilter) return false;
        }
        return true;
      });

      const map = new Map<
        string,
        { mbrid: number; barcode: string; name: string; degree: string; readerGroup: string; count: number }
      >();
      for (const h of readerCheckouts) {
        if (!h.mbrid) continue;
        const key = String(h.mbrid);
        const grp = classifyReaderGroup(h.member_degree, h.member_class);
        const cur = map.get(key) || {
          mbrid: Number(h.mbrid),
          barcode: h.member_barcode || '-',
          name: h.member_name || '-',
          degree: h.member_degree || '-',
          readerGroup: grp,
          count: 0
        };
        cur.count++;
        map.set(key, cur);
      }
      const rows = Array.from(map.values()).sort((a, b) => b.count - a.count);

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'จำนวนนักอ่านที่มีประวัติยืม', value: `${rows.length.toLocaleString()} คน` },
              { label: 'ยอดนักอ่านอันดับ 1', value: rows[0]?.name || '-', sub: rows[0] ? `ยืม ${rows[0].count} เล่ม` : undefined, accent: '#f59e0b' },
              { label: 'รวมจำนวนเล่มที่ยืมทั้งหมด', value: `${rows.reduce((s, r) => s + r.count, 0).toLocaleString()} เล่ม`, accent: '#10b981' }
            ]}
          />
          <InfographicHorizontalBarCard
            title="กราฟ 10 อันดับยอดนักอ่าน"
            items={rows.map(r => ({ label: `${r.name} (${r.readerGroup})`, value: r.count }))}
            unitLabel="เล่ม"
            maxItems={10}
            resolvedAccent={resolvedAccent}
          />
          {renderDataTable(
            [
              { key: 'barcode', label: 'รหัสสมาชิก', render: r => <span className="font-mono font-bold">{r.barcode}</span> },
              { key: 'name', label: 'ชื่อ - สกุล นักอ่าน', render: r => renderMemberProfileLink(r, r.name) },
              { key: 'readerGroup', label: 'กลุ่มระดับชั้น / ตำแหน่ง', render: r => <span className="font-semibold text-indigo-700 dark:text-indigo-300">{r.readerGroup}</span> },
              { key: 'degree', label: 'ระดับชั้น / แผนกเดิม', render: r => r.degree || '-' },
              { key: 'count', label: 'จำนวนหนังสือที่ยืม (เล่ม)', align: 'right', render: r => <span className="font-bold text-slate-900 dark:text-slate-100">{r.count.toLocaleString()}</span> }
            ],
            rows,
            r => ({
              รหัสสมาชิก: r.barcode,
              ชื่อสกุล: r.name,
              กลุ่มระดับชั้นตำแหน่ง: r.readerGroup,
              ระดับชั้นแผนกเดิม: r.degree,
              จำนวนยืม: r.count
            })
          )}
        </div>
      );
    }

    // -----------------------------------------------------------------------
    // GROUP 3: รายงานทรัพยากรที่ถูกยืมต่อ (with Renewal Queue Detail Modal)
    // -----------------------------------------------------------------------
    if (reportId === 'rpt_bor_renewed') {
      const renewedEvents = filteredHistory.filter(
        h => (Number(h.renewal_count || 0) > 0 || String(h.status_cd || '').toLowerCase() === 'rnw') && inDateRange(h.status_begin_dt)
      );

      const map = new Map<
        string,
        {
          id: string;
          barcode: string;
          call_number: string;
          title: string;
          book_id?: any;
          totalRenewals: number;
          records: Array<{
            queueNo: number;
            member_name: string;
            member_barcode: string;
            mbrid: number;
            renewal_count: number;
            renew_dt: string;
          }>;
        }
      >();

      for (const h of renewedEvents) {
        const key = String(h.book_barcode || h.book_id || h.book_title);
        const cur = map.get(key) || {
          id: key,
          barcode: h.book_barcode || '-',
          call_number: h.call_number || '-',
          title: h.book_title || '-',
          book_id: h.book_id,
          totalRenewals: 0,
          records: [] as Array<{
            queueNo: number;
            member_name: string;
            member_barcode: string;
            mbrid: number;
            renewal_count: number;
            renew_dt: string;
          }>
        };
        const rnwNum = Math.max(1, Number(h.renewal_count || 1));
        cur.totalRenewals += 1;
        cur.records.push({
          queueNo: cur.records.length + 1,
          member_name: h.member_name || '-',
          member_barcode: h.member_barcode || '-',
          mbrid: Number(h.mbrid || 0),
          renewal_count: rnwNum,
          renew_dt: h.status_begin_dt || ''
        });
        map.set(key, cur);
      }

      const rows = Array.from(map.values()).sort((a, b) => b.totalRenewals - a.totalRenewals);
      const totalRenewCount = rows.reduce((s, r) => s + r.totalRenewals, 0);

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'จำนวนทรัพยากรที่ถูกยืมต่อ', value: `${rows.length.toLocaleString()} รายการ` },
              { label: 'จำนวนครั้งยืมต่อรวมทั้งหมด', value: `${totalRenewCount.toLocaleString()} ครั้ง`, accent: '#3b82f6' }
            ]}
          />
          <InfographicHorizontalBarCard
            title="อันดับทรัพยากรที่ถูกยืมต่อมากที่สุด"
            items={rows.map(r => ({ label: r.title, value: r.totalRenewals }))}
            unitLabel="ครั้ง"
            maxItems={8}
            resolvedAccent={resolvedAccent}
          />
          {renderDataTable(
            [
              { key: 'barcode', label: 'เลขรหัสบาร์โค๊ด', render: r => <span className="font-mono font-bold">{r.barcode}</span> },
              { key: 'call_number', label: 'เลขเรียกหนังสือ', render: r => <span className="font-mono">{r.call_number}</span> },
              { key: 'title', label: 'ชื่อเรื่อง', render: r => renderCatalogBookTitleLink(r) },
              {
                key: 'totalRenewals',
                label: 'จำนวนครั้งที่ถูกยืมต่อ',
                align: 'center',
                render: r => (
                  <button
                    type="button"
                    onClick={() =>
                      setRenewedBookHistoryModal({
                        title: r.title,
                        barcode: r.barcode,
                        records: r.records
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/45 border border-blue-200 dark:border-blue-800/70 text-blue-800 dark:text-blue-300 font-bold cursor-pointer transition"
                    title="คลิกเพื่อดูรายละเอียดผู้ที่เคยยืมต่อหนังสือเล่มนี้"
                  >
                    <span>{r.totalRenewals.toLocaleString()} ครั้ง</span>
                    <span className="text-[10px] font-semibold underline print:hidden">ดูรายละเอียด</span>
                  </button>
                )
              }
            ],
            rows,
            r => ({
              เลขรหัสบาร์โค๊ด: r.barcode,
              เลขเรียกหนังสือ: r.call_number,
              ชื่อเรื่อง: r.title,
              จำนวนครั้งที่ถูกยืมต่อ: r.totalRenewals
            })
          )}
        </div>
      );
    }

    // -----------------------------------------------------------------------
    // GROUP 3: รายงานการยืมระยะยาว (Matches image 2 + Borrower & Overdue, NO charts)
    // -----------------------------------------------------------------------
    if (reportId === 'rpt_bor_long_term') {
      const todayMs = Date.now();
      const longTermEntries: Array<{
        id: string;
        barcode: string;
        title: string;
        author: string;
        book_id: string;
        mbrid: number;
        member_name: string;
        member_barcode: string;
        checkout_dt: string;
        due_back_dt: string;
        isReturned: boolean;
        statusLabel: string;
        durationLabel: string;
        durationDays: number;
        overdueDays: number;
      }> = [];

      const representedActiveBarcodes = new Set<string>();

      for (let i = 0; i < circData.history.length; i++) {
        const h = circData.history[i];
        const cd = String(h.status_cd || '').toLowerCase();
        if (cd !== 'out') continue;

        const checkoutDt = h.checkout_dt || h.status_begin_dt || '';
        const returnDt = h.return_dt || null;
        const isReturned = Boolean(returnDt);
        const { label: durationLabel, totalDays: durationDays } = formatDurationBetween(checkoutDt, returnDt);

        if (!isReturned && h.book_barcode) {
          representedActiveBarcodes.add(String(h.book_barcode).trim().toLowerCase());
        }

        const dueStr = h.due_back_dt ? String(h.due_back_dt).slice(0, 10) : '';
        let overdueDays = 0;
        if (dueStr) {
          const refEndMs = isReturned && returnDt ? new Date(returnDt).getTime() : todayMs;
          const dueMs = new Date(dueStr).getTime();
          if (!Number.isNaN(refEndMs) && !Number.isNaN(dueMs) && refEndMs > dueMs) {
            overdueDays = Math.floor((refEndMs - dueMs) / 86400000);
          }
        }

        longTermEntries.push({
          id: `lt_hist_${h.copyid}_${checkoutDt}_${i}`,
          barcode: h.book_barcode || '-',
          title: h.book_title || '-',
          author: h.book_author || '',
          book_id: h.book_id || '',
          mbrid: Number(h.mbrid || 0),
          member_name: h.member_name || '-',
          member_barcode: h.member_barcode || '',
          checkout_dt: checkoutDt,
          due_back_dt: h.due_back_dt || '',
          isReturned,
          statusLabel: isReturned ? 'คืนแล้ว' : 'อยู่ระหว่างการยืม',
          durationLabel,
          durationDays,
          overdueDays
        });
      }

      // Also include active checked-out books that may not have an 'out' row in biblio_status_hist
      for (const b of books) {
        if (!isCheckedOutStatus(b.status, biblioStatuses)) continue;
        const bar = String(b.accession_no || b.barcode || '').trim().toLowerCase();
        if (bar && representedActiveBarcodes.has(bar)) continue;
        const checkoutDt = b.borrowed_at || b.checkout_date || b.updated_at || '';
        if (!checkoutDt) continue;
        const { label: durationLabel, totalDays: durationDays } = formatDurationBetween(checkoutDt, null);
        const dueStr = String(b.due_date || b.due_back_dt || '').slice(0, 10);
        const overdueDays =
          dueStr && new Date(dueStr).getTime() < todayMs
            ? Math.max(0, Math.floor((todayMs - new Date(dueStr).getTime()) / 86400000))
            : 0;

        longTermEntries.push({
          id: `lt_bk_${b.id}`,
          barcode: b.accession_no || b.barcode || '-',
          title: b.title || '-',
          author: b.author || '',
          book_id: b.id,
          mbrid: resolveMemberMbrid({ borrower_id: b.borrower_id, borrower_name: b.borrower_name }),
          member_name: b.borrower_name || '-',
          member_barcode: b.borrower_id || '',
          checkout_dt: checkoutDt,
          due_back_dt: b.due_date || b.due_back_dt || '',
          isReturned: false,
          statusLabel: 'อยู่ระหว่างการยืม',
          durationLabel,
          durationDays,
          overdueDays
        });
      }

      const rows = longTermEntries
        .filter(item => {
          if (item.durationDays < longTermMinDays) return false;
          if (longTermStatusFilter === 'active' && item.isReturned) return false;
          if (longTermStatusFilter === 'returned' && !item.isReturned) return false;
          if (!inDateRange(item.checkout_dt)) return false;
          if (!matchesPeriodFilter(item.checkout_dt, periodFilter)) return false;
          return true;
        })
        .sort((a, b) => b.durationDays - a.durationDays);

      return (
        <div className="space-y-4">
          {renderDataTable(
            [
              { key: 'barcode', label: 'เลขรหัสบาร์โค๊ด', render: r => <span className="font-mono font-bold">{r.barcode}</span> },
              {
                key: 'title',
                label: 'หนังสือ',
                render: r =>
                  renderCatalogBookTitleLink(
                    r,
                    r.author && r.author !== '-' ? `${r.title} / ${r.author}` : r.title
                  )
              },
              { key: 'member_name', label: 'ชื่อผู้ยืม', render: r => renderMemberProfileLink(r, r.member_name) },
              { key: 'checkout_dt', label: 'วันที่ยืม', align: 'center', render: r => formatThaiShortDateTime(r.checkout_dt) },
              { key: 'due_back_dt', label: 'กำหนดคืน', align: 'center', render: r => formatThaiShortDateTime(r.due_back_dt, false) },
              {
                key: 'statusLabel',
                label: 'สถานะปัจจุบัน',
                align: 'center',
                render: r => (
                  <span className={`font-semibold ${r.isReturned ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
                    {r.statusLabel}
                  </span>
                )
              },
              { key: 'durationLabel', label: 'ระยะเวลาการยืม', align: 'center', render: r => <span className="font-bold text-slate-800 dark:text-slate-100">{r.durationLabel}</span> },
              {
                key: 'overdueDays',
                label: 'เกินกำหนด (วัน)',
                align: 'right',
                render: r =>
                  r.overdueDays > 0 ? (
                    <span className="font-bold text-rose-700 dark:text-rose-300">{r.overdueDays.toLocaleString()}</span>
                  ) : (
                    <span className="text-slate-400">-</span>
                  )
              }
            ],
            rows,
            r => ({
              เลขรหัสบาร์โค๊ด: r.barcode,
              หนังสือ: r.author && r.author !== '-' ? `${r.title} / ${r.author}` : r.title,
              ชื่อผู้ยืม: r.member_name,
              วันที่ยืม: formatThaiShortDateTime(r.checkout_dt),
              กำหนดคืน: formatThaiShortDateTime(r.due_back_dt, false),
              สถานะปัจจุบัน: r.statusLabel,
              ระยะเวลาการยืม: r.durationLabel,
              'เกินกำหนด (วัน)': r.overdueDays > 0 ? r.overdueDays : 0
            })
          )}
        </div>
      );
    }

    // -----------------------------------------------------------------------
    // GROUP 4: รายงานทรัพยากรที่เกินกำหนด (Start Date only, Sortable Columns, Member Link, NO charts)
    // -----------------------------------------------------------------------
    if (reportId === 'rpt_ret_overdue') {
      const todayIso = new Date().toISOString().slice(0, 10);

      // Build latest checkout date & mbrid lookup per book from circulation history
      const latestCheckoutByBook = new Map<string, any>();
      for (const h of circData.history) {
        if (!['out', 'rnw'].includes(String(h.status_cd || '').toLowerCase())) continue;
        const idKey = h.book_id ? `id:${String(h.book_id)}` : '';
        const barKey = h.book_barcode ? `bar:${String(h.book_barcode).trim().toLowerCase()}` : '';
        if (idKey && !latestCheckoutByBook.has(idKey)) latestCheckoutByBook.set(idKey, h);
        if (barKey && !latestCheckoutByBook.has(barKey)) latestCheckoutByBook.set(barKey, h);
      }

      const rows = books
        .filter(b => {
          if (!isCheckedOutStatus(b.status, biblioStatuses)) return false;
          const due = String(b.due_date || b.due_back_dt || '').slice(0, 10);
          return due && due < todayIso;
        })
        .map(b => {
          const rawBar = String(b.accession_no || b.barcode || '').trim().toLowerCase();
          const histMatch =
            (b.id ? latestCheckoutByBook.get(`id:${String(b.id)}`) : null) ||
            (rawBar ? latestCheckoutByBook.get(`bar:${rawBar}`) : null);
          const due = String(b.due_date || b.due_back_dt || '').slice(0, 10);
          const days = Math.max(1, Math.floor((Date.now() - new Date(due).getTime()) / 86400000));
          const checkoutDt = b.borrowed_at || b.checkout_date || histMatch?.checkout_dt || histMatch?.status_begin_dt || '';
          const mbrid = resolveMemberMbrid({
            mbrid: histMatch?.mbrid,
            borrower_id: b.borrower_id || histMatch?.member_barcode,
            borrower_name: b.borrower_name || histMatch?.member_name
          });
          return {
            ...b,
            accessionDisplay: b.accession_no || b.barcode || '-',
            callNumberDisplay: b.call_number || '-',
            borrowerNameDisplay: b.borrower_name || histMatch?.member_name || '-',
            borrowerGradeDisplay: b.borrower_grade || histMatch?.member_degree || '-',
            checkoutDt,
            dueStr: due,
            overdueDays: days,
            mbrid
          };
        })
        .filter(r => {
          if (!startDate) return true;
          const refDate = String(r.checkoutDt || r.dueStr || '').slice(0, 10);
          return !refDate || refDate >= startDate;
        });

      return (
        <div className="space-y-4">
          {renderDataTable(
            [
              {
                key: 'accessionDisplay',
                label: 'เลขทะเบียน',
                sortValue: r => r.accessionDisplay,
                render: r => <span className="font-mono font-bold">{r.accessionDisplay}</span>
              },
              {
                key: 'callNumberDisplay',
                label: 'เลขเรียกหนังสือ',
                sortValue: r => r.callNumberDisplay,
                render: r => <span className="font-mono">{r.callNumberDisplay}</span>
              },
              {
                key: 'title',
                label: 'ชื่อเรื่อง',
                sortValue: r => String(r.title || ''),
                render: r => renderCatalogBookTitleLink(r)
              },
              {
                key: 'borrowerNameDisplay',
                label: 'ผู้ยืม',
                sortValue: r => r.borrowerNameDisplay,
                render: r => renderMemberProfileLink(r, r.borrowerNameDisplay)
              },
              {
                key: 'borrowerGradeDisplay',
                label: 'ระดับชั้น / หน่วยงาน',
                sortValue: r => r.borrowerGradeDisplay,
                render: r => r.borrowerGradeDisplay
              },
              {
                key: 'checkoutDt',
                label: 'วันที่ยืม',
                sortValue: r => String(r.checkoutDt || ''),
                render: r => formatThaiShortDateTime(r.checkoutDt)
              },
              {
                key: 'dueStr',
                label: 'วันครบกำหนด',
                sortValue: r => r.dueStr,
                render: r => <span className="font-mono text-rose-700 dark:text-rose-300">{formatThaiShortDateTime(r.dueStr, false)}</span>
              },
              {
                key: 'overdueDays',
                label: 'เกินกำหนด (วัน)',
                align: 'right',
                sortValue: r => Number(r.overdueDays || 0),
                render: r => <span className="font-bold text-rose-700 dark:text-rose-300">{r.overdueDays.toLocaleString()}</span>
              }
            ],
            rows,
            r => ({
              เลขทะเบียน: r.accessionDisplay,
              เลขเรียกหนังสือ: r.callNumberDisplay,
              ชื่อเรื่อง: r.title,
              ผู้ยืม: r.borrowerNameDisplay,
              หน่วยงาน: r.borrowerGradeDisplay,
              วันที่ยืม: formatThaiShortDateTime(r.checkoutDt),
              ครบกำหนด: formatThaiShortDateTime(r.dueStr, false),
              'เกินกำหนด (วัน)': r.overdueDays
            }),
            { enableColumnSort: true }
          )}
        </div>
      );
    }

    if (reportId === 'rpt_hld_current' || reportId === 'rpt_hld_history') {
      const formatHoldAcc = (val: unknown): string => {
        const raw = String(val || '').trim();
        if (!raw || raw === '-') return '';
        if (/^\d+$/.test(raw) && raw.length < 10) return raw.padStart(10, '0');
        if (/^b\d+$/i.test(raw)) return raw.slice(1).padStart(10, '0');
        return raw;
      };

      const enrichHoldRecord = (raw: any, source: 'current' | 'history') => {
        const matchedBook = findBookRecord(raw);
        const mbridNum = Number(raw?.mbrid || 0);
        const rawMbrBarcode = String(raw?.member_barcode || '').trim();
        const matchedMember =
          (mbridNum > 0 ? holdLookupMaps.memberById.get(mbridNum) : null) ||
          (rawMbrBarcode ? holdLookupMaps.memberByBarcode.get(rawMbrBarcode.toLowerCase()) : null) ||
          null;

        const rawTitle = String(raw?.book_title || raw?.title || '').trim();
        const isPlaceholderTitle = !rawTitle || rawTitle === '-' || /^รายการ(ทรัพยากร)?\s*#/.test(rawTitle);
        const bookTitle =
          matchedBook?.title ||
          (!isPlaceholderTitle ? rawTitle : '') ||
          rawTitle ||
          'ไม่ระบุชื่อเรื่อง';

        const bookBarcode =
          formatHoldAcc(matchedBook?.accession_no || matchedBook?.barcode) ||
          formatHoldAcc(raw?.book_barcode || raw?.barcode || raw?.accession_no) ||
          (matchedBook?.id ? String(matchedBook.id) : raw?.copyid ? String(raw.copyid) : '-');

        const memberNameFromObj = matchedMember
          ? `${matchedMember.pre_name && matchedMember.pre_name !== 'ไม่ระบุ' ? matchedMember.pre_name : ''}${matchedMember.first_name || ''} ${matchedMember.last_name || ''}`.trim()
          : '';
        const rawMemberName = String(raw?.member_name || '').trim();
        const isPlaceholderMember = !rawMemberName || rawMemberName === '-' || /^สมาชิก\s*#/.test(rawMemberName);
        const memberName =
          memberNameFromObj ||
          (!isPlaceholderMember ? rawMemberName : '') ||
          (mbridNum > 0 ? `สมาชิก #${mbridNum}` : '-');

        const memberBarcode =
          String(matchedMember?.barcode_nmbr || raw?.member_barcode || (mbridNum > 0 ? String(mbridNum) : '')).trim() || '-';

        const storageLocation =
          String(
            matchedBook?.storage_location ||
              matchedBook?.category ||
              (raw?.storage_location && raw.storage_location !== '-' ? raw.storage_location : '') ||
              (raw?.category && raw.category !== '-' ? raw.category : '')
          ).trim() || '-';

        const rawBranch = String(
          matchedBook?.library_branch ||
            (raw?.library_branch && raw.library_branch !== '-' ? raw.library_branch : '')
        ).trim();
        const libraryBranch = rawBranch || defaultBranchLabel;

        const resourceType =
          String(
            matchedBook?.resource_type ||
              (raw?.resource_type && raw.resource_type !== '-' ? raw.resource_type : '')
          ).trim() || '-';

        const bookStatusDesc = matchedBook
          ? resolveBiblioStatusDescription(matchedBook.status, biblioStatuses).trim()
          : String(raw?.book_status || '').trim() || '-';

        const checkedOutNow = matchedBook
          ? isCheckedOutStatus(matchedBook.status, biblioStatuses)
          : Boolean(raw?.is_checked_out);

        const borrowerIdStr = String(matchedBook?.borrower_id || raw?.borrower_id || '').trim().toLowerCase();
        const checkedOutByReserver =
          Boolean(raw?.is_checked_out_by_reserver) ||
          (checkedOutNow &&
            Boolean(
              borrowerIdStr &&
                ((mbridNum > 0 && borrowerIdStr === String(mbridNum).toLowerCase()) ||
                  (memberBarcode !== '-' && borrowerIdStr === memberBarcode.toLowerCase()))
            ));

        const holdBeginDt = String(raw?.hold_begin_dt || raw?.reserved_at || raw?.status_begin_dt || raw?.created_at || '').trim();

        return {
          ...raw,
          _source: source,
          book_id: matchedBook?.id || raw?.book_id || '',
          bibid: Number(raw?.bibid || 0),
          copyid: Number(raw?.copyid || 0),
          mbrid: mbridNum,
          hold_begin_dt: holdBeginDt,
          book_title: bookTitle,
          title: bookTitle,
          book_barcode: bookBarcode,
          accession_no: bookBarcode,
          member_name: memberName,
          member_barcode: memberBarcode,
          storage_location: storageLocation,
          library_branch: libraryBranch,
          resource_type: resourceType,
          book_status: bookStatusDesc,
          is_checked_out: checkedOutNow,
          is_checked_out_by_reserver: checkedOutByReserver
        };
      };

      // Active unfulfilled reservations (currently waiting in queue, NOT yet picked up/checked out by reserver)
      const activeEnrichedHolds = (circData.reservations || [])
        .map(r => enrichHoldRecord(r, 'current'))
        .filter(r => {
          const st = String(r.status || 'active').trim().toLowerCase();
          if (['fulfilled', 'completed', 'cancelled', 'expired', 'returned'].includes(st)) return false;
          if (r.is_checked_out_by_reserver) return false;
          return true;
        })
        .sort((a, b) => String(b.hold_begin_dt || '').localeCompare(String(a.hold_begin_dt || '')));

      if (reportId === 'rpt_hld_current') {
        const q = searchQuery.trim().toLowerCase();
        const rows = q
          ? activeEnrichedHolds.filter(r =>
              [
                r.hold_begin_dt,
                r.book_title,
                r.book_barcode,
                r.member_name,
                r.member_barcode,
                r.storage_location,
                r.library_branch
              ]
                .join(' ')
                .toLowerCase()
                .includes(q)
            )
          : activeEnrichedHolds;

        const holdTitleMap = new Map<string, number>();
        let readyPickupCount = 0;
        let waitingReturnCount = 0;
        for (const r of rows) {
          const t = String(r.book_title || 'ไม่ระบุชื่อเรื่อง');
          holdTitleMap.set(t, (holdTitleMap.get(t) || 0) + 1);
          if (r.is_checked_out) waitingReturnCount += 1;
          else readyPickupCount += 1;
        }
        const topReserved: ChartSeriesItem[] = Array.from(holdTitleMap.entries())
          .map(([label, value]) => ({ label, value }))
          .sort((a, b) => b.value - a.value);

        return (
          <div className="space-y-5">
            <ReportKpiStrip
              resolvedAccent={resolvedAccent}
              items={[
                { label: 'รายการจองปัจจุบัน', value: `${rows.length.toLocaleString()} รายการ` },
                { label: 'จำนวนเรื่องที่ถูกจอง', value: `${topReserved.length.toLocaleString()} เรื่อง`, accent: '#3b82f6' },
                { label: 'พร้อมให้รับหนังสือ', value: `${readyPickupCount.toLocaleString()} รายการ`, accent: '#10b981' },
                { label: 'รอส่งคืนจากผู้ยืมเดิม', value: `${waitingReturnCount.toLocaleString()} รายการ`, accent: '#f59e0b' }
              ]}
            />
            <InfographicHorizontalBarCard
              title="หนังสือที่มียอดการจองสูงสุด (รายการจองปัจจุบัน)"
              items={topReserved}
              unitLabel="ครั้ง"
              maxItems={8}
              resolvedAccent={resolvedAccent}
            />
            {renderDataTable(
              [
                {
                  key: 'hold_begin_dt',
                  label: 'วันที่จอง',
                  sortValue: r => String(r.hold_begin_dt || ''),
                  render: r => (
                    <span className="whitespace-nowrap text-xs font-mono text-slate-700 dark:text-slate-200">
                      {String(r.hold_begin_dt || '').slice(0, 16).replace('T', ' ') || '-'}
                    </span>
                  )
                },
                {
                  key: 'book_title',
                  label: 'ชื่อเรื่อง (คลิกเพื่อจัดการบรรณานุกรม)',
                  sortValue: r => String(r.book_title || ''),
                  render: r => renderCatalogBookTitleLink(r, r.book_title || '-')
                },
                {
                  key: 'book_barcode',
                  label: 'เลขทะเบียน',
                  sortValue: r => String(r.book_barcode || ''),
                  render: r => <span className="font-mono whitespace-nowrap">{r.book_barcode || '-'}</span>
                },
                {
                  key: 'member_name',
                  label: 'ผู้จอง',
                  sortValue: r => String(r.member_name || ''),
                  render: r => <span className="font-medium text-slate-800 dark:text-slate-100">{r.member_name || '-'}</span>
                },
                {
                  key: 'member_barcode',
                  label: 'รหัสสมาชิก',
                  sortValue: r => String(r.member_barcode || ''),
                  render: r => <span className="font-mono whitespace-nowrap">{r.member_barcode || '-'}</span>
                },
                {
                  key: 'storage_location',
                  label: 'สถานที่จัดเก็บ',
                  sortValue: r => String(r.storage_location || ''),
                  render: r => <span className="text-xs text-slate-700 dark:text-slate-200">{r.storage_location || '-'}</span>
                },
                {
                  key: 'library_branch',
                  label: 'สาขา',
                  sortValue: r => String(r.library_branch || ''),
                  render: r => <span className="text-xs text-slate-700 dark:text-slate-200">{r.library_branch || '-'}</span>
                },
                {
                  key: 'queue_status',
                  label: 'สถานะคิวจอง',
                  sortValue: r => (r.is_checked_out ? 'รอหนังสือส่งคืน' : 'พร้อมให้รับหนังสือ'),
                  render: r =>
                    r.is_checked_out ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50 whitespace-nowrap">
                        รอหนังสือส่งคืน
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50 whitespace-nowrap">
                        พร้อมให้รับหนังสือ
                      </span>
                    )
                }
              ],
              rows,
              r => ({
                วันที่จอง: String(r.hold_begin_dt || '').slice(0, 16).replace('T', ' '),
                ชื่อเรื่อง: r.book_title,
                เลขทะเบียน: r.book_barcode,
                ผู้จอง: r.member_name,
                รหัสสมาชิก: r.member_barcode,
                สถานที่จัดเก็บ: r.storage_location,
                สาขา: r.library_branch,
                สถานะคิวจอง: r.is_checked_out ? 'รอหนังสือส่งคืน' : 'พร้อมให้รับหนังสือ'
              }),
              { enableColumnSort: true }
            )}
          </div>
        );
      }

      // -----------------------------------------------------------------------
      // rpt_hld_history: ประวัติย้อนหลังการจองทรัพยากรห้องสมุด (All past + current holds with full 6 filters)
      // -----------------------------------------------------------------------
      const activeKeySet = new Set<string>();
      for (const a of activeEnrichedHolds) {
        if (a.copyid > 0 && a.mbrid > 0) activeKeySet.add(`c:${a.copyid}_m:${a.mbrid}`);
        if (a.book_id && a.mbrid > 0) activeKeySet.add(`b:${a.book_id}_m:${a.mbrid}`);
      }

      // Build checkout lookup per (copyid/book_id + mbrid) to detect fulfilled reservations
      const checkoutEventsByKey = new Map<string, string[]>();
      for (const h of circData.history || []) {
        const cd = String(h.status_cd || '').trim().toLowerCase();
        if (cd !== 'out') continue;
        const dt = String(h.status_begin_dt || '').trim();
        const mid = Number(h.mbrid || 0);
        const cid = Number(h.copyid || 0);
        const bid = String(h.book_id || '').trim();
        if (cid > 0 && mid > 0) {
          const k = `c:${cid}_m:${mid}`;
          const arr = checkoutEventsByKey.get(k) || [];
          arr.push(dt);
          checkoutEventsByKey.set(k, arr);
        }
        if (bid && mid > 0) {
          const k = `b:${bid}_m:${mid}`;
          const arr = checkoutEventsByKey.get(k) || [];
          arr.push(dt);
          checkoutEventsByKey.set(k, arr);
        }
      }

      const histHoldRows = (circData.history || [])
        .filter(h => String(h.status_cd || '').trim().toLowerCase() === 'hld')
        .map(h => enrichHoldRecord(h, 'history'));

      // Deduplicate active holds against hld history rows by (copyid/book_id + mbrid + YYYY-MM-DD)
      const histDedupKeys = new Set<string>();
      for (const hr of histHoldRows) {
        const ymd = String(hr.hold_begin_dt || '').slice(0, 10);
        if (hr.copyid > 0 && hr.mbrid > 0) histDedupKeys.add(`c:${hr.copyid}_m:${hr.mbrid}_d:${ymd}`);
        if (hr.book_id && hr.mbrid > 0) histDedupKeys.add(`b:${hr.book_id}_m:${hr.mbrid}_d:${ymd}`);
      }

      const extraActiveRows = (circData.reservations || [])
        .map(r => enrichHoldRecord(r, 'current'))
        .filter(ar => {
          const ymd = String(ar.hold_begin_dt || '').slice(0, 10);
          const ck = ar.copyid > 0 && ar.mbrid > 0 ? `c:${ar.copyid}_m:${ar.mbrid}_d:${ymd}` : '';
          const bk = ar.book_id && ar.mbrid > 0 ? `b:${ar.book_id}_m:${ar.mbrid}_d:${ymd}` : '';
          return !(ck && histDedupKeys.has(ck)) && !(bk && histDedupKeys.has(bk));
        });

      const mergedHoldHistoryRaw = [...histHoldRows, ...extraActiveRows].sort((a, b) =>
        String(b.hold_begin_dt || '').localeCompare(String(a.hold_begin_dt || ''))
      );

      // Assign hold lifecycle status (mark only the newest row per active key as กำลังจอง)
      const markedActiveOnce = new Set<string>();
      const allHoldHistory = mergedHoldHistoryRaw.map(r => {
        const ck = r.copyid > 0 && r.mbrid > 0 ? `c:${r.copyid}_m:${r.mbrid}` : '';
        const bk = r.book_id && r.mbrid > 0 ? `b:${r.book_id}_m:${r.mbrid}` : '';
        const isActiveMatch =
          ((ck && activeKeySet.has(ck) && !markedActiveOnce.has(ck)) ||
            (bk && activeKeySet.has(bk) && !markedActiveOnce.has(bk))) &&
          !r.is_checked_out_by_reserver;

        let holdStatusCode: 'active' | 'fulfilled' | 'ended' = 'ended';
        let holdStatusLabel = 'สิ้นสุด / ยกเลิกการจอง';

        if (isActiveMatch) {
          if (ck) markedActiveOnce.add(ck);
          if (bk) markedActiveOnce.add(bk);
          holdStatusCode = 'active';
          holdStatusLabel = 'กำลังจอง / รอรับหนังสือ';
        } else {
          const outDates = [
            ...(ck ? checkoutEventsByKey.get(ck) || [] : []),
            ...(bk ? checkoutEventsByKey.get(bk) || [] : [])
          ];
          const wasCheckedOutAfterHold =
            r.is_checked_out_by_reserver ||
            outDates.some(dt => dt && (!r.hold_begin_dt || dt >= r.hold_begin_dt));
          if (wasCheckedOutAfterHold) {
            holdStatusCode = 'fulfilled';
            holdStatusLabel = 'รับหนังสือ / ยืมแล้ว';
          }
        }

        return {
          ...r,
          hold_status_code: holdStatusCode,
          hold_status_label: holdStatusLabel
        };
      });

      const q = searchQuery.trim().toLowerCase();
      const rows = allHoldHistory.filter(r => {
        if (!inDateRange(r.hold_begin_dt)) return false;
        if (filterResourceType && String(r.resource_type || '').trim() !== filterResourceType) return false;
        if (filterStorageLocation && String(r.storage_location || '').trim() !== filterStorageLocation) return false;
        if (filterBranch) {
          const br = String(r.library_branch || defaultBranchLabel).trim();
          if (br !== filterBranch) return false;
        }
        if (filterStatus) {
          const bkSt = String(r.book_status || '').trim();
          const hDesc = String(r.status_description || '').trim();
          const hLife = String(r.hold_status_label || '').trim();
          if (bkSt !== filterStatus && hDesc !== filterStatus && hLife !== filterStatus) return false;
        }
        if (q) {
          const hay = [
            r.hold_begin_dt,
            r.book_title,
            r.book_barcode,
            r.member_name,
            r.member_barcode,
            r.storage_location,
            r.library_branch,
            r.resource_type,
            r.book_status,
            r.hold_status_label
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const holdTitleMap = new Map<string, number>();
      let activeCount = 0;
      let fulfilledCount = 0;
      for (const r of rows) {
        const t = String(r.book_title || 'ไม่ระบุชื่อเรื่อง');
        holdTitleMap.set(t, (holdTitleMap.get(t) || 0) + 1);
        if (r.hold_status_code === 'active') activeCount += 1;
        else if (r.hold_status_code === 'fulfilled') fulfilledCount += 1;
      }
      const topReserved: ChartSeriesItem[] = Array.from(holdTitleMap.entries())
        .map(([label, value]) => ({ label, value }))
        .sort((a, b) => b.value - a.value);

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'ประวัติการจองทั้งหมด', value: `${rows.length.toLocaleString()} รายการ` },
              { label: 'กำลังจอง / รอรับหนังสือ', value: `${activeCount.toLocaleString()} รายการ`, accent: '#f59e0b' },
              { label: 'รับหนังสือ / ยืมแล้ว', value: `${fulfilledCount.toLocaleString()} รายการ`, accent: '#10b981' },
              { label: 'จำนวนเรื่องที่เคยถูกจอง', value: `${topReserved.length.toLocaleString()} เรื่อง`, accent: '#3b82f6' }
            ]}
          />
          <InfographicHorizontalBarCard
            title="หนังสือที่มียอดการจองสูงสุด"
            items={topReserved}
            unitLabel="ครั้ง"
            maxItems={8}
            resolvedAccent={resolvedAccent}
          />
          {renderDataTable(
            [
              {
                key: 'hold_begin_dt',
                label: 'วันที่จอง',
                sortValue: r => String(r.hold_begin_dt || ''),
                render: r => (
                  <span className="whitespace-nowrap text-xs font-mono text-slate-700 dark:text-slate-200">
                    {String(r.hold_begin_dt || '').slice(0, 16).replace('T', ' ') || '-'}
                  </span>
                )
              },
              {
                key: 'book_title',
                label: 'ชื่อเรื่อง (คลิกเพื่อจัดการบรรณานุกรม)',
                sortValue: r => String(r.book_title || ''),
                render: r => renderCatalogBookTitleLink(r, r.book_title || '-')
              },
              {
                key: 'book_barcode',
                label: 'เลขทะเบียน',
                sortValue: r => String(r.book_barcode || ''),
                render: r => <span className="font-mono whitespace-nowrap">{r.book_barcode || '-'}</span>
              },
              {
                key: 'member_name',
                label: 'ผู้จอง',
                sortValue: r => String(r.member_name || ''),
                render: r => <span className="font-medium text-slate-800 dark:text-slate-100">{r.member_name || '-'}</span>
              },
              {
                key: 'member_barcode',
                label: 'รหัสสมาชิก',
                sortValue: r => String(r.member_barcode || ''),
                render: r => <span className="font-mono whitespace-nowrap">{r.member_barcode || '-'}</span>
              },
              {
                key: 'storage_location',
                label: 'สถานที่จัดเก็บ',
                sortValue: r => String(r.storage_location || ''),
                render: r => <span className="text-xs text-slate-700 dark:text-slate-200">{r.storage_location || '-'}</span>
              },
              {
                key: 'library_branch',
                label: 'สาขา',
                sortValue: r => String(r.library_branch || ''),
                render: r => <span className="text-xs text-slate-700 dark:text-slate-200">{r.library_branch || '-'}</span>
              },
              {
                key: 'hold_status_label',
                label: 'สถานะการจอง',
                sortValue: r => String(r.hold_status_label || ''),
                render: r => (
                  <div className="flex flex-col gap-0.5">
                    <span
                      className={`inline-flex items-center w-fit px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${
                        r.hold_status_code === 'active'
                          ? 'bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/50'
                          : r.hold_status_code === 'fulfilled'
                            ? 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/50'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {r.hold_status_label}
                    </span>
                    {r.book_status && r.book_status !== '-' && (
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        สถานภาพปัจจุบัน: {r.book_status}
                      </span>
                    )}
                  </div>
                )
              }
            ],
            rows,
            r => ({
              วันที่จอง: String(r.hold_begin_dt || '').slice(0, 16).replace('T', ' '),
              ชื่อเรื่อง: r.book_title,
              เลขทะเบียน: r.book_barcode,
              ผู้จอง: r.member_name,
              รหัสสมาชิก: r.member_barcode,
              สถานที่จัดเก็บ: r.storage_location,
              สาขา: r.library_branch,
              ประเภททรัพยากร: r.resource_type,
              สถานภาพหนังสือ: r.book_status,
              สถานะการจอง: r.hold_status_label
            }),
            { enableColumnSort: true }
          )}
        </div>
      );
    }

    // -----------------------------------------------------------------------
    // GROUP 6: รายงานผู้เข้าใช้บริการห้องสมุด
    // -----------------------------------------------------------------------
    if (reportId.startsWith('rpt_att_')) {
      const attFiltered = attendanceLogs.filter(l => inDateRange(l.checkedInAt));

      if (reportId === 'rpt_att_dept_dashboard') {
        const map = new Map<string, number>();
        for (const a of attFiltered) {
          const d = a.degree || 'ไม่ระบุระดับชั้น';
          map.set(d, (map.get(d) || 0) + 1);
        }
        const series = Array.from(map.entries())
          .map(([label, value]) => ({ label, value }))
          .sort((a, b) => b.value - a.value);
        return renderBarChartSection('สถิติผู้เข้าใช้บริการแยกตามระดับชั้น / แผนก', series, 'จำนวนครั้งที่เข้าใช้');
      }

      if (reportId === 'rpt_att_by_time') {
        const buckets = Array.from({ length: 12 }, (_, idx) => {
          const hr = idx + 7;
          return {
            label: `${String(hr).padStart(2, '0')}:00`,
            value: attFiltered.filter(a => new Date(a.checkedInAt).getHours() === hr).length
          };
        });
        return renderBarChartSection('สถิติผู้เข้าใช้บริการแยกตามช่วงเวลา', buckets, 'จำนวนผู้เข้าใช้ (ครั้ง)');
      }

      if (reportId === 'rpt_att_count') {
        const dayMap = new Map<string, { date: string; count: number; unique: Set<string> }>();
        for (const a of attFiltered) {
          const d = String(a.checkedInAt || '').slice(0, 10);
          const cur = dayMap.get(d) || { date: d, count: 0, unique: new Set<string>() };
          cur.count++;
          cur.unique.add(a.barcode || a.memberName);
          dayMap.set(d, cur);
        }
        const rows = Array.from(dayMap.values())
          .map(d => ({ date: d.date, count: d.count, people: d.unique.size }))
          .sort((a, b) => b.date.localeCompare(a.date));

        const dailySeries = [...rows].slice(0, 14).reverse().map(r => ({ label: r.date, value: r.count, secondary: r.people }));

        return (
          <div className="space-y-5">
            <ReportKpiStrip
              resolvedAccent={resolvedAccent}
              items={[
                { label: 'จำนวนวันที่มีผู้เข้าใช้', value: `${rows.length.toLocaleString()} วัน` },
                { label: 'จำนวนครั้งเข้าใช้สะสม', value: `${attFiltered.length.toLocaleString()} ครั้ง`, accent: '#10b981' }
              ]}
            />
            <InfographicVerticalBarCard
              title="กราฟจำนวนผู้เข้าใช้บริการห้องสมุดรายวัน"
              series={dailySeries}
              primaryLabel="จำนวนครั้งเข้าใช้"
              secondaryLabel="จำนวนคน (ไม่ซ้ำ)"
              resolvedAccent={resolvedAccent}
            />
            {renderDataTable(
              [
                { key: 'date', label: 'วันที่ให้บริการ', render: r => <span className="font-mono font-bold">{r.date}</span> },
                { key: 'people', label: 'จำนวนผู้เข้าใช้ (คน)', align: 'right', render: r => r.people.toLocaleString() },
                { key: 'count', label: 'จำนวนครั้งที่เข้าใช้ (ครั้ง)', align: 'right', render: r => r.count.toLocaleString() }
              ],
              rows,
              r => ({ วันที่: r.date, จำนวนคน: r.people, จำนวนครั้ง: r.count })
            )}
          </div>
        );
      }

      if (reportId === 'rpt_att_member_summary') {
        const mbrMap = new Map<string, { barcode: string; memberName: string; degree: string; count: number; lastAt: string }>();
        for (const a of attFiltered) {
          const key = a.barcode || a.memberName;
          const cur = mbrMap.get(key) || { barcode: a.barcode, memberName: a.memberName, degree: a.degree, count: 0, lastAt: a.checkedInAt };
          cur.count++;
          mbrMap.set(key, cur);
        }
        const rows = Array.from(mbrMap.values()).sort((a, b) => b.count - a.count);

        return (
          <div className="space-y-5">
            <ReportKpiStrip
              resolvedAccent={resolvedAccent}
              items={[
                { label: 'จำนวนสมาชิกที่เข้าใช้', value: `${rows.length.toLocaleString()} คน` },
                { label: 'รวมจำนวนครั้งเข้าใช้', value: `${attFiltered.length.toLocaleString()} ครั้ง`, accent: '#10b981' },
                { label: 'ผู้เข้าใช้บ่อยที่สุด', value: rows[0]?.memberName || '-', sub: rows[0] ? `${rows[0].count} ครั้ง` : undefined, accent: '#3b82f6' }
              ]}
            />
            <InfographicHorizontalBarCard
              title="อันดับสมาชิกที่เข้าใช้บริการห้องสมุดมากที่สุด (Top 10)"
              items={rows.map(r => ({ label: `${r.memberName} (${r.degree || '-'})`, value: r.count }))}
              unitLabel="ครั้ง"
              maxItems={10}
              resolvedAccent={resolvedAccent}
            />
            {renderDataTable(
              [
                { key: 'barcode', label: 'รหัสสมาชิก', render: r => <span className="font-mono font-bold">{r.barcode}</span> },
                { key: 'memberName', label: 'ชื่อ - สกุล', render: r => <span className="font-bold text-slate-900 dark:text-slate-100">{r.memberName}</span> },
                { key: 'degree', label: 'ระดับชั้น / หน่วยงาน' },
                { key: 'count', label: 'จำนวนครั้งเข้าใช้', align: 'right', render: r => r.count.toLocaleString() },
                { key: 'lastAt', label: 'เข้าใช้ล่าสุด', render: r => String(r.lastAt || '').slice(0, 16).replace('T', ' ') }
              ],
              rows,
              r => ({ รหัส: r.barcode, ชื่อสกุล: r.memberName, หน่วยงาน: r.degree, จำนวนครั้ง: r.count })
            )}
          </div>
        );
      }

      // rpt_att_member_list
      const purposeMap = new Map<string, number>();
      const deptAttMap = new Map<string, number>();
      for (const a of attFiltered) {
        const p = String(a.purpose || 'อ่านหนังสือ / ค้นคว้า');
        purposeMap.set(p, (purposeMap.get(p) || 0) + 1);
        const d = String(a.degree || 'ไม่ระบุระดับชั้น');
        deptAttMap.set(d, (deptAttMap.get(d) || 0) + 1);
      }

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'จำนวนครั้งเข้าใช้ห้องสมุด', value: `${attFiltered.length.toLocaleString()} ครั้ง` },
              { label: 'จำนวนคนไม่ซ้ำ', value: `${new Set(attFiltered.map(a => a.barcode || a.memberName)).size.toLocaleString()} คน`, accent: '#10b981' }
            ]}
          />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <InfographicDonutCard
              title="สัดส่วนบริการที่เข้าใช้"
              items={Array.from(purposeMap.entries()).map(([label, value]) => ({ label, value }))}
              centerValue={attFiltered.length.toLocaleString()}
            />
            <InfographicHorizontalBarCard
              title="จำแนกตามระดับชั้น / หน่วยงาน"
              items={Array.from(deptAttMap.entries()).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)}
              unitLabel="ครั้ง"
              maxItems={6}
              resolvedAccent={resolvedAccent}
            />
          </div>
          {renderDataTable(
            [
              { key: 'checkedInAt', label: 'วันเวลาเข้าใช้', render: r => String(r.checkedInAt || '').slice(0, 16).replace('T', ' ') },
              { key: 'barcode', label: 'รหัสสมาชิก', render: r => <span className="font-mono font-bold">{r.barcode}</span> },
              { key: 'memberName', label: 'ชื่อ - สกุล', render: r => <span className="font-bold text-slate-900 dark:text-slate-100">{r.memberName}</span> },
              { key: 'degree', label: 'ระดับชั้น / หน่วยงาน' },
              { key: 'purpose', label: 'บริการที่ใช้' }
            ],
            attFiltered,
            r => ({ วันเวลา: r.checkedInAt, รหัส: r.barcode, ชื่อสกุล: r.memberName, หน่วยงาน: r.degree })
          )}
        </div>
      );
    }

    // -----------------------------------------------------------------------
    // GROUP 7: กราฟสถิติการให้บริการ
    // -----------------------------------------------------------------------
    if (reportId.startsWith('rpt_cht_')) {
      if (reportId === 'rpt_cht_service_overview' || reportId === 'rpt_cht_service_table' || reportId === 'rpt_cht_borrows_monthly' || reportId === 'rpt_cht_returns_monthly') {
        const series = THAI_MONTHS.map((m, idx) => {
          const bCount = filteredHistory.filter(h => {
            const dt = new Date(h.status_begin_dt);
            return ['out', 'rnw'].includes(String(h.status_cd).toLowerCase()) && !Number.isNaN(dt.getTime()) && dt.getMonth() === idx;
          }).length;
          const rCount = filteredHistory.filter(h => {
            const dt = new Date(h.status_begin_dt);
            return ['in', 'crt'].includes(String(h.status_cd).toLowerCase()) && !Number.isNaN(dt.getTime()) && dt.getMonth() === idx;
          }).length;
          if (reportId === 'rpt_cht_returns_monthly') return { label: m, value: rCount };
          if (reportId === 'rpt_cht_borrows_monthly') return { label: m, value: bCount };
          return { label: m, value: bCount, secondary: rCount };
        });
        return renderBarChartSection(
          meta.title,
          series,
          reportId === 'rpt_cht_returns_monthly' ? 'จำนวนคืน (ครั้ง)' : 'จำนวนยืม (ครั้ง)',
          reportId === 'rpt_cht_service_overview' || reportId === 'rpt_cht_service_table' ? 'จำนวนคืน (ครั้ง)' : undefined
        );
      }

      if (reportId === 'rpt_cht_borrows_dept') {
        const map = new Map<string, number>();
        for (const h of checkoutHistory) {
          const d = String(h.member_degree || 'ไม่ระบุหน่วยงาน');
          map.set(d, (map.get(d) || 0) + 1);
        }
        const series = Array.from(map.entries()).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 12);
        return renderBarChartSection(meta.title, series, 'จำนวนยืม (ครั้ง)');
      }

      // By resource type / category (with clickable drilldown!)
      const map = new Map<string, { value: number; matched: any[] }>();
      for (const b of filteredBooks) {
        const key = reportId === 'rpt_cht_by_type'
          ? String(b.resource_type || 'หนังสือทั่วไป')
          : String(b.storage_location || b.category || 'หมวดทั่วไป');
        const cur = map.get(key) || { value: 0, matched: [] };
        cur.value++;
        cur.matched.push(b);
        map.set(key, cur);
      }
      const series = Array.from(map.entries())
        .map(([label, d]) => ({ label, value: d.value }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 12);

      return renderBarChartSection(meta.title, series, 'จำนวนทรัพยากร (เล่ม)', undefined, item => {
        const group = map.get(item.label);
        if (group) {
          setDrilldownGroup({
            title: `รายการทรัพยากร: ${item.label}`,
            subtitle: 'คลิกที่ชื่อหนังสือเพื่อไปยังหน้าจัดการบรรณานุกรมของรายการนั้น',
            books: group.matched
          });
        }
      });
    }

    // -----------------------------------------------------------------------
    // GROUP 9: รายงานจัดหา/จัดซื้อ/การเงิน
    // -----------------------------------------------------------------------
    if (reportId === 'rpt_fin_accounting_receipts') {
      const incomeRows = cashFlowState.entries.filter(e => e.type === 'income' && !e.isVoided && inDateRange(e.date));
      const totalIncome = incomeRows.reduce((s, r) => s + safeNumber(r.amount), 0);
      const catMap = new Map<string, number>();
      for (const r of incomeRows) {
        const cat = String(r.category || 'รายรับอื่นๆ');
        catMap.set(cat, (catMap.get(cat) || 0) + safeNumber(r.amount));
      }

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'รายรับฝ่ายบัญชีรวม', value: `${totalIncome.toLocaleString('th-TH', { minimumFractionDigits: 2 })} ฿`, accent: '#10b981' },
              { label: 'จำนวนใบเสร็จ / รายการ', value: `${incomeRows.length.toLocaleString()} รายการ`, accent: '#3b82f6' }
            ]}
          />
          <InfographicHorizontalBarCard
            title="กราฟรายรับฝ่ายบัญชีแยกตามหมวดหมู่"
            items={Array.from(catMap.entries()).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)}
            unitLabel="บาท"
            resolvedAccent={resolvedAccent}
          />
          {renderDataTable(
            [
              { key: 'date', label: 'วันที่รับเงิน', render: r => <span className="font-mono">{r.date}</span> },
              { key: 'referenceNo', label: 'เลขที่เอกสาร/ใบเสร็จ', render: r => <span className="font-mono font-bold">{r.referenceNo || '-'}</span> },
              { key: 'category', label: 'หมวดหมู่บัญชี' },
              { key: 'title', label: 'รายการรับเงิน', render: r => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.title}</span> },
              { key: 'paymentMethod', label: 'ช่องทาง', render: r => r.paymentMethod === 'cash' ? 'เงินสด' : r.paymentMethod === 'qr' ? 'QR PromptPay' : r.paymentMethod === 'transfer' ? 'โอนธนาคาร' : 'เช็ค' },
              { key: 'amount', label: 'จำนวนเงิน (บาท)', align: 'right', render: r => <span className="font-bold text-emerald-700 dark:text-emerald-300">{safeNumber(r.amount).toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span> }
            ],
            incomeRows,
            r => ({ วันที่: r.date, เลขที่ใบเสร็จ: r.referenceNo, หมวดบัญชี: r.category, รายการ: r.title, จำนวนเงิน: r.amount })
          )}
        </div>
      );
    }

    if (reportId === 'rpt_fin_treasury_deposit') {
      const incomeEntries = cashFlowState.entries.filter(e => e.type === 'income' && !e.isVoided && inDateRange(e.date));
      const cashTotal = incomeEntries.filter(e => e.paymentMethod === 'cash').reduce((s, e) => s + e.amount, 0);
      const transferTotal = incomeEntries.filter(e => e.paymentMethod === 'transfer').reduce((s, e) => s + e.amount, 0);
      const qrTotal = incomeEntries.filter(e => e.paymentMethod === 'qr').reduce((s, e) => s + e.amount, 0);
      const netTotal = cashTotal + transferTotal + qrTotal;

      const depositSummary = [
        { channel: 'เงินสด (Cash)', count: incomeEntries.filter(e => e.paymentMethod === 'cash').length, amount: cashTotal },
        { channel: 'เงินโอนผ่านธนาคาร (Transfer)', count: incomeEntries.filter(e => e.paymentMethod === 'transfer').length, amount: transferTotal },
        { channel: 'คิวอาร์โค้ด (QR PromptPay)', count: incomeEntries.filter(e => e.paymentMethod === 'qr').length, amount: qrTotal },
        { channel: 'รวมนำเงินส่งกองคลังสุทธิ', count: incomeEntries.length, amount: netTotal }
      ];

      return (
        <div className="space-y-5">
          <ReportKpiStrip
            resolvedAccent={resolvedAccent}
            items={[
              { label: 'ยอดนำส่งกองคลังสุทธิ', value: `${netTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })} ฿`, accent: '#10b981' },
              { label: 'เงินสด (Cash)', value: `${cashTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })} ฿`, accent: '#f59e0b' },
              { label: 'โอนธนาคาร', value: `${transferTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })} ฿`, accent: '#3b82f6' },
              { label: 'QR PromptPay', value: `${qrTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })} ฿`, accent: '#8b5cf6' }
            ]}
          />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <InfographicDonutCard
              title="สัดส่วนยอดเงินนำส่งแยกตามช่องทางชำระ"
              items={[
                { label: 'เงินสด (Cash)', value: cashTotal, color: '#f59e0b' },
                { label: 'โอนธนาคาร', value: transferTotal, color: '#3b82f6' },
                { label: 'QR PromptPay', value: qrTotal, color: '#8b5cf6' }
              ]}
              centerLabel="บาท"
              centerValue={netTotal.toLocaleString()}
            />
            <InfographicHorizontalBarCard
              title="เปรียบเทียบยอดเงินนำส่งแต่ละช่องทาง"
              items={[
                { label: 'เงินสด (Cash)', value: cashTotal, color: '#f59e0b' },
                { label: 'โอนธนาคาร (Transfer)', value: transferTotal, color: '#3b82f6' },
                { label: 'QR PromptPay', value: qrTotal, color: '#8b5cf6' }
              ]}
              unitLabel="บาท"
              resolvedAccent={resolvedAccent}
            />
          </div>
          {renderDataTable(
            [
              { key: 'channel', label: 'ช่องทางการรับชำระ / รายการนำส่ง', render: r => <span className="font-bold text-slate-900 dark:text-slate-100">{r.channel}</span> },
              { key: 'count', label: 'จำนวนรายการ', align: 'right', render: r => r.count.toLocaleString() },
              { key: 'amount', label: 'ยอดเงินนำส่งกองคลัง (บาท)', align: 'right', render: r => <span className="font-extrabold text-emerald-700 dark:text-emerald-300">{r.amount.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span> }
            ],
            depositSummary,
            r => ({ ช่องทาง: r.channel, จำนวนรายการ: r.count, ยอดนำส่ง: r.amount.toFixed(2) })
          )}
        </div>
      );
    }

    return null;
  };

  const isBarcodePrintMode = reportId.startsWith('rpt_bcd_');
  const hasActiveFilters = Boolean(
    searchQuery || startDate || endDate || filterResourceType || filterStorageLocation || filterStatus || filterBranch
  );

  const handleSaveMemberEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMemberModal?.mbrid) return;
    setIsSavingMemberEdit(true);
    try {
      const res = await fetch(`/api/members/${encodeURIComponent(editingMemberModal.mbrid)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(memberEditForm)
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setMemberSaveFeedback({ ok: false, msg: json?.error || 'ไม่สามารถบันทึกข้อมูลสมาชิกได้' });
        return;
      }
      const updated = json.member || { ...editingMemberModal, ...memberEditForm };
      setCircData(prev => ({
        ...prev,
        members: prev.members.map(m => (Number(m.mbrid) === Number(editingMemberModal.mbrid) ? { ...m, ...updated } : m))
      }));
      setEditingMemberModal(null);
      setMemberSaveFeedback({
        ok: true,
        msg: `บันทึกข้อมูลสมาชิก "${memberEditForm.first_name} ${memberEditForm.last_name}" เรียบร้อยแล้ว`
      });
    } catch (err: any) {
      setMemberSaveFeedback({ ok: false, msg: err?.message || 'เกิดข้อผิดพลาดระหว่างบันทึกข้อมูลสมาชิก' });
    } finally {
      setIsSavingMemberEdit(false);
    }
  };

  return (
    <div className="space-y-6 print:space-y-2">
      {/* A4 Print Styling for Non-Barcode Reports (Table-only + crisp light ink + Library PDF Font/Size) */}
      {!isBarcodePrintMode && (() => {
        const printDocCfg = getLibraryDocumentSettings(librarySettings);
        const printFontStack = resolvePdfFontStack(printDocCfg.pdfFontFamily);
        const printMetrics = computeDocumentFontMetrics(printDocCfg.pdfFontSize);
        const printContactLine = buildLibraryContactLine(printDocCfg, { includeEnglishName: true });
        return (
          <>
            <style>{`
              @media print {
                @page {
                  size: A4 portrait;
                  margin: 11mm 10mm 12mm 10mm;
                }
                html, body {
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                  background: #ffffff !important;
                  color: #0f172a !important;
                  font-family: ${printFontStack} !important;
                  font-size: ${printMetrics.reportBodyPx}px !important;
                }
                .report-printable-table {
                  width: 100% !important;
                  border-collapse: collapse !important;
                  color: #0f172a !important;
                  background: #ffffff !important;
                  font-family: ${printFontStack} !important;
                  font-size: ${printMetrics.reportTablePortraitPx}px !important;
                }
                .report-printable-table th {
                  background: #eef2f6 !important;
                  color: #0f172a !important;
                  border: 1px solid #64748b !important;
                  padding: 6px 7px !important;
                }
                .report-printable-table td {
                  color: #0f172a !important;
                  border: 1px solid #cbd5e1 !important;
                  padding: 5px 7px !important;
                  background: transparent !important;
                }
                .report-printable-table td *,
                .report-printable-table th * {
                  color: #0f172a !important;
                }
              }
            `}</style>

            {/* Formal Standard A4 Print Header (for direct browser Ctrl+P printing — always light ink on white) */}
            <div className="hidden print:block mb-3 text-slate-900" style={{ fontFamily: printFontStack }}>
              <div className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-2.5">
                <div className="flex items-start gap-3">
                  <img
                    src={printDocCfg.headerLogoUrl}
                    alt="School Logo"
                    className="w-13 h-13 object-contain shrink-0 mt-0.5"
                  />
                  <div>
                    <div
                      className="font-extrabold text-slate-900 leading-tight"
                      style={{ fontSize: `${printMetrics.institutionPx}px` }}
                    >
                      {printDocCfg.institutionName}
                    </div>
                    <div
                      className="font-bold text-blue-700 mt-0.5"
                      style={{ fontSize: `${printMetrics.libraryPx}px` }}
                    >
                      {printDocCfg.libraryDisplayLine}
                    </div>
                    {printDocCfg.address && (
                      <div className="text-slate-600 mt-0.5" style={{ fontSize: `${printMetrics.subPx}px` }}>
                        {printDocCfg.address}
                      </div>
                    )}
                    {printContactLine && (
                      <div className="text-slate-600" style={{ fontSize: `${printMetrics.subPx}px` }}>
                        {printContactLine}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      สาขา: {filterBranch || defaultBranchLabel} · หมวดรายงาน: {meta.group}
                    </div>
                  </div>
                </div>
                <div className="text-right text-[11px] text-slate-700 space-y-0.5 shrink-0">
                  <div>
                    <strong className="text-slate-900">วันที่พิมพ์:</strong>{' '}
                    {new Date().toLocaleString('th-TH', { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' })} น.
                  </div>
                  {buildActiveFilterSummary().map((line, i) => (
                    <div key={i}>{line}</div>
                  ))}
                </div>
              </div>
              <div className="text-center py-2 bg-slate-50 border-b border-slate-300">
                <div
                  className="font-extrabold text-slate-900"
                  style={{ fontSize: `${printMetrics.docTitlePx}px` }}
                >
                  {drilldownGroup ? drilldownGroup.title : meta.title}
                </div>
              </div>
            </div>
          </>
        );
      })()}

      {/* Report Page Header */}
      <div
        className={`bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-4 ${
          isBarcodePrintMode ? 'print:hidden' : 'print:hidden'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              รายงานห้องสมุด · {meta.group}
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">{meta.title}</h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">{meta.subtitle}</p>
          </div>
          <div className="flex items-center flex-wrap gap-2 shrink-0 print:hidden">
            {!isBarcodePrintMode && reportId !== 'rpt_res_computer_usage' && (
              <>
                <button
                  type="button"
                  disabled={isGeneratingPdf}
                  onClick={() => void handleDownloadPdfReport()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-bold text-white transition cursor-pointer disabled:opacity-50"
                  title="ดาวน์โหลดไฟล์ PDF เฉพาะข้อมูลในตารางพร้อมหัวกระดาษมาตรฐาน"
                >
                  {isGeneratingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileDown className="w-3.5 h-3.5" />
                  )}
                  <span>{isGeneratingPdf ? 'กำลังสร้าง PDF...' : 'ดาวน์โหลด PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handlePrintA4Report()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-xs font-bold text-white transition cursor-pointer"
                  title="พิมพ์เฉพาะข้อมูลในตารางขนาด A4 พร้อมหัวกระดาษมาตรฐาน"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>พิมพ์รายงาน (A4)</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={loadAllReportData}
              disabled={isLoading}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>อัปเดตข้อมูลล่าสุด</span>
            </button>
          </div>
        </div>

        {/* Universal Filter Strip (Contextual per Report) */}
        {!isBarcodePrintMode && reportId !== 'rpt_res_computer_usage' && (() => {
          const isTopReaders = reportId === 'rpt_bor_top_readers';
          const isLongTerm = reportId === 'rpt_bor_long_term';
          const isOverdueOnly = reportId === 'rpt_ret_overdue';
          const isHoldCurrent = reportId === 'rpt_hld_current';
          const isMemberFineReport = reportId === 'rpt_mbr_fine_check' || reportId === 'rpt_fin_member_fines';
          const showGlobal4Filters = !isTopReaders && !isLongTerm && !isOverdueOnly && !isMemberFineReport && !isHoldCurrent;
          const anyActive = Boolean(
            searchQuery ||
              (!isHoldCurrent &&
                (startDate ||
                  endDate ||
                  filterResourceType ||
                  filterStorageLocation ||
                  filterStatus ||
                  filterBranch ||
                  periodFilter ||
                  readerGroupFilter ||
                  longTermStatusFilter ||
                  (isLongTerm && longTermMinDays !== 14) ||
                  fineMinAmount ||
                  fineStatusFilter ||
                  fineDegreeFilter ||
                  fineMemberClassFilter))
          );

          return (
            <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800 print:hidden">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-center">
                <div
                  className={
                    isHoldCurrent
                      ? anyActive
                        ? 'sm:col-span-2 lg:col-span-11 relative'
                        : 'sm:col-span-2 lg:col-span-12 relative'
                      : isOverdueOnly
                        ? 'lg:col-span-7 relative'
                        : 'lg:col-span-6 relative'
                  }
                >
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="กรองข้อมูลในรายงาน (ชื่อเรื่อง, สมาชิก, รหัส, เลขทะเบียน)..."
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white dark:focus:bg-slate-900"
                  />
                </div>
                {isHoldCurrent ? (
                  anyActive ? (
                    <div className="lg:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setTableSort(null);
                        }}
                        className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>ล้าง</span>
                      </button>
                    </div>
                  ) : null
                ) : (
                  <>
                    <div className={isOverdueOnly ? 'lg:col-span-4 flex items-center gap-2' : 'lg:col-span-3 flex items-center gap-2'}>
                      <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                        {isOverdueOnly ? 'วันที่เริ่มต้น:' : 'ตั้งแต่:'}
                      </span>
                      <input
                        type="date"
                        value={startDate}
                        onChange={e => setStartDate(e.target.value)}
                        className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs"
                      />
                    </div>
                    {!isOverdueOnly ? (
                      <div className="lg:col-span-3 flex items-center gap-2">
                        <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">ถึง:</span>
                        <input
                          type="date"
                          value={endDate}
                          onChange={e => setEndDate(e.target.value)}
                          className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs"
                        />
                      </div>
                    ) : (
                      <div className="lg:col-span-1 flex justify-end">
                        {anyActive && (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchQuery('');
                              setStartDate('');
                              setTableSort(null);
                            }}
                            className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>ล้าง</span>
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Custom Filters for รายงานยอดนักอ่าน (rpt_bor_top_readers) */}
              {isTopReaders && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
                  <div className="lg:col-span-4">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      <Filter className="w-3 h-3 text-slate-400" />
                      <span>ช่วงเวลา</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                      {[
                        { id: '', label: 'ทั้งหมด' },
                        { id: 'day', label: 'รายวัน' },
                        { id: 'week', label: 'สัปดาห์' },
                        { id: 'month', label: 'เดือน' }
                      ].map(opt => (
                        <button
                          key={opt.id || 'all'}
                          type="button"
                          onClick={() => setPeriodFilter(opt.id as '' | 'day' | 'week' | 'month')}
                          className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                            periodFilter === opt.id
                              ? 'bg-slate-900 dark:bg-slate-700 text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="lg:col-span-6">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      จัดกลุ่มระดับชั้น / ตำแหน่ง (รวมห้องเรียนเดียวกัน เช่น ป.3/1-3/3 = ประถมศึกษาปีที่ 3)
                    </div>
                    <select
                      value={readerGroupFilter}
                      onChange={e => setReaderGroupFilter(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="">-- แสดงทุกกลุ่มระดับชั้น / ตำแหน่ง --</option>
                      {readerGroupOptions.map(grp => (
                        <option key={grp} value={grp}>
                          {grp}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="lg:col-span-2 flex justify-end">
                    {anyActive && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setStartDate('');
                          setEndDate('');
                          setPeriodFilter('');
                          setReaderGroupFilter('');
                        }}
                        className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>ล้างตัวกรอง</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Custom Filters for รายงานการยืมระยะยาว (rpt_bor_long_term) */}
              {isLongTerm && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
                  <div className="lg:col-span-4">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      <Filter className="w-3 h-3 text-slate-400" />
                      <span>ช่วงเวลา</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                      {[
                        { id: '', label: 'ทั้งหมด' },
                        { id: 'day', label: 'รายวัน' },
                        { id: 'week', label: 'สัปดาห์' },
                        { id: 'month', label: 'เดือน' }
                      ].map(opt => (
                        <button
                          key={opt.id || 'all'}
                          type="button"
                          onClick={() => setPeriodFilter(opt.id as '' | 'day' | 'week' | 'month')}
                          className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                            periodFilter === opt.id
                              ? 'bg-slate-900 dark:bg-slate-700 text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="lg:col-span-3">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">วันยืมมากกว่า</div>
                    <select
                      value={longTermMinDays}
                      onChange={e => setLongTermMinDays(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      {LONG_TERM_DURATION_OPTIONS.map(opt => (
                        <option key={opt.days} value={opt.days}>
                          มากกว่า {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="lg:col-span-3">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">สถานะปัจจุบัน</div>
                    <select
                      value={longTermStatusFilter}
                      onChange={e => setLongTermStatusFilter(e.target.value as '' | 'active' | 'returned')}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="">ทั้งหมด</option>
                      <option value="active">อยู่ระหว่างการยืม</option>
                      <option value="returned">คืนแล้ว</option>
                    </select>
                  </div>
                  <div className="lg:col-span-2 flex justify-end">
                    {anyActive && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setStartDate('');
                          setEndDate('');
                          setPeriodFilter('');
                          setLongTermMinDays(14);
                          setLongTermStatusFilter('');
                        }}
                        className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>ล้างตัวกรอง</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Custom Filters for ตรวจสอบยอดค่าปรับสมาชิก & รายงานตรวจสอบยอดค่าปรับสมาชิก */}
              {isMemberFineReport && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
                  <div className="lg:col-span-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      <Filter className="w-3 h-3 text-slate-400" />
                      <span>ยอดค่าปรับขั้นต่ำ (บาท)</span>
                    </div>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={fineMinAmount}
                      onChange={e => setFineMinAmount(e.target.value)}
                      placeholder="กรองจากยอดคงเหลือ เช่น 100..."
                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div className="lg:col-span-3">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">สถานะค่าปรับ</div>
                    <select
                      value={fineStatusFilter}
                      onChange={e => setFineStatusFilter(e.target.value as '' | 'no_fine' | 'has_history')}
                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="">-- ทั้งหมด --</option>
                      <option value="no_fine">ไม่มีค่าปรับ</option>
                      <option value="has_history">มีประวัติรายการค่าปรับ</option>
                    </select>
                  </div>
                  <div className="lg:col-span-3">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">ระดับชั้น / หน่วยงาน</div>
                    <select
                      value={fineDegreeFilter}
                      onChange={e => setFineDegreeFilter(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="">-- ทั้งหมด --</option>
                      {fineDegreeOptions.map(deg => (
                        <option key={deg} value={deg}>
                          {deg}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="lg:col-span-3 flex items-end gap-1.5">
                    <div className="flex-1 min-w-0">
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">ประเภทสมาชิก</div>
                      <select
                        value={fineMemberClassFilter}
                        onChange={e => setFineMemberClassFilter(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      >
                        <option value="">-- ทั้งหมด --</option>
                        {fineMemberClassOptions.map(cls => (
                          <option key={cls} value={cls}>
                            {cls}
                          </option>
                        ))}
                      </select>
                    </div>
                    {anyActive && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setStartDate('');
                          setEndDate('');
                          setFineMinAmount('');
                          setFineStatusFilter('');
                          setFineDegreeFilter('');
                          setFineMemberClassFilter('');
                          setTableSort(null);
                        }}
                        className="shrink-0 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                        title="ล้างตัวกรองทั้งหมด"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>ล้าง</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* 4 Global Category/Branch Filters (Default reports) */}
              {showGlobal4Filters && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-center">
                  <div className="lg:col-span-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      <Filter className="w-3 h-3 text-slate-400" />
                      <span>ประเภททรัพยากร</span>
                    </div>
                    <select
                      value={filterResourceType}
                      onChange={e => setFilterResourceType(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="">-- ทั้งหมด --</option>
                      {resourceTypeOptions.map(rt => (
                        <option key={rt} value={rt}>
                          {rt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="lg:col-span-3">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">สถานที่จัดเก็บ</div>
                    <select
                      value={filterStorageLocation}
                      onChange={e => setFilterStorageLocation(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="">-- ทั้งหมด --</option>
                      {storageLocationOptions.map(loc => (
                        <option key={loc} value={loc}>
                          {loc}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="lg:col-span-2">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">สถานภาพ</div>
                    <select
                      value={filterStatus}
                      onChange={e => setFilterStatus(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="">-- ทั้งหมด --</option>
                      {statusOptions.map(st => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="lg:col-span-3">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">สาขาห้องสมุด</div>
                    <select
                      value={filterBranch}
                      onChange={e => setFilterBranch(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="">-- ทั้งหมด --</option>
                      {branchOptions.map(br => (
                        <option key={br} value={br}>
                          {br}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="lg:col-span-1 flex items-end justify-end pt-4">
                    {anyActive && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setStartDate('');
                          setEndDate('');
                          setFilterResourceType('');
                          setFilterStorageLocation('');
                          setFilterStatus('');
                          setFilterBranch('');
                        }}
                        className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                        title="ล้างตัวกรองทั้งหมด"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>ล้าง</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {renderReportContent()}

      {/* MODAL: Popular Book Borrower History (rpt_bor_popular_books) */}
      {popularBookHistoryModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 dark:bg-slate-700 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">ประวัติผู้ที่เคยยืมหนังสือ: {popularBookHistoryModal.title}</h3>
                <p className="text-[11px] text-slate-300">
                  รหัสบาร์โค้ด: {popularBookHistoryModal.barcode} · ยืมทั้งหมด {popularBookHistoryModal.records.length.toLocaleString()} ครั้ง
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPopularBookHistoryModal(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80">
                  <tr>
                    <th className="py-2.5 px-3 font-bold text-center w-12">#</th>
                    <th className="py-2.5 px-3 font-bold">ชื่อสมาชิก</th>
                    <th className="py-2.5 px-3 font-bold">วันที่ยืม</th>
                    <th className="py-2.5 px-3 font-bold">กำหนดคืน</th>
                    <th className="py-2.5 px-3 font-bold">วันที่คืน</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {popularBookHistoryModal.records.map((rec, i) => (
                    <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                      <td className="py-2 px-3 text-center text-slate-500 dark:text-slate-400">{i + 1}</td>
                      <td className="py-2 px-3">
                        {renderMemberProfileLink(rec, rec.member_name)}
                        {rec.member_barcode && rec.member_barcode !== '-' && (
                          <span className="block text-[10px] font-mono text-slate-400">{rec.member_barcode}</span>
                        )}
                      </td>
                      <td className="py-2 px-3 tabular-nums">{formatThaiShortDateTime(rec.checkout_dt)}</td>
                      <td className="py-2 px-3 tabular-nums">{formatThaiShortDateTime(rec.due_back_dt, false)}</td>
                      <td className="py-2 px-3 tabular-nums">
                        {rec.return_dt ? (
                          <span className="text-emerald-700 dark:text-emerald-300 font-semibold">{formatThaiShortDateTime(rec.return_dt)}</span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-300 font-semibold">กำลังยืมอยู่</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700/80 flex justify-end">
              <button
                type="button"
                onClick={() => setPopularBookHistoryModal(null)}
                className="px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-bold cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Renewed Book History (rpt_bor_renewed) */}
      {renewedBookHistoryModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 dark:bg-slate-700 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">ประวัติผู้ที่เคยยืมต่อ: {renewedBookHistoryModal.title}</h3>
                <p className="text-[11px] text-slate-300">
                  รหัสบาร์โค้ด: {renewedBookHistoryModal.barcode} · ยืมต่อทั้งหมด {renewedBookHistoryModal.records.length.toLocaleString()} ครั้ง
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRenewedBookHistoryModal(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80">
                  <tr>
                    <th className="py-2.5 px-3 font-bold text-center w-16">คิวที่</th>
                    <th className="py-2.5 px-3 font-bold">ชื่อสมาชิก</th>
                    <th className="py-2.5 px-3 font-bold text-center">ครั้งที่ยืมต่อ</th>
                    <th className="py-2.5 px-3 font-bold">วันที่ยืมต่อ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {renewedBookHistoryModal.records.map((rec, i) => (
                    <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                      <td className="py-2 px-3 text-center font-bold text-slate-700 dark:text-slate-200">{rec.queueNo}</td>
                      <td className="py-2 px-3">
                        {renderMemberProfileLink(rec, rec.member_name)}
                        {rec.member_barcode && rec.member_barcode !== '-' && (
                          <span className="block text-[10px] font-mono text-slate-400">{rec.member_barcode}</span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-center font-bold text-blue-700 dark:text-blue-300">ครั้งที่ {rec.renewal_count}</td>
                      <td className="py-2 px-3 tabular-nums">{formatThaiShortDateTime(rec.renew_dt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700/80 flex justify-end">
              <button
                type="button"
                onClick={() => setRenewedBookHistoryModal(null)}
                className="px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-bold cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Notification Recipients Detail (rpt_res_line_email_logs) */}
      {notifRecipientsModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 dark:bg-slate-700 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">รายชื่อผู้รับการแจ้งเตือน: {notifRecipientsModal.templateTitle}</h3>
                <p className="text-[11px] text-slate-300">
                  ช่องทาง: {notifRecipientsModal.channels.map(c => c.toUpperCase()).join(', ') || '-'} · รวม {notifRecipientsModal.recipients.length.toLocaleString()} รายการ
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotifRecipientsModal(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1">
              {notifRecipientsModal.recipients.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  ยังไม่มีประวัติการส่งแจ้งเตือนหรือรายชื่อผู้รับที่ตรงกับเงื่อนไขของต้นแบบนี้
                </div>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80">
                    <tr>
                      <th className="py-2.5 px-3 font-bold">#</th>
                      <th className="py-2.5 px-3 font-bold">ชื่อผู้รับ</th>
                      <th className="py-2.5 px-3 font-bold">รหัสสมาชิก</th>
                      <th className="py-2.5 px-3 font-bold">ช่องทาง / ข้อมูลติดต่อ</th>
                      <th className="py-2.5 px-3 font-bold">หนังสือ / รายการ</th>
                      <th className="py-2.5 px-3 font-bold">สถานะ</th>
                      <th className="py-2.5 px-3 font-bold">วันเวลา</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {notifRecipientsModal.recipients.map((rec, i) => (
                      <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                        <td className="py-2 px-3 text-slate-500 dark:text-slate-400">{i + 1}</td>
                        <td className="py-2 px-3 font-bold text-slate-900 dark:text-slate-100">{rec.recipientName}</td>
                        <td className="py-2 px-3 font-mono">{rec.recipientBarcode}</td>
                        <td className="py-2 px-3">
                          <span className="font-semibold text-blue-700 dark:text-blue-300">{rec.channel}</span>
                          {rec.recipientContact && rec.recipientContact !== '-' && (
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400">{rec.recipientContact}</span>
                          )}
                        </td>
                        <td className="py-2 px-3">{rec.bookTitle}</td>
                        <td className="py-2 px-3 font-medium text-emerald-700 dark:text-emerald-300">{rec.status}</td>
                        <td className="py-2 px-3 tabular-nums text-slate-600 dark:text-slate-300">{formatThaiDateTime(rec.sentAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700/80 flex justify-end">
              <button
                type="button"
                onClick={() => setNotifRecipientsModal(null)}
                className="px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-bold cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Inline Edit Member (rpt_mbr_no_photo) */}
      {editingMemberModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-xl w-full max-h-[90vh] flex flex-col border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 dark:bg-slate-700 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">แก้ไขข้อมูลสมาชิก: {editingMemberModal.barcode_nmbr}</h3>
                <p className="text-[11px] text-slate-300">อัปเดตข้อมูลสมาชิกและรูปภาพโปรไฟล์ลงฐานข้อมูลโดยตรง</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingMemberModal(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveMemberEdit} className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="flex items-center gap-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80">
                <div className="w-16 h-20 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 flex items-center justify-center overflow-hidden shrink-0">
                  {memberEditForm.image_url ? (
                    <img src={memberEditForm.image_url} alt="Member" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-[10px] text-slate-400 text-center px-1">ไม่มีรูปภาพ</span>
                  )}
                </div>
                <div className="flex-1 space-y-2">
                  <label className="font-bold text-slate-700 dark:text-slate-200 block">URL รูปภาพโปรไฟล์สมาชิก</label>
                  <input
                    type="text"
                    value={memberEditForm.image_url}
                    onChange={e => setMemberEditForm(prev => ({ ...prev, image_url: e.target.value }))}
                    placeholder="วาง URL รูปภาพ หรืออัปโหลดไฟล์ด้านล่าง..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-xs"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-800 dark:text-slate-100 text-[11px] font-bold cursor-pointer">
                    <Upload className="w-3 h-3" />
                    <span>เลือกไฟล์รูปภาพจากเครื่อง</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={e => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === 'string') {
                            setMemberEditForm(prev => ({ ...prev, image_url: reader.result as string }));
                          }
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">คำนำหน้า</label>
                  <input
                    type="text"
                    value={memberEditForm.pre_name}
                    onChange={e => setMemberEditForm(prev => ({ ...prev, pre_name: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 focus:bg-white dark:focus:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ชื่อ *</label>
                  <input
                    type="text"
                    required
                    value={memberEditForm.first_name}
                    onChange={e => setMemberEditForm(prev => ({ ...prev, first_name: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 focus:bg-white dark:focus:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">นามสกุล</label>
                  <input
                    type="text"
                    value={memberEditForm.last_name}
                    onChange={e => setMemberEditForm(prev => ({ ...prev, last_name: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 focus:bg-white dark:focus:bg-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ประเภทสมาชิก</label>
                  <input
                    type="text"
                    value={memberEditForm.class}
                    onChange={e => setMemberEditForm(prev => ({ ...prev, class: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 focus:bg-white dark:focus:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ระดับชั้น / หน่วยงาน</label>
                  <input
                    type="text"
                    value={memberEditForm.degree}
                    onChange={e => setMemberEditForm(prev => ({ ...prev, degree: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 focus:bg-white dark:focus:bg-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">เบอร์โทรศัพท์</label>
                  <input
                    type="text"
                    value={memberEditForm.home_phone}
                    onChange={e => setMemberEditForm(prev => ({ ...prev, home_phone: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 focus:bg-white dark:focus:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">อีเมล</label>
                  <input
                    type="email"
                    value={memberEditForm.email}
                    onChange={e => setMemberEditForm(prev => ({ ...prev, email: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 focus:bg-white dark:focus:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">สถานะสมาชิก</label>
                  <select
                    value={memberEditForm.is_active}
                    onChange={e => setMemberEditForm(prev => ({ ...prev, is_active: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 focus:bg-white dark:focus:bg-slate-900"
                  >
                    <option value="Y">ใช้งานปกติ</option>
                    <option value="N">ยกเลิก / ระงับ</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700/80">
                <button
                  type="button"
                  onClick={() => setEditingMemberModal(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={isSavingMemberEdit}
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {isSavingMemberEdit ? 'กำลังบันทึก...' : 'บันทึกข้อมูลสมาชิก'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

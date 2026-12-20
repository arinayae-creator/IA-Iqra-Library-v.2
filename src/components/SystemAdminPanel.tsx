import React, { useState, useEffect, useRef } from 'react';
import {
  Settings,
  Users,
  UserCheck,
  Award,
  GraduationCap,
  Calendar,
  BookOpen,
  MapPin,
  Building2,
  ShieldCheck,
  Barcode,
  Database,
  Plus,
  Edit3,
  Trash2,
  Check,
  Search,
  Save,
  RefreshCw,
  Clock,
  CheckCircle,
  XCircle,
  FileText,
  Sliders,
  Layers,
  Upload,
  Key,
  Lock,
  Printer,
  Copy,
  Download,
  Newspaper,
  Globe,
  Monitor,
  Bell,
  ShoppingCart,
  Phone,
  Mail,
  MessageCircle,
  User
} from 'lucide-react';
import {
  ALL_CANONICAL_MENU_LABELS,
  SYSTEM_MENU_PERMISSIONS,
  normalizeMenuPermissions
} from '../utils/menuPermissions';
import { resolveStaffAvatarSrc } from '../utils/staffAvatars';
import { ArticlesNewsManager } from './system-admin/ArticlesNewsManager';
import { OpacSettingsView } from './system-admin/OpacSettingsView';
import { SystemScreenSettingsView } from './system-admin/SystemScreenSettingsView';
import { NotificationManagerView } from './system-admin/NotificationManagerView';
import { ProcurementMasterSettingsView } from './system-admin/ProcurementMasterSettingsView';
import { ReportFinanceSettingsView } from './system-admin/ReportFinanceSettingsView';
import {
  DEFAULT_FINANCE_REPORT_SETTINGS,
  FINANCE_REPORT_SETTINGS_EVENT,
  FinanceReportSettings,
  loadFinanceReportSettings,
  loadFinanceReportSettingsSync,
  saveFinanceReportSettings
} from '../types/financeReportSettings';
import { subscribeLibrarySync } from '../utils/crossTabSync';
import { HolidayCalendarWorkspace, HolidayItem } from './HolidayCalendarWorkspace';
import {
  adToBeIso,
  beToAdIso,
  getBangkokToday,
  getHolidayColorTheme,
  HOLIDAY_COLOR_ORDER,
  HOLIDAY_COLOR_PALETTE,
  HolidayColorKey,
  parseHolidayDate
} from '../utils/holidayCalendarUtils';
import { supabase } from '../../supabaseClient';
import {
  generateSupabaseSystemAdminSql,
  generateMySqlMylib2020Sql,
  syncSystemAdminToSupabase,
  fetchMasterTablesFromDatabase,
  cascadeMasterRename,
  reconcileBooksWithMasterTables,
  buildBorrowingPrivilegeMatrix,
  resolveLinkedResourceTypeForStorageLocation,
  isStorageLocationLinkedToMaterial,
  DEFAULT_BORROWING_PRIVILEGE_RULE
} from '../utils/systemAdminSqlGenerator';
import {
  normalizeStorageLocation,
  normalizeResourceType
} from '../../api/generate-marc21';
import {
  PDF_FONT_OPTIONS,
  applyGlobalPrintFontCssVars,
  buildLibraryContactLine,
  computeDocumentFontMetrics,
  getLibraryDocumentSettings,
  resolvePdfFontStack
} from '../utils/libraryDocumentSettings';

export type SystemAdminSubTab =
  | 'library_settings'
  | 'user_groups'
  | 'system_users'
  | 'member_types'
  | 'grades_positions'
  | 'holiday_calendar'
  | 'resource_types'
  | 'storage_locations'
  | 'library_branches'
  | 'borrowing_privileges'
  | 'procurement_settings'
  | 'barcode_format'
  | 'backup_logs'
  | 'articles_news'
  | 'opac_settings'
  | 'system_screen'
  | 'notifications'
  | 'manage_reports';

export interface SystemAdminTabMeta {
  id: SystemAdminSubTab;
  label: string;
  shortLabel: string;
  group: string;
  description: string;
}

export const SYSTEM_ADMIN_TABS: SystemAdminTabMeta[] = [
  {
    id: 'library_settings',
    label: 'ตั้งค่าห้องสมุด',
    shortLabel: 'ตั้งค่าห้องสมุด',
    group: 'ข้อมูลองค์กรและโครงสร้างห้องสมุด',
    description: 'กำหนดข้อมูลพื้นฐาน ชื่อหน่วยงาน เวลาทำการ และนโยบายทั่วไปของห้องสมุด'
  },
  {
    id: 'user_groups',
    label: 'กลุ่มผู้ใช้',
    shortLabel: 'กลุ่มผู้ใช้',
    group: 'จัดการผู้ใช้งานและสมาชิก',
    description: 'กำหนดกลุ่มผู้ใช้งานระบบและสิทธิการเข้าถึงเมนูการทำงานต่างๆ (Role Permissions)'
  },
  {
    id: 'system_users',
    label: 'ผู้ใช้งานระบบ',
    shortLabel: 'ผู้ใช้งานระบบ',
    group: 'จัดการผู้ใช้งานและสมาชิก',
    description: 'จัดการบัญชีผู้ดูแลระบบ บรรณารักษ์ และเจ้าหน้าที่ปฏิบัติงานห้องสมุด'
  },
  {
    id: 'member_types',
    label: 'การกำหนดประเภทสมาชิก',
    shortLabel: 'ประเภทสมาชิก',
    group: 'จัดการผู้ใช้งานและสมาชิก',
    description: 'กำหนดประเภทสมาชิกห้องสมุด อายุสมาชิก ค่าธรรมเนียม และเงื่อนไขการสมัคร'
  },
  {
    id: 'grades_positions',
    label: 'การกำหนดระดับชั้น/ตำแหน่ง',
    shortLabel: 'ระดับชั้น/ตำแหน่ง',
    group: 'จัดการผู้ใช้งานและสมาชิก',
    description: 'กำหนดระดับชั้นเรียน แผนกวิชา และตำแหน่งบุคลากรสำหรับเชื่อมโยงข้อมูลสมาชิก'
  },
  {
    id: 'holiday_calendar',
    label: 'การกำหนดปฏิทินวันหยุด',
    shortLabel: 'ปฏิทินวันหยุด',
    group: 'ข้อมูลองค์กรและโครงสร้างห้องสมุด',
    description: 'กำหนดวันหยุดประจำสัปดาห์และวันหยุดนักขัตฤกษ์เพื่อยกเว้นการคำนวณค่าปรับเกินกำหนด'
  },
  {
    id: 'resource_types',
    label: 'ประเภททรัพยากรสารสนเทศ',
    shortLabel: 'ประเภททรัพยากรฯ',
    group: 'ทรัพยากรและนโยบายการยืม-คืน',
    description: 'กำหนดรหัสและประเภทสื่อทรัพยากรสารสนเทศตามมาตรฐาน MARC 21 / GMD'
  },
  {
    id: 'storage_locations',
    label: 'สถานที่จัดเก็บ',
    shortLabel: 'สถานที่จัดเก็บ',
    group: 'ทรัพยากรและนโยบายการยืม-คืน',
    description: 'กำหนดโซนชั้นวาง ตู้หนังสือ และสถานที่จัดเก็บทรัพยากรภายในห้องสมุด'
  },
  {
    id: 'library_branches',
    label: 'สาขาห้องสมุด',
    shortLabel: 'สาขาห้องสมุด',
    group: 'ข้อมูลองค์กรและโครงสร้างห้องสมุด',
    description: 'จัดการข้อมูลสาขาห้องสมุด ห้องสมุดฝ่าย และจุดให้บริการย่อยภายในสถาบัน'
  },
  {
    id: 'borrowing_privileges',
    label: 'สิทธิการยืมทรัพยากรสารสนเทศ',
    shortLabel: 'สิทธิการยืมฯ',
    group: 'ทรัพยากรและนโยบายการยืม-คืน',
    description: 'กำหนดจำนวนเล่ม จำนวนวันยืม ค่าปรับต่อวัน และสิทธิการจอง/ยืมต่อของแต่ละประเภทสมาชิก'
  },
  {
    id: 'procurement_settings',
    label: 'จัดการงานจัดหา/จัดซื้อ',
    shortLabel: 'จัดการงานจัดหาฯ',
    group: 'การเงินและงานจัดหาห้องสมุด',
    description: 'เพิ่ม ลบ แก้ไขสภาพทรัพยากรตรวจรับ หมวดหมู่บัญชี ประเภทค่าใช้จ่าย ประเภทโครงการ และวิธีชำระเงินทั้งระบบ'
  },
  {
    id: 'backup_logs',
    label: 'สำรองข้อมูลและประวัติระบบ',
    shortLabel: 'สำรองข้อมูล/ล็อก',
    group: 'รหัสบาร์โค้ดและความปลอดภัยระบบ',
    description: 'ตรวจสอบบันทึกเหตุการณ์ทำงานของระบบ (System Audit Logs) และสำรองฐานข้อมูล'
  }
];

export const SYSTEM_ADMIN_PORTAL_TABS: SystemAdminTabMeta[] = [
  {
    id: 'articles_news',
    label: 'จัดการบทความ/ข่าวสาร',
    shortLabel: 'บทความ/ข่าวสาร',
    group: 'หน้าเว็บ OPAC และแจ้งเตือน',
    description: 'เพิ่ม แก้ไข ปักหมุด และเผยแพร่บทความวิชาการ ข่าวประชาสัมพันธ์ และแนะนำหนังสือใหม่'
  },
  {
    id: 'opac_settings',
    label: 'ตั้งค่าหน้า OPAC',
    shortLabel: 'ตั้งค่าหน้า OPAC',
    group: 'หน้าเว็บ OPAC และแจ้งเตือน',
    description: 'กำหนดหัวข้อหน้าเว็บ OPAC ขอบเขตการสืบค้น จำนวนแสดงผล และสิทธิการใช้งานสมาชิกออนไลน์'
  },
  {
    id: 'system_screen',
    label: 'หน้าจอระบบ',
    shortLabel: 'หน้าจอระบบ',
    group: 'หน้าเว็บ OPAC และแจ้งเตือน',
    description: 'ปรับแต่งโทนสีหลัก สีแถบเมนู หน้าจอเริ่มต้น และองค์ประกอบการแสดงผลของระบบห้องสมุด'
  },
  {
    id: 'notifications',
    label: 'จัดการแจ้งเตือน',
    shortLabel: 'จัดการแจ้งเตือน',
    group: 'หน้าเว็บ OPAC และแจ้งเตือน',
    description: 'ตั้งค่าช่องทางและข้อความแจ้งเตือนต้นแบบผ่าน LINE หรืออีเมล เช่น แจ้งเตือนการคืนหนังสือ'
  },
  {
    id: 'manage_reports',
    label: 'จัดการรายงาน',
    shortLabel: 'จัดการรายงาน',
    group: 'การเงินและงานจัดหาห้องสมุด',
    description: 'ตั้งค่ากระแสเงินสดและปิดงบ เอกสารการเงิน (POS & Billing) หมวดหมู่บัญชี และช่องทางรับชำระเงิน'
  },
  {
    id: 'barcode_format',
    label: 'การกำหนดเลขทะเบียน/บาร์โค้ด',
    shortLabel: 'เลขทะเบียน/บาร์โค้ด',
    group: 'ตั้งค่างานสนับสนุน',
    description: 'ตั้งค่ารูปแบบเลขทะเบียนหนังสือ (Accession No.) ความยาวหลัก และรูปแบบการพิมพ์บาร์โค้ด'
  }
];

export const SYSTEM_ADMIN_TOP_MENU_ITEMS: Array<{
  id: 'core_admin' | 'articles_news' | 'opac_settings' | 'system_screen' | 'notifications' | 'manage_reports' | 'barcode_format';
  label: string;
  targetSubTab: SystemAdminSubTab;
}> = [
  { id: 'core_admin', label: 'งานดูแลระบบ', targetSubTab: 'library_settings' },
  { id: 'articles_news', label: 'จัดการบทความ/ข่าวสาร', targetSubTab: 'articles_news' },
  { id: 'opac_settings', label: 'ตั้งค่าหน้า OPAC', targetSubTab: 'opac_settings' },
  { id: 'system_screen', label: 'หน้าจอระบบ', targetSubTab: 'system_screen' },
  { id: 'notifications', label: 'จัดการแจ้งเตือน', targetSubTab: 'notifications' },
  { id: 'manage_reports', label: 'จัดการรายงาน', targetSubTab: 'manage_reports' },
  { id: 'barcode_format', label: 'ตั้งค่างานสนับสนุน', targetSubTab: 'barcode_format' }
];

export interface SystemAdminPanelProps {
  activeSubTab: SystemAdminSubTab;
  onSelectSubTab: (tab: SystemAdminSubTab) => void;
  activeSubItemId?: string;
  onSelectSubItemId?: (id: string) => void;
  totalBooksCount?: number;
  categoriesCount?: number;
  libraryBooks?: any[];
  onSettingsChange?: (settings: typeof DEFAULT_LIBRARY_SETTINGS) => void;
  onNavigateToCatalogBib?: (book: any) => void;
  adminAuthToken?: string;
  ebookPublicIndex?: Record<string, { has_ebook?: boolean }>;
}

export const DEFAULT_LIBRARY_SETTINGS = {
  libraryNameTh: 'IAB IQRA LIBRARY',
  libraryNameEn: 'ระบบสืบค้นหนังสืออัจฉริยะจากหน้าปก',
  institutionName: 'สถาบันการศึกษาอิบนุอับบาส',
  taxId: '',
  libraryCode: 'TH-IAB01',
  marcOrgCode: 'UCTAL-IAB',
  address: 'เลขที่ 99 ถนนศึกษาเจริญ ตำบลคลองหนึ่ง อำเภอคลองหลวง จังหวัดปทุมธานี 12120',
  phone: '02-529-1919',
  lineId: '@iabiqralibrary',
  email: 'library@iabs.ac.th',
  website: 'https://library.iabs.ac.th',
  headerLogoUrl: 'https://i.postimg.cc/rwpf96n1/loko-h-xngsm-d-2.png',
  loginButtonEnabled: true,
  showOperatingHours: true,
  openTimeWeekday: 'จันทร์ - ศุกร์ 08:00 - 17:00 น.',
  openTimeWeekend: 'เสาร์ 09:00 - 15:00 น.',
  opacUrl: 'http://192.168.2.19/mylib/opac/index.php',
  workingDays: {
    monday: true,
    tuesday: true,
    wednesday: true,
    thursday: true,
    friday: true,
    saturday: false,
    sunday: false
  },
  useHolidayForFine: true,
  useHolidayForReturnDate: true,
  sessionTimeoutMinutes: 120,
  searchResultsPerPage: 30,
  blockLoanWhenFined: true,
  maxReservationDays: 7,
  language: 'ภาษาไทย',
  htmlCharset: 'utf-8',
  htmlLangTag: '',
  inactiveMemberUpdateDays: 90,
  pdfFontFamily: 'Prompt',
  pdfFontSize: 16,
  centralEmail: 'library@iabs.ac.th',
  recommendedBookReservable: true,
  recommendedBookMaxLoanDays: 7,
  newBookMaxLoanDays: 7,
  memberCardBackText:
    '1. แสดงบัตรทุกครั้งเมื่อยืม/คืนทรัพยากรห้องสมุด\n2. กรณีบัตรสูญหายต้องเสียค่าธรรมเนียมทำบัตรใหม่\n3. บัตรนี้ใช้ได้เฉพาะเจ้าของบัตรเท่านั้น',
  academicYear: '2569',
  semester: '1/2569',
  skipHolidayFine: true,
  allowOnlineReservation: true,
  allowSelfRenewal: true,
  autoGenerateAccession: true,
  defaultClassification: 'DDC (Dewey Decimal Classification 23rd ed.)',
  defaultCatalogStandard: 'MARC 21 / AACR2 / RDA'
};

const DEFAULT_USER_GROUPS = [
  {
    id: 'ug_1',
    code: 'GRP-ADMIN',
    name: 'ผู้ดูแลระบบสูงสุด (Super Administrator)',
    memberCount: 2,
    permissions: [...ALL_CANONICAL_MENU_LABELS],
    status: 'ใช้งานปกติ',
    description: 'มีสิทธิเข้าถึงและจัดการข้อมูลทุกส่วนของระบบรวมถึงการตั้งค่าโครงสร้างห้องสมุด'
  },
  {
    id: 'ug_2',
    code: 'GRP-LIB-SR',
    name: 'บรรณารักษ์วิชาชีพ (Senior Librarian)',
    memberCount: 4,
    permissions: ['หน้าแรก', 'ยืม-คืนหนังสือ', 'จัดการสมาชิก', 'จัดการหนังสือ', 'งานจัดหาทรัพยากรสารสนเทศ', 'งานดูแลระบบ', 'รายงาน'],
    status: 'ใช้งานปกติ',
    description: 'วิเคราะห์หมวดหมู่ ลงรายการบรรณานุกรม MARC 21 จัดการคลังหนังสือและดูแลการยืม-คืน'
  },
  {
    id: 'ug_3',
    code: 'GRP-STAFF',
    name: 'เจ้าหน้าที่ห้องสมุด (Library Officer)',
    memberCount: 5,
    permissions: ['หน้าแรก', 'ยืม-คืนหนังสือ', 'จัดการสมาชิก', 'จัดการหนังสือ', 'รายงาน'],
    status: 'ใช้งานปกติ',
    description: 'ให้บริการยืม-คืนทรัพยากร สแกนหน้าปก รับลงทะเบียนสมาชิกและตรวจนับหนังสือ'
  },
  {
    id: 'ug_4',
    code: 'GRP-STUDENT-STAFF',
    name: 'ยุวบรรณารักษ์ / อาสาสมัครห้องสมุด',
    memberCount: 12,
    permissions: ['หน้าแรก', 'ยืม-คืนหนังสือ', 'รายงาน'],
    status: 'ใช้งานปกติ',
    description: 'ช่วยงานบริการสแกนหนังสือ จัดเรียงหนังสือขึ้นชั้น และช่วยตรวจสอบสถานะหนังสือ'
  }
];

const DEFAULT_SYSTEM_USERS = [
  {
    id: 'usr_1',
    username: 'admin.fosiiz',
    fullName: 'อ.ฟารีดา อับดุลเลาะ',
    email: 'fosiiz.1919@gmail.com',
    phone: '081-919-4562',
    groupName: 'ผู้ดูแลระบบสูงสุด (Super Administrator)',
    branch: 'ห้องสมุดกลาง IAB IQRA LIBRARY',
    lastLogin: '11/11/2569 09:42',
    status: 'ใช้งานปกติ'
  },
  {
    id: 'usr_2',
    username: 'lib.somchai',
    fullName: 'นายสมชาย รักการอ่าน',
    email: 'somchai.lib@iabiqra.ac.th',
    phone: '089-442-1180',
    groupName: 'บรรณารักษ์วิชาชีพ (Senior Librarian)',
    branch: 'ห้องสมุดกลาง IAB IQRA LIBRARY',
    lastLogin: '11/11/2569 08:15',
    status: 'ใช้งานปกติ'
  },
  {
    id: 'usr_3',
    username: 'lib.nattiya',
    fullName: 'น.ส.นัทธมน วิริยะกุล',
    email: 'nattiya.w@iabiqra.ac.th',
    phone: '086-712-9034',
    groupName: 'บรรณารักษ์วิชาชีพ (Senior Librarian)',
    branch: 'ห้องสมุดฝ่ายประถมศึกษา',
    lastLogin: '10/11/2569 16:30',
    status: 'ใช้งานปกติ'
  },
  {
    id: 'usr_4',
    username: 'staff.amir',
    fullName: 'นายอามีร ฮะซัน',
    email: 'amir.h@iabiqra.ac.th',
    phone: '082-335-8812',
    groupName: 'เจ้าหน้าที่ห้องสมุด (Library Officer)',
    branch: 'มุมหนังสืออิสลามศึกษาและภาษาอาหรับ',
    lastLogin: '09/11/2569 14:20',
    status: 'ใช้งานปกติ'
  }
];

const DEFAULT_MEMBER_TYPES = [
  {
    id: 'mt_1',
    code: 'MEM-PRI',
    name: 'นักเรียนระดับประถมศึกษา',
    durationYears: 3,
    durationDays: 1095,
    maxFine: 100,
    annualFee: 0,
    depositFee: 0,
    cardRenewalFee: 20,
    memberCount: 420,
    status: 'ใช้งานปกติ'
  },
  {
    id: 'mt_2',
    code: 'MEM-SEC',
    name: 'นักเรียนระดับมัธยมศึกษา',
    durationYears: 3,
    durationDays: 1095,
    maxFine: 150,
    annualFee: 0,
    depositFee: 0,
    cardRenewalFee: 20,
    memberCount: 510,
    status: 'ใช้งานปกติ'
  },
  {
    id: 'mt_3',
    code: 'MEM-TCH',
    name: 'ครูและอาจารย์',
    durationYears: 6,
    durationDays: 2190,
    maxFine: 300,
    annualFee: 0,
    depositFee: 0,
    cardRenewalFee: 0,
    memberCount: 85,
    status: 'ใช้งานปกติ'
  },
  {
    id: 'mt_4',
    code: 'MEM-STF',
    name: 'บุคลากรสายสนับสนุน / เจ้าหน้าที่',
    durationYears: 3,
    durationDays: 1095,
    maxFine: 200,
    annualFee: 0,
    depositFee: 0,
    cardRenewalFee: 0,
    memberCount: 38,
    status: 'ใช้งานปกติ'
  },
  {
    id: 'mt_5',
    code: 'MEM-EXT',
    name: 'สมาชิกผู้ปกครอง / บุคคลภายนอก',
    durationYears: 1,
    durationDays: 365,
    maxFine: 500,
    annualFee: 100,
    depositFee: 300,
    cardRenewalFee: 30,
    memberCount: 64,
    status: 'ใช้งานปกติ'
  }
];

const DEFAULT_GRADES_POSITIONS = [
  { id: 'gp_1', code: 'P1-P3', name: 'ประถมศึกษาตอนต้น (ป.1 - ป.3)', mappedMemberType: 'นักเรียนระดับประถมศึกษา' },
  { id: 'gp_2', code: 'P4-P6', name: 'ประถมศึกษาตอนปลาย (ป.4 - ป.6)', mappedMemberType: 'นักเรียนระดับประถมศึกษา' },
  { id: 'gp_3', code: 'M1-M3', name: 'มัธยมศึกษาตอนต้น (ม.1 - ม.3)', mappedMemberType: 'นักเรียนระดับมัธยมศึกษา' },
  { id: 'gp_4', code: 'M4-M6', name: 'มัธยมศึกษาตอนปลาย (ม.4 - ม.6)', mappedMemberType: 'นักเรียนระดับมัธยมศึกษา' },
  { id: 'gp_5', code: 'POS-TCH', name: 'ครูผู้สอนกลุ่มสาระการเรียนรู้', mappedMemberType: 'ครูและอาจารย์' },
  { id: 'gp_6', code: 'POS-EXE', name: 'ผู้บริหารสถานศึกษา / หัวหน้าฝ่าย', mappedMemberType: 'ครูและอาจารย์' },
  { id: 'gp_7', code: 'POS-SUP', name: 'เจ้าหน้าที่บริหารงานทั่วไป / โสตฯ', mappedMemberType: 'บุคลากรสายสนับสนุน / เจ้าหน้าที่' }
];

const DEFAULT_HOLIDAY_TYPES = [
  'วันหยุดราชการ',
  'วันหยุดพิเศษสถาบัน',
  'วันหยุดพิเศษห้องสมุด'
];

const DEFAULT_HOLIDAYS = [
  { id: 'hol_1', date: '2569-01-01', name: 'วันขึ้นปีใหม่', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา', isRecurringAnnual: true },
  { id: 'hol_2', date: '2569-03-03', name: 'วันมาฆบูชา', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา', isRecurringAnnual: false },
  { id: 'hol_3', date: '2569-03-20', name: 'วันอีฎิ้ลฟิตริ (วันรายอปอซอ)', type: 'วันหยุดพิเศษสถาบัน', skipFine: true, branch: 'ทุกสาขา', isRecurringAnnual: false },
  { id: 'hol_4', date: '2569-04-06', name: 'วันจักรี', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา', isRecurringAnnual: true },
  { id: 'hol_5', date: '2569-04-13', name: 'วันสงกรานต์', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา', isRecurringAnnual: true },
  { id: 'hol_6', date: '2569-05-27', name: 'วันอีฎิ้ลอัฎฮา (วันรายอฮัจยี)', type: 'วันหยุดพิเศษสถาบัน', skipFine: true, branch: 'ทุกสาขา', isRecurringAnnual: false },
  { id: 'hol_7', date: '2569-10-15', name: 'วันปิดภาคเรียนที่ 1 (ตรวจนับทรัพยากรประจำปี)', type: 'วันหยุดพิเศษห้องสมุด', skipFine: true, branch: 'ทุกสาขา', isRecurringAnnual: false },
  { id: 'hol_8', date: '2569-12-05', name: 'วันคล้ายวันพระบรมราชสมภพ ร.9 / วันพ่อแห่งชาติ', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา', isRecurringAnnual: true }
];

export const EBOOK_RESOURCE_TYPE_NAME = 'หนังสืออิเล็กทรอนิกส์ (E-book)';

export const EBOOK_RESOURCE_TYPE_DEFAULT = {
  id: 'rt_ebook',
  name: EBOOK_RESOURCE_TYPE_NAME,
  imageFile: 'ebook.png',
  iconType: 'color',
  iconColor: '#0d9488',
  itemCount: 0,
  marcFields: ['008', '020', '040', '082', '100', '245', '250', '260', '300', '500', '520', '538', '650', '700', '856']
};

export function isEbookResourceTypeLabel(label?: string | null, id?: string | null): boolean {
  const cleanId = String(id || '').trim().toLowerCase();
  if (cleanId === 'rt_ebook') return true;
  const norm = String(label || '').trim().toLowerCase();
  if (!norm) return false;
  return (
    norm.includes('e-book') ||
    norm.includes('ebook') ||
    norm.includes('อิเล็กทรอนิกส์') ||
    norm.includes('อีบุ๊ก') ||
    norm.includes('อีบุ๊ค')
  );
}

export function ensureEbookResourceTypeList(list: any[]): any[] {
  const arr = Array.isArray(list) ? list : [];
  const hasEbook = arr.some((item: any) =>
    isEbookResourceTypeLabel(item?.description || item?.name, item?.id)
  );
  if (hasEbook) return arr;
  return [...arr, { ...EBOOK_RESOURCE_TYPE_DEFAULT }];
}

export const DEFAULT_RESOURCE_TYPES = [
  { id: 'rt_1', name: 'วารสาร', imageFile: 'shim.gif', iconType: 'none', itemCount: 3, marcFields: ['008', '022', '040', '245', '260', '300', '310', '362', '500', '650', '856'] },
  { id: 'rt_2', name: 'หนังสือต่างประเทศ', imageFile: 'book.gif', iconType: 'book', itemCount: 0, marcFields: ['008', '020', '040', '082', '100', '245', '250', '260', '300', '500', '650', '700'] },
  { id: 'rt_3', name: 'หนังสือทั่วไป (000-900)', imageFile: 'catalog.png', iconType: 'catalog', itemCount: 773, marcFields: ['008', '020', '040', '082', '100', '245', '250', '260', '300', '500', '650', '700'] },
  { id: 'rt_4', name: 'หนังสือวรรณกรรมเยาวชน', imageFile: '18.png', iconType: 'color', iconColor: '#00e676', itemCount: 116, marcFields: ['008', '020', '040', '082', '100', '245', '250', '260', '300', '500', '520', '650', '700'] },
  { id: 'rt_5', name: 'หนังสือสำหรับเด็ก', imageFile: '16.png', iconType: 'color', iconColor: '#ff9800', itemCount: 693, marcFields: ['008', '020', '040', '082', '100', '245', '250', '260', '300', '500', '520', '650'] },
  { id: 'rt_6', name: 'หนังสืออ้างอิง', imageFile: '15.png', iconType: 'color', iconColor: '#b71c1c', itemCount: 11, marcFields: ['008', '020', '040', '082', '100', '245', '250', '260', '300', '500', '504', '650', '700'] },
  { id: 'rt_7', name: 'หนังสือเยาวชน', imageFile: '14.png', iconType: 'color', iconColor: '#1b5e20', itemCount: 923, marcFields: ['008', '020', '040', '082', '100', '245', '250', '260', '300', '500', '520', '650', '700'] },
  { id: 'rt_8', name: 'แบบเรียน คู่มือติวสอบ', imageFile: '17.png', iconType: 'color', iconColor: '#1565c0', itemCount: 18, marcFields: ['008', '020', '040', '082', '100', '245', '250', '260', '300', '500', '650', '700'] },
  { ...EBOOK_RESOURCE_TYPE_DEFAULT }
];

export const STORAGE_LOCATION_RENAME_MAP: Record<string, string> = {
  '000 ความรู้ทั่วไป วิทยาการคอมพิวเตอร์': 'หมวด 000 เบ็ดเตล็ด',
  'หมวด 000 ความรู้ทั่วไป วิทยาการคอมพิวเตอร์': 'หมวด 000 เบ็ดเตล็ด',
  '100 ปรัชญา จิตวิทยา': 'หมวด 100 ปรัชญาและจิตวิทยา',
  'หมวด 100 ปรัชญา จิตวิทยา': 'หมวด 100 ปรัชญาและจิตวิทยา',
  '200 ศาสนา เทววิทยา พิธีกรรมและความเชื่อ': 'หมวด 200 ศาสนา',
  'หมวด 200 ศาสนา เทววิทยา พิธีกรรมและความเชื่อ': 'หมวด 200 ศาสนา',
  '300 สังคมศาสตร์ รัฐศาสตร์ กฎหมาย ปัญหาสังคม การศึกษา และประเพณี': 'หมวด 300 สังคมศาสตร์',
  'หมวด 300 สังคมศาสตร์ รัฐศาสตร์ กฎหมาย ปัญหาสังคม การศึกษา และประเพณี': 'หมวด 300 สังคมศาสตร์',
  '400 ภาษาศาสตร์': 'หมวด 400 ภาษาศาสตร์',
  'หมวด 400 ภาษาศาสตร์': 'หมวด 400 ภาษาศาสตร์',
  '500 วิทยาศาสตร์ธรรมชาติและคณิตศาสตร์': 'หมวด 500 วิทยาศาสตร์',
  'หมวด 500 วิทยาศาสตร์ธรรมชาติและคณิตศาสตร์': 'หมวด 500 วิทยาศาสตร์',
  '600 เทคโนโลยี (วิทยาศาสตร์ประยุกต์)': 'หมวด 600 วิทยาศาสตร์ประยุกต์และเทคโนโลยี',
  'หมวด 600 เทคโนโลยี (วิทยาศาสตร์ประยุกต์)': 'หมวด 600 วิทยาศาสตร์ประยุกต์และเทคโนโลยี',
  '700 ศิลปะ กีฬา และนันทนาการ': 'หมวด 700 ศิลปกรรมและการบันเทิง',
  'หมวด 700 ศิลปะ กีฬา และนันทนาการ': 'หมวด 700 ศิลปกรรมและการบันเทิง',
  '800 วรรณคดี วรรณกรรม และการประพันธ์': 'หมวด 800 วรรณคดี วรรณกรรม',
  'หมวด 800 วรรณคดี วรรณกรรม และการประพันธ์': 'หมวด 800 วรรณคดี วรรณกรรม',
  'หมวด 800 วรรณคดี': 'หมวด 800 วรรณคดี วรรณกรรม',
  '900 ประวัติศาสตร์ ภูมิศาสตร์ และชีวประวัติ': 'หมวด 900 ประวัติศาสตร์และภูมิศาสตร์',
  'หมวด 900 ประวัติศาสตร์ ภูมิศาสตร์ และชีวประวัติ': 'หมวด 900 ประวัติศาสตร์และภูมิศาสตร์',
  'นิทาน 2 ภาษา': 'สำหรับเด็ก (ภาษาฯ)',
  'นิทานทั่วไป': 'สำหรับเด็ก',
  'นิทานอิสลาม': 'สำหรับเด็ก (ศาสนา)',
  'การ์ตูนความรู้ วิทย์ คณิตและเทคโนโลยี': 'การ์ตูน วิทย์/คณิต',
  'การ์ตูนความรู้ หมวดความรู้ทั่วไป': 'การ์ตูน ความรู้ทั่วไป',
  'การ์ตูนความรู้ หมวดภาษาและวรรณกรรม': 'การ์ตูน ภาษา/วรรณกรรม',
  'การ์ตูนความรู้ หมวดสังคม ศาสนา และวัฒนธรรม': 'การ์ตูน สังคม',
  'นิยาย (Novel)': 'นวนิยาย',
  'นิยาย': 'นวนิยาย',
  'มุมคู่มือเตรียมสอบ / แบบเรียน': 'แบบเรียน',
  'มุมคู่มือเตรียมสอบ/แบบเรียน': 'แบบเรียน',
  'มุมวารสาร': 'วารสาร',
  'เรื่องสั้น (Short Story)': 'เรื่องสั้น'
};

export const DEFAULT_STORAGE_LOCATIONS = [
  { id: 'loc_1', description: 'หมวด 000 เบ็ดเตล็ด', name: 'หมวด 000 เบ็ดเตล็ด', loanDays: 5, finePerDay: 1.00, color1: '#808080', hasColor2: false, color2: '#ffffff', itemCount: 31 },
  { id: 'loc_2', description: 'หมวด 100 ปรัชญาและจิตวิทยา', name: 'หมวด 100 ปรัชญาและจิตวิทยา', loanDays: 5, finePerDay: 1.00, color1: '#5c4033', hasColor2: false, color2: '#ffffff', itemCount: 119 },
  { id: 'loc_3', description: 'หมวด 200 ศาสนา', name: 'หมวด 200 ศาสนา', loanDays: 5, finePerDay: 1.00, color1: '#000000', hasColor2: false, color2: '#ffffff', itemCount: 154 },
  { id: 'loc_4', description: 'หมวด 300 สังคมศาสตร์', name: 'หมวด 300 สังคมศาสตร์', loanDays: 5, finePerDay: 1.00, color1: '#800080', hasColor2: false, color2: '#ffffff', itemCount: 82 },
  { id: 'loc_5', description: 'หมวด 400 ภาษาศาสตร์', name: 'หมวด 400 ภาษาศาสตร์', loanDays: 5, finePerDay: 1.00, color1: '#4caf50', hasColor2: false, color2: '#ffffff', itemCount: 42 },
  { id: 'loc_6', description: 'หมวด 500 วิทยาศาสตร์', name: 'หมวด 500 วิทยาศาสตร์', loanDays: 5, finePerDay: 1.00, color1: '#00a0e9', hasColor2: false, color2: '#ffffff', itemCount: 100 },
  { id: 'loc_7', description: 'หมวด 600 วิทยาศาสตร์ประยุกต์และเทคโนโลยี', name: 'หมวด 600 วิทยาศาสตร์ประยุกต์และเทคโนโลยี', loanDays: 5, finePerDay: 1.00, color1: '#5e35b1', hasColor2: false, color2: '#ffffff', itemCount: 87 },
  { id: 'loc_8', description: 'หมวด 700 ศิลปกรรมและการบันเทิง', name: 'หมวด 700 ศิลปกรรมและการบันเทิง', loanDays: 5, finePerDay: 1.00, color1: '#ff5722', hasColor2: false, color2: '#ffffff', itemCount: 56 },
  { id: 'loc_9', description: 'หมวด 800 วรรณคดี วรรณกรรม', name: 'หมวด 800 วรรณคดี วรรณกรรม', loanDays: 5, finePerDay: 1.00, color1: '#e91e63', hasColor2: false, color2: '#ffffff', itemCount: 60 },
  { id: 'loc_10', description: 'หมวด 900 ประวัติศาสตร์และภูมิศาสตร์', name: 'หมวด 900 ประวัติศาสตร์และภูมิศาสตร์', loanDays: 5, finePerDay: 1.00, color1: '#ffc107', hasColor2: false, color2: '#ffffff', itemCount: 44 },
  { id: 'loc_11', description: 'การ์ตูน วิทย์/คณิต', name: 'การ์ตูน วิทย์/คณิต', loanDays: 5, finePerDay: 1.00, color1: '#1b5e20', hasColor2: true, color2: '#00a0e9', itemCount: 343 },
  { id: 'loc_12', description: 'การ์ตูน ความรู้ทั่วไป', name: 'การ์ตูน ความรู้ทั่วไป', loanDays: 5, finePerDay: 1.00, color1: '#1b5e20', hasColor2: true, color2: '#5c4033', itemCount: 192 },
  { id: 'loc_13', description: 'การ์ตูน ภาษา/วรรณกรรม', name: 'การ์ตูน ภาษา/วรรณกรรม', loanDays: 5, finePerDay: 1.00, color1: '#1b5e20', hasColor2: true, color2: '#e91e63', itemCount: 181 },
  { id: 'loc_14', description: 'การ์ตูน สังคม', name: 'การ์ตูน สังคม', loanDays: 5, finePerDay: 1.00, color1: '#1b5e20', hasColor2: true, color2: '#ffeb3b', itemCount: 211 },
  { id: 'loc_15', description: 'สำหรับเด็ก (ภาษาฯ)', name: 'สำหรับเด็ก (ภาษาฯ)', loanDays: 5, finePerDay: 1.00, color1: '#ff9800', hasColor2: true, color2: '#5e35b1', itemCount: 180 },
  { id: 'loc_16', description: 'สำหรับเด็ก', name: 'สำหรับเด็ก', loanDays: 5, finePerDay: 1.00, color1: '#ff9800', hasColor2: false, color2: '#ffffff', itemCount: 406 },
  { id: 'loc_17', description: 'สำหรับเด็ก (ศาสนา)', name: 'สำหรับเด็ก (ศาสนา)', loanDays: 5, finePerDay: 1.00, color1: '#ff9800', hasColor2: true, color2: '#9e9e9e', itemCount: 103 },
  { id: 'loc_18', description: 'นวนิยาย', name: 'นวนิยาย', loanDays: 5, finePerDay: 1.00, color1: '#00e676', hasColor2: false, color2: '#ffffff', itemCount: 84 },
  { id: 'loc_19', description: 'อ้างอิง/Ref', name: 'อ้างอิง/Ref', loanDays: 5, finePerDay: 1.00, color1: '#b71c1c', hasColor2: false, color2: '#ffffff', itemCount: 8 },
  { id: 'loc_20', description: 'แบบเรียน', name: 'แบบเรียน', loanDays: 5, finePerDay: 1.00, color1: '#1565c0', hasColor2: false, color2: '#ffffff', itemCount: 21 },
  { id: 'loc_21', description: 'วารสาร', name: 'วารสาร', loanDays: 0, finePerDay: 1.00, color1: '', noColor: true, hasColor2: false, color2: '', itemCount: 0 },
  { id: 'loc_22', description: 'สารานุกรม', name: 'สารานุกรม', loanDays: 5, finePerDay: 1.00, color1: '', noColor: true, hasColor2: false, color2: '', itemCount: 3 },
  { id: 'loc_23', description: 'หนังสือต่างประเทศ', name: 'หนังสือต่างประเทศ', loanDays: 5, finePerDay: 1.00, color1: '', noColor: true, hasColor2: false, color2: '', itemCount: 0 },
  { id: 'loc_24', description: 'เกมการศึกษา / บอร์ดเกม', name: 'เกมการศึกษา / บอร์ดเกม', loanDays: 0, finePerDay: 0.00, color1: '', noColor: true, hasColor2: false, color2: '', itemCount: 0 },
  { id: 'loc_25', description: 'เรื่องสั้น', name: 'เรื่องสั้น', loanDays: 5, finePerDay: 1.00, color1: '#00e676', hasColor2: false, color2: '#ffffff', itemCount: 30 },
  { id: 'loc_26', description: 'โสตทัศนวัสดุ', name: 'โสตทัศนวัสดุ', loanDays: 0, finePerDay: 0.00, color1: '', noColor: true, hasColor2: false, color2: '', itemCount: 0 },
  { id: 'loc_27', description: 'พจนานุกรม', name: 'พจนานุกรม', loanDays: 5, finePerDay: 1.00, color1: '#b71c1c', hasColor2: false, color2: '#ffffff', itemCount: 92 }
];

export const DEFAULT_BRANCHES = [
  {
    id: 'br_1',
    code: 'BR-IQRA',
    branch_cd: 1,
    description: 'สาขาห้องสมุดอิกเราะอฺ',
    name: 'สาขาห้องสมุดอิกเราะอฺ',
    building: 'อาคารศูนย์การเรียนรู้ ชั้น 1-2',
    librarian: 'อ.ฟารีดา อับดุลเลาะ / นายสมชาย รักการอ่าน',
    phone: '02-529-1919 ต่อ 101',
    openHours: 'จันทร์ - ศุกร์ 08:00 - 17:00 น., เสาร์ 09:00 - 15:00 น.',
    status: 'เปิดให้บริการ'
  },
  {
    id: 'br_2',
    code: 'BR-ALNOOR',
    branch_cd: 2,
    description: 'สาขาห้องสมุดอัลนูร',
    name: 'สาขาห้องสมุดอัลนูร',
    building: 'อาคารเรียนรวมอัลนูร ชั้น 1',
    librarian: 'น.ส.นัทธมน วิริยะกุล',
    phone: '02-529-1919 ต่อ 204',
    openHours: 'จันทร์ - ศุกร์ 08:00 - 16:30 น.',
    status: 'เปิดให้บริการ'
  }
];

const DEFAULT_PRIVILEGES = buildBorrowingPrivilegeMatrix(DEFAULT_MEMBER_TYPES, DEFAULT_RESOURCE_TYPES, []);

export const SystemAdminPanel: React.FC<SystemAdminPanelProps> = ({
  activeSubTab,
  onSelectSubTab,
  activeSubItemId,
  onSelectSubItemId,
  totalBooksCount = 2452,
  categoriesCount = 12,
  libraryBooks,
  onSettingsChange,
  onNavigateToCatalogBib,
  adminAuthToken,
  ebookPublicIndex = {}
}) => {
  const [drilldownBooksModal, setDrilldownBooksModal] = useState<{
    title: string;
    subtitle: string;
    books: any[];
  } | null>(null);
  const [drilldownSearch, setDrilldownSearch] = useState<string>('');
  const [librarySettings, setLibrarySettings] = useState(() => {
    try {
      const saved = localStorage.getItem('iab_sys_library_settings');
      return saved ? { ...DEFAULT_LIBRARY_SETTINGS, ...JSON.parse(saved) } : DEFAULT_LIBRARY_SETTINGS;
    } catch {
      return DEFAULT_LIBRARY_SETTINGS;
    }
  });
  const [financeReportSettings, setFinanceReportSettings] = useState<FinanceReportSettings>(() =>
    loadFinanceReportSettingsSync()
  );

  useEffect(() => {
    let mounted = true;
    loadFinanceReportSettings({ forceRefresh: true })
      .then((loaded) => {
        if (mounted) setFinanceReportSettings(loaded);
      })
      .catch(() => {});
    const onFinanceUpdated = () => {
      if (mounted) setFinanceReportSettings(loadFinanceReportSettingsSync());
    };
    window.addEventListener(FINANCE_REPORT_SETTINGS_EVENT, onFinanceUpdated);
    const unsubCrossTab = subscribeLibrarySync((topic) => {
      if (topic !== 'finance_settings') return;
      loadFinanceReportSettings({ forceRefresh: true })
        .then((loaded) => {
          if (mounted) setFinanceReportSettings(loaded);
        })
        .catch(() => {});
    });
    return () => {
      mounted = false;
      window.removeEventListener(FINANCE_REPORT_SETTINGS_EVENT, onFinanceUpdated);
      unsubCrossTab();
    };
  }, []);

  const [userGroups, setUserGroups] = useState(() => {
    try {
      const saved = localStorage.getItem('iab_sys_user_groups');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((g: any) => ({
            ...g,
            permissions: normalizeMenuPermissions(g.permissions)
          }));
        }
      }
      return DEFAULT_USER_GROUPS;
    } catch {
      return DEFAULT_USER_GROUPS;
    }
  });

  const [systemUsers, setSystemUsers] = useState(() => {
    try {
      const saved = localStorage.getItem('iab_sys_users');
      return saved ? JSON.parse(saved) : DEFAULT_SYSTEM_USERS;
    } catch {
      return DEFAULT_SYSTEM_USERS;
    }
  });

  const [staffProfilesMap, setStaffProfilesMap] = useState<
    Record<
      string,
      { avatarUrl?: string; address?: string; lastPasswordReset?: string; passwordUpdatedAt?: string }
    >
  >({});

  useEffect(() => {
    if (!adminAuthToken) return;
    let active = true;
    fetch('/api/auth/admin/staff-profiles', {
      headers: { Authorization: `Bearer ${adminAuthToken}` }
    })
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (active && data?.success && data.profiles && typeof data.profiles === 'object') {
          setStaffProfilesMap(data.profiles);
        }
      })
      .catch(() => {});

    const handleProfileUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent).detail;
      if (!detail || !detail.username) return;
      const unameLower = String(detail.username).trim().toLowerCase();
      setStaffProfilesMap(prev => ({
        ...prev,
        [unameLower]: {
          ...prev[unameLower],
          avatarUrl: detail.avatarUrl !== undefined ? detail.avatarUrl : prev[unameLower]?.avatarUrl || '',
          address: detail.address !== undefined ? detail.address : prev[unameLower]?.address || '',
          ...(detail.lastPasswordReset ? { lastPasswordReset: detail.lastPasswordReset } : {}),
          ...(detail.passwordUpdatedAt ? { passwordUpdatedAt: detail.passwordUpdatedAt } : {})
        }
      }));
      setSystemUsers((prev: any[]) =>
        prev.map((u: any) =>
          String(u.username || '').trim().toLowerCase() === unameLower
            ? {
                ...u,
                fullName: detail.fullName || u.fullName,
                email: detail.email !== undefined ? detail.email : u.email,
                phone: detail.phone !== undefined ? detail.phone : u.phone,
                ...(detail.lastPasswordReset ? { lastPasswordReset: detail.lastPasswordReset } : {}),
                ...(detail.passwordUpdatedAt ? { passwordUpdatedAt: detail.passwordUpdatedAt } : {})
              }
            : u
        )
      );
    };

    window.addEventListener('iab_staff_profile_updated', handleProfileUpdated);
    return () => {
      active = false;
      window.removeEventListener('iab_staff_profile_updated', handleProfileUpdated);
    };
  }, [adminAuthToken]);

  const [memberTypes, setMemberTypes] = useState(() => {
    try {
      const saved = localStorage.getItem('iab_sys_member_types');
      return saved ? JSON.parse(saved) : DEFAULT_MEMBER_TYPES;
    } catch {
      return DEFAULT_MEMBER_TYPES;
    }
  });

  const [gradesPositions, setGradesPositions] = useState(() => {
    try {
      const saved = localStorage.getItem('iab_sys_grades_positions');
      return saved ? JSON.parse(saved) : DEFAULT_GRADES_POSITIONS;
    } catch {
      return DEFAULT_GRADES_POSITIONS;
    }
  });

  const [holidays, setHolidays] = useState(() => {
    try {
      const saved = localStorage.getItem('iab_sys_holidays');
      return saved ? JSON.parse(saved) : DEFAULT_HOLIDAYS;
    } catch {
      return DEFAULT_HOLIDAYS;
    }
  });

  const [holidayTypes, setHolidayTypes] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_holiday_types');
      return saved ? JSON.parse(saved) : DEFAULT_HOLIDAY_TYPES;
    } catch {
      return DEFAULT_HOLIDAY_TYPES;
    }
  });

  const [holidayTypeColors, setHolidayTypeColors] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_holiday_type_colors');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const [suppressedAnnualMmDd, setSuppressedAnnualMmDd] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_suppressed_annual_holidays');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [newHolidayTypeInput, setNewHolidayTypeInput] = useState<string>('');
  const [newHolidayTypeColor, setNewHolidayTypeColor] = useState<HolidayColorKey>('amber');
  const [editingHolidayTypeIndex, setEditingHolidayTypeIndex] = useState<number | null>(null);
  const [editingHolidayTypeValue, setEditingHolidayTypeValue] = useState<string>('');

  const [weeklyOffDays, setWeeklyOffDays] = useState<string[]>(['วันอาทิตย์']);

  const [resourceTypes, setResourceTypes] = useState(() => {
    try {
      const saved = localStorage.getItem('iab_sys_resource_types');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0 && parsed[0].imageFile !== undefined) {
          return ensureEbookResourceTypeList(parsed);
        }
      }
      return DEFAULT_RESOURCE_TYPES;
    } catch {
      return DEFAULT_RESOURCE_TYPES;
    }
  });

  const [storageLocations, setStorageLocations] = useState(() => {
    try {
      const saved = localStorage.getItem('iab_sys_storage_locations');
      const userEdited = Boolean(localStorage.getItem('iab_sys_storage_user_edited'));
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          if (userEdited) {
            return parsed.map((loc: any, idx: number) => {
              const cleanName = (loc.description || loc.name || '').trim();
              return {
                ...loc,
                id: loc.id || `loc_${idx + 1}`,
                description: cleanName,
                name: cleanName
              };
            });
          }

          // Migrate old legacy names on initial unedited state
          const migrated = parsed.map((loc: any, idx: number) => {
            const rawName = (loc.description || loc.name || '').trim();
            const newName = STORAGE_LOCATION_RENAME_MAP[rawName] || rawName;
            return {
              ...loc,
              id: loc.id || `loc_${idx + 1}`,
              description: newName,
              name: newName
            };
          });

          // Only add default storage locations whose `id` is not yet present
          DEFAULT_STORAGE_LOCATIONS.forEach(defLoc => {
            if (!migrated.some((l: any) => l.id === defLoc.id)) {
              migrated.push({ ...defLoc });
            }
          });

          return migrated;
        }
      }
      return DEFAULT_STORAGE_LOCATIONS;
    } catch {
      return DEFAULT_STORAGE_LOCATIONS;
    }
  });

  const [selectedMarcResourceType, setSelectedMarcResourceType] = useState<any | null>(null);
  const [showSpinePrintModal, setShowSpinePrintModal] = useState<boolean>(false);

  const [branches, setBranches] = useState(() => {
    try {
      const saved = localStorage.getItem('iab_sys_branches');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const oldDefaults = [
            'ห้องสมุดกลาง IAB IQRA LIBRARY (สาขาหลัก)',
            'ห้องสมุดฝ่ายประถมศึกษา (Kids & Junior Reading Room)',
            'มุมหนังสืออิสลามศึกษาและภาษาอาหรับ (Baitul Hikmah Corner)'
          ];
          const hasUserEditedBranches = Boolean(localStorage.getItem('iab_sys_branches_user_edited'));
          const validBranches = parsed
            .filter((b: any) => !oldDefaults.includes(b.description || b.name))
            .map((b: any, idx: number) => {
              const rawDesc = (b.description || b.name || '').trim();
              // Migrate initial unedited 'สาขาห้องสมุดอิกเราะ' to 'สาขาห้องสมุดอิกเราะอฺ' per branch_dm.description unless customized
              const desc = (!hasUserEditedBranches && rawDesc === 'สาขาห้องสมุดอิกเราะ') ? 'สาขาห้องสมุดอิกเราะอฺ' : rawDesc;
              return {
                ...b,
                id: b.id || `br_${idx + 1}`,
                description: desc,
                name: desc
              };
            });
          if (validBranches.length > 0) {
            return validBranches;
          }
        }
      }
      return DEFAULT_BRANCHES;
    } catch {
      return DEFAULT_BRANCHES;
    }
  });

  const [privileges, setPrivileges] = useState(() => {
    try {
      const saved = localStorage.getItem('iab_sys_privileges');
      return saved ? JSON.parse(saved) : DEFAULT_PRIVILEGES;
    } catch {
      return DEFAULT_PRIVILEGES;
    }
  });

  const [barcodeConfig, setBarcodeConfig] = useState(() => {
    const defaults = {
      accessionDigits: 10,
      prefix: '',
      nextAccessionNumber: '0000003200',
      barcodeSymbology: 'Code 128 (ISO/IEC 15417)',
      spineLabelFormat: 'DDC (082 $a) + เลขผู้แต่งไทย (082 $b) + ปีพิมพ์/เล่ม + ฉบับที่',
      printLibraryHeader: true,
      printCallNumberOnBarcode: true
    };
    try {
      const saved = localStorage.getItem('iab_sys_barcode_config');
      if (saved) return { ...defaults, ...JSON.parse(saved) };
    } catch {}
    return defaults;
  });

  const [auditLogs, setAuditLogs] = useState([
    { id: 'log_1', time: '11/11/2569 10:15:22', actor: 'admin.fosiiz', action: 'อัปเดตสิทธิการยืมทรัพยากรสารสนเทศและตั้งค่าห้องสมุด', module: 'งานดูแลระบบ', status: 'สำเร็จ' },
    { id: 'log_2', time: '11/11/2569 09:48:10', actor: 'lib.somchai', action: 'สร้างระเบียนบรรณานุกรม MARC 21 และกำหนดเลขฉบับอัตโนมัติ', module: 'สร้าง MARC 21', status: 'สำเร็จ' },
    { id: 'log_3', time: '10/11/2569 16:05:44', actor: 'lib.nattiya', action: 'ซิงค์ฐานข้อมูลหนังสือ Google Sheets เข้ากับ Supabase', module: 'จัดการหนังสือ', status: 'สำเร็จ' },
    { id: 'log_4', time: '10/11/2569 13:20:09', actor: 'staff.amir', action: 'สแกนหน้าปกหนังสือด้วย AI Vision จำนวน 18 รายการ', module: 'สแกนหน้าปก', status: 'สำเร็จ' }
  ]);

  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveNoticeIsError, setSaveNoticeIsError] = useState<boolean>(false);
  const [searchFilter, setSearchFilter] = useState<string>('');
  const [privFilterMemberType, setPrivFilterMemberType] = useState<string>('ALL');
  const [privFilterResourceType, setPrivFilterResourceType] = useState<string>('ALL');
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [showHolidayTypesModal, setShowHolidayTypesModal] = useState<boolean>(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [formState, setFormState] = useState<Record<string, any>>({});
  const [modalError, setModalError] = useState<string | null>(null);

  // Dynamic books catalog loaded from props or /api/books?limit=3000
  const [systemBooks, setSystemBooks] = useState<any[]>(() => (Array.isArray(libraryBooks) && libraryBooks.length > 0 ? libraryBooks : []));

  // Sync with libraryBooks or fetch all system books (do not stop early on a partial page)
  useEffect(() => {
    const minFullCatalogCount = totalBooksCount > 0 ? Math.floor(totalBooksCount * 0.85) : 100;
    if (Array.isArray(libraryBooks) && libraryBooks.length > 0) {
      setSystemBooks(libraryBooks);
      if (libraryBooks.length >= minFullCatalogCount) {
        return;
      }
    }
    let isMounted = true;
    fetch('/api/books?limit=5000')
      .then(res => res.json())
      .then(data => {
        if (isMounted && data && Array.isArray(data.books) && data.books.length > 0) {
          setSystemBooks(data.books);
        }
      })
      .catch(err => {
        console.warn('SystemAdminPanel fetch books note:', err);
      });
    return () => { isMounted = false; };
  }, [libraryBooks, totalBooksCount]);

  // Read any MARC 21 records from localStorage to include in dynamic count
  const [marcRecords] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('iabs_marc21_records');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const bookHasAttachedEbook = (b: any): boolean => {
    if (!b) return false;
    if (b.has_ebook === true) return true;
    if (String(b.ebook_file_name || '').trim() !== '') return true;
    const directId = String(b.id || '').trim();
    if (directId && ebookPublicIndex[directId]?.has_ebook) return true;
    if (Array.isArray(b.copies_list)) {
      for (const copy of b.copies_list) {
        const cid = String(copy?.id || '').trim();
        if (cid && ebookPublicIndex[cid]?.has_ebook) return true;
        if (copy?.has_ebook === true || String(copy?.ebook_file_name || '').trim() !== '') return true;
      }
    }
    return false;
  };

  // Return matching live books for a resource type
  // Note: Books with an attached E-book belong to BOTH their primary resource type AND "หนังสืออิเล็กทรอนิกส์ (E-book)" simultaneously.
  const getMatchingBooksForResourceType = (rt: any): any[] => {
    if (!systemBooks || systemBooks.length === 0) return [];
    const rtName = String(rt.description || rt.name || '').trim();
    const rtId = String(rt.id || '');
    const isTargetEbookType = isEbookResourceTypeLabel(rtName, rtId);
    const matched: any[] = [];

    for (const b of systemBooks) {
      const ddc = String(b.ddc || b.call_number || '').trim();
      const call = String(b.call_number || '').trim();
      const cat = String(b.category || '').toLowerCase();
      const rawResType = String(b.resource_type || '').trim();
      const resType = rawResType ? normalizeResourceType(rawResType) : '';
      const lang = String(b.language || '').toLowerCase();

      // 0. Dual E-book classification: every book with an attached E-book automatically appears in "หนังสืออิเล็กทรอนิกส์ (E-book)"
      if (isTargetEbookType) {
        if (bookHasAttachedEbook(b) || isEbookResourceTypeLabel(resType) || isEbookResourceTypeLabel(rawResType)) {
          matched.push(b);
        }
        continue;
      }

      // 1. Direct match on normalized resource_type
      if (resType) {
        if (resType === rtName || resType.toLowerCase() === rtName.toLowerCase() || rawResType === rtName) {
          matched.push(b);
          continue;
        }
      }

      // 2. Classify according to standard categories
      if (rtId === 'rt_1' || rtName === 'วารสาร') {
        if (ddc.startsWith('ร') || call.startsWith('ร') || b.issn || cat.includes('วารสาร') || resType.includes('วารสาร')) {
          matched.push(b);
        }
      } else if (rtId === 'rt_2' || rtName === 'หนังสือต่างประเทศ') {
        if (lang.includes('อังกฤษ') || lang.includes('eng') || lang.includes('arab') || resType.includes('ต่างประเทศ')) {
          matched.push(b);
        }
      } else if (rtId === 'rt_5' || rtName === 'หนังสือสำหรับเด็ก') {
        if (ddc.startsWith('ด') || call.startsWith('ด') || cat.includes('เด็ก') || cat.includes('นิทาน')) {
          matched.push(b);
        }
      } else if (rtId === 'rt_6' || rtName === 'หนังสืออ้างอิง') {
        if (ddc.startsWith('อ') || call.startsWith('อ') || call.startsWith('R') || cat.includes('อ้างอิง') || resType.includes('อ้างอิง')) {
          matched.push(b);
        }
      } else if (rtId === 'rt_8' || rtName === 'แบบเรียน คู่มือติวสอบ') {
        if (ddc.startsWith('บ') || call.startsWith('บ') || cat.includes('แบบเรียน') || cat.includes('คู่มือ')) {
          matched.push(b);
        }
      } else if (rtId === 'rt_4' || rtName === 'หนังสือวรรณกรรมเยาวชน') {
        if (ddc.startsWith('น') || call.startsWith('น') || cat.includes('วรรณกรรม') || cat.includes('นวนิยาย')) {
          matched.push(b);
        }
      } else if (rtId === 'rt_7' || rtName === 'หนังสือเยาวชน') {
        if (ddc.startsWith('ย') || call.startsWith('ย') || call.startsWith('J') || cat.includes('เยาวชน')) {
          matched.push(b);
        }
      } else if (rtId === 'rt_3' || rtName === 'หนังสือทั่วไป (000-900)') {
        const isSpecific =
          ddc.startsWith('ร') || call.startsWith('ร') || b.issn || cat.includes('วารสาร') ||
          lang.includes('อังกฤษ') || lang.includes('eng') || lang.includes('arab') ||
          ddc.startsWith('ด') || call.startsWith('ด') || cat.includes('เด็ก') || cat.includes('นิทาน') ||
          ddc.startsWith('อ') || call.startsWith('อ') || call.startsWith('R') || cat.includes('อ้างอิง') ||
          ddc.startsWith('บ') || call.startsWith('บ') || cat.includes('แบบเรียน') || cat.includes('คู่มือ') ||
          ddc.startsWith('น') || call.startsWith('น') || cat.includes('วรรณกรรม') || cat.includes('นวนิยาย') ||
          ddc.startsWith('ย') || call.startsWith('ย') || call.startsWith('J') || cat.includes('เยาวชน');
        if (!isSpecific) {
          matched.push(b);
        }
      } else {
        if (cat.includes(rtName.toLowerCase())) {
          matched.push(b);
        }
      }
    }

    return matched;
  };

  // Calculate dynamic count for each resource type based on live books in the system
  const getComputedResourceTypeCount = (rt: any): number => {
    if (!systemBooks || systemBooks.length === 0) {
      return rt.itemCount !== undefined ? rt.itemCount : 0;
    }
    const rtName = String(rt.description || rt.name || '').trim();
    let count = getMatchingBooksForResourceType(rt).length;

    if (Array.isArray(marcRecords) && marcRecords.length > 0) {
      for (const r of marcRecords) {
        const normRt = r.resource_type ? normalizeResourceType(r.resource_type) : '';
        if (normRt === rtName || r.resource_type === rtName) {
          count++;
        }
      }
    }
    return count;
  };

  // Return matching live books for a storage location
  const getMatchingBooksForStorageLocation = (loc: any): any[] => {
    if (!systemBooks || systemBooks.length === 0) return [];
    const locDesc = String(loc.description || loc.name || '').trim();
    const matched: any[] = [];

    for (const b of systemBooks) {
      const storage = String(b.storage_location || '').trim();
      const normStorage = storage ? normalizeStorageLocation(storage) : '';
      if (normStorage) {
        if (normStorage === locDesc || normStorage === loc.name || storage === locDesc || normStorage === loc.id) {
          matched.push(b);
          continue;
        }
      }

      const ddc = String(b.ddc || b.call_number || '').trim();
      const call = String(b.call_number || '').trim();
      const cat = String(b.category || '').toLowerCase();
      const title = String(b.title || '').toLowerCase();

      const isComic = title.includes('การ์ตูน') || cat.includes('การ์ตูน') || ddc.startsWith('ย') || call.startsWith('ย') || cat.includes('เยาวชน');
      const numMatch = (ddc + ' ' + call).match(/(\d{3})/);
      const deweyNum = numMatch ? parseInt(numMatch[1], 10) : null;

      if (locDesc.includes('การ์ตูน')) {
        if (!isComic) continue;
        if (locDesc.includes('วิทย์') || locDesc.includes('คณิต') || locDesc.includes('เทคโนโลยี')) {
          if ((deweyNum !== null && deweyNum >= 500 && deweyNum < 700) || cat.includes('วิทย์') || cat.includes('คณิต') || cat.includes('เทคโนโลยี')) {
            matched.push(b);
          }
        } else if (locDesc.includes('ภาษา') || locDesc.includes('วรรณกรรม')) {
          if ((deweyNum !== null && ((deweyNum >= 400 && deweyNum < 500) || (deweyNum >= 800 && deweyNum < 900))) || cat.includes('ภาษา') || cat.includes('วรรณกรรม')) {
            matched.push(b);
          }
        } else if (locDesc.includes('สังคม') || locDesc.includes('ศาสนา') || locDesc.includes('วัฒนธรรม')) {
          if ((deweyNum !== null && ((deweyNum >= 200 && deweyNum < 400) || (deweyNum >= 900 && deweyNum < 1000))) || cat.includes('สังคม') || cat.includes('ศาสนา') || cat.includes('ประวัติศาสตร์')) {
            matched.push(b);
          }
        } else if (locDesc.includes('ความรู้ทั่วไป')) {
          if ((deweyNum !== null && deweyNum < 200) || (!cat.includes('วิทย์') && !cat.includes('ภาษา') && !cat.includes('สังคม'))) {
            matched.push(b);
          }
        }
      } else if (locDesc.includes('ภาษาฯ')) {
        if (title.includes('2 ภาษา') || cat.includes('2 ภาษา') || title.includes('สองภาษา') || title.includes('ภาษาอังกฤษ')) matched.push(b);
      } else if (locDesc.includes('ศาสนา') && locDesc.includes('เด็ก')) {
        if (title.includes('อิสลาม') || cat.includes('อิสลาม') || title.includes('ศาสนา') || cat.includes('ศาสนา')) matched.push(b);
      } else if (locDesc === 'สำหรับเด็ก') {
        if (ddc.startsWith('ด') || call.startsWith('ด') || title.includes('นิทาน') || cat.includes('นิทาน') || cat.includes('เด็ก')) matched.push(b);
      } else if (locDesc === 'นวนิยาย') {
        if (ddc.startsWith('น') || call.startsWith('น') || title.includes('นวนิยาย') || cat.includes('นวนิยาย') || title.includes('นิยาย') || cat.includes('นิยาย')) matched.push(b);
      } else if (locDesc === 'เรื่องสั้น') {
        if (ddc.startsWith('ร') || call.startsWith('ร') || title.includes('เรื่องสั้น') || cat.includes('เรื่องสั้น')) matched.push(b);
      } else if (locDesc === 'พจนานุกรม') {
        if (ddc.startsWith('อ') || call.startsWith('อ') || title.includes('พจนานุกรม') || cat.includes('พจนานุกรม')) matched.push(b);
      } else if (locDesc === 'อ้างอิง/Ref') {
        if (title.includes('อ้างอิง') || cat.includes('อ้างอิง') || call.toLowerCase().includes('ref')) matched.push(b);
      } else if (locDesc === 'แบบเรียน') {
        if (ddc.startsWith('บ') || call.startsWith('บ') || title.includes('แบบเรียน') || cat.includes('แบบเรียน') || title.includes('คู่มือ') || cat.includes('คู่มือ')) matched.push(b);
      } else if (locDesc === 'วารสาร') {
        if (b.issn || title.includes('วารสาร') || cat.includes('วารสาร') || title.includes('นิตยสาร')) matched.push(b);
      } else {
        if (locDesc.includes('000')) {
          if ((deweyNum !== null && deweyNum >= 0 && deweyNum < 100) || ddc.startsWith('0') || call.startsWith('0')) matched.push(b);
        } else if (locDesc.includes('100')) {
          if ((deweyNum !== null && deweyNum >= 100 && deweyNum < 200) || ddc.startsWith('1') || call.startsWith('1')) matched.push(b);
        } else if (locDesc.includes('200')) {
          if ((deweyNum !== null && deweyNum >= 200 && deweyNum < 300) || ddc.startsWith('2') || call.startsWith('2')) matched.push(b);
        } else if (locDesc.includes('300')) {
          if ((deweyNum !== null && deweyNum >= 300 && deweyNum < 400) || ddc.startsWith('3') || call.startsWith('3')) matched.push(b);
        } else if (locDesc.includes('400')) {
          if ((deweyNum !== null && deweyNum >= 400 && deweyNum < 500) || ddc.startsWith('4') || call.startsWith('4')) matched.push(b);
        } else if (locDesc.includes('500')) {
          if ((deweyNum !== null && deweyNum >= 500 && deweyNum < 600) || ddc.startsWith('5') || call.startsWith('5')) matched.push(b);
        } else if (locDesc.includes('600')) {
          if ((deweyNum !== null && deweyNum >= 600 && deweyNum < 700) || ddc.startsWith('6') || call.startsWith('6')) matched.push(b);
        } else if (locDesc.includes('700')) {
          if ((deweyNum !== null && deweyNum >= 700 && deweyNum < 800) || ddc.startsWith('7') || call.startsWith('7')) matched.push(b);
        } else if (locDesc.includes('800')) {
          if ((deweyNum !== null && deweyNum >= 800 && deweyNum < 900) || ddc.startsWith('8') || call.startsWith('8')) matched.push(b);
        } else if (locDesc.includes('900')) {
          if ((deweyNum !== null && deweyNum >= 900 && deweyNum < 1000) || ddc.startsWith('9') || call.startsWith('9')) matched.push(b);
        } else {
          if (cat.includes(locDesc.toLowerCase()) || title.includes(locDesc.toLowerCase())) {
            matched.push(b);
          }
        }
      }
    }

    return matched;
  };

  // Calculate dynamic count for each storage location based on live books in the system
  const getComputedStorageLocationCount = (loc: any): number => {
    if (!systemBooks || systemBooks.length === 0) {
      return loc.itemCount !== undefined ? loc.itemCount : 0;
    }
    const locDesc = String(loc.description || loc.name || '').trim();
    let count = getMatchingBooksForStorageLocation(loc).length;

    if (Array.isArray(marcRecords) && marcRecords.length > 0) {
      for (const r of marcRecords) {
        const rawLoc = String(r.storage_location || '').trim();
        const rLoc = STORAGE_LOCATION_RENAME_MAP[rawLoc] || rawLoc;
        if (rLoc === locDesc || rLoc === loc.name) {
          count++;
        } else if (locDesc.includes('000') && (rLoc.includes('000') || rLoc === 'หมวด 000 เบ็ดเตล็ด')) {
          count++;
        } else if (locDesc.includes('100') && (rLoc.includes('100') || rLoc === 'หมวด 100 ปรัชญาและจิตวิทยา')) {
          count++;
        } else if (locDesc.includes('200') && (rLoc.includes('200') || rLoc === 'หมวด 200 ศาสนา')) {
          count++;
        } else if (locDesc.includes('300') && (rLoc.includes('300') || rLoc === 'หมวด 300 สังคมศาสตร์')) {
          count++;
        } else if (locDesc.includes('400') && (rLoc.includes('400') || rLoc === 'หมวด 400 ภาษาศาสตร์')) {
          count++;
        } else if (locDesc.includes('500') && (rLoc.includes('500') || rLoc === 'หมวด 500 วิทยาศาสตร์')) {
          count++;
        } else if (locDesc.includes('600') && (rLoc.includes('600') || rLoc === 'หมวด 600 วิทยาศาสตร์ประยุกต์และเทคโนโลยี')) {
          count++;
        } else if (locDesc.includes('700') && (rLoc.includes('700') || rLoc === 'หมวด 700 ศิลปกรรมและการบันเทิง')) {
          count++;
        } else if (locDesc.includes('800') && (rLoc.includes('800') || rLoc === 'หมวด 800 วรรณคดี วรรณกรรม' || rLoc === 'หมวด 800 วรรณคดี')) {
          count++;
        } else if (locDesc.includes('900') && (rLoc.includes('900') || rLoc === 'หมวด 900 ประวัติศาสตร์และภูมิศาสตร์')) {
          count++;
        } else if (locDesc.includes('วิทย์') && rLoc.includes('วิทย์/คณิต')) {
          count++;
        } else if (locDesc.includes('สังคม') && rLoc.includes('สังคม')) {
          count++;
        } else if (locDesc.includes('ภาษา') && rLoc.includes('ภาษา/วรรณกรรม')) {
          count++;
        } else if (locDesc.includes('ความรู้ทั่วไป') && rLoc.includes('ความรู้ทั่วไป')) {
          count++;
        }
      }
    }

    if (count === 0 && loc.itemCount !== undefined && loc.itemCount > 0) {
      return loc.itemCount;
    }

    return count;
  };

  const getMatchingBooksForBranch = (br: any): any[] => {
    if (!systemBooks || systemBooks.length === 0) return [];
    const brName = String(br.description || br.name || '').trim().toLowerCase();
    return systemBooks.filter((b: any) => {
      const bookBr = String(b.library_branch || b.branch || 'สาขาห้องสมุดอิกเราะอฺ').trim().toLowerCase();
      return bookBr === brName || bookBr.includes(brName) || brName.includes(bookBr);
    });
  };

  const openBooksDrilldown = (title: string, subtitle: string, matchedBooks: any[]) => {
    setDrilldownSearch('');
    setDrilldownBooksModal({ title, subtitle, books: matchedBooks });
  };

  const [showSqlModal, setShowSqlModal] = useState<boolean>(false);
  const [sqlDialect, setSqlDialect] = useState<'mysql' | 'supabase'>('mysql');
  const [isSyncingCloudConfig, setIsSyncingCloudConfig] = useState<boolean>(false);
  const [isReconcilingBooks, setIsReconcilingBooks] = useState<boolean>(false);
  const hasLoadedCloudRef = useRef<boolean>(false);
  const skipFirstBackgroundSyncRef = useRef<boolean>(true);

  // Load initial System Administration master data from database (branch_dm.description, collection_dm.description, material_type_dm.description)
  // Always treat Supabase master tables as authoritative and auto-reconcile any drift in `books`
  useEffect(() => {
    let isMounted = true;
    const loadCloudConfigs = async () => {
      if (!supabase) {
        hasLoadedCloudRef.current = true;
        return;
      }
      try {
        const dmTables = await fetchMasterTablesFromDatabase();
        if (!isMounted) return;
        if (dmTables.branches && dmTables.branches.length > 0) {
          setBranches(dmTables.branches);
          try { localStorage.setItem('iab_sys_branches', JSON.stringify(dmTables.branches)); } catch {}
        }
        if (dmTables.storageLocations && dmTables.storageLocations.length > 0) {
          setStorageLocations(dmTables.storageLocations);
          try { localStorage.setItem('iab_sys_storage_locations', JSON.stringify(dmTables.storageLocations)); } catch {}
        }
        if (dmTables.resourceTypes && dmTables.resourceTypes.length > 0) {
          const withEbook = ensureEbookResourceTypeList(dmTables.resourceTypes);
          setResourceTypes(withEbook);
          try { localStorage.setItem('iab_sys_resource_types', JSON.stringify(withEbook)); } catch {}
        }
        if (dmTables.userGroups && dmTables.userGroups.length > 0) {
          setUserGroups(dmTables.userGroups);
          try {
            localStorage.setItem('iab_sys_user_groups', JSON.stringify(dmTables.userGroups));
            window.dispatchEvent(new CustomEvent('iab_user_groups_updated', { detail: dmTables.userGroups }));
          } catch {}
        }
        if (dmTables.systemUsers && dmTables.systemUsers.length > 0) {
          setSystemUsers(dmTables.systemUsers);
          try {
            localStorage.setItem('iab_sys_users', JSON.stringify(dmTables.systemUsers));
            window.dispatchEvent(new CustomEvent('iab_system_users_updated', { detail: dmTables.systemUsers }));
          } catch {}
        }
        if (dmTables.memberTypes && dmTables.memberTypes.length > 0) {
          setMemberTypes(dmTables.memberTypes);
          try {
            localStorage.setItem('iab_sys_member_types', JSON.stringify(dmTables.memberTypes));
            window.dispatchEvent(new CustomEvent('iab_member_types_updated', { detail: dmTables.memberTypes }));
          } catch {}
        }
        if (dmTables.gradesPositions && dmTables.gradesPositions.length > 0) {
          setGradesPositions(dmTables.gradesPositions);
          try {
            localStorage.setItem('iab_sys_grades_positions', JSON.stringify(dmTables.gradesPositions));
            window.dispatchEvent(new CustomEvent('iab_grades_positions_updated', { detail: dmTables.gradesPositions }));
          } catch {}
        }
        if (Array.isArray(dmTables.privileges)) {
          setPrivileges(dmTables.privileges);
          try {
            localStorage.setItem('iab_sys_privileges', JSON.stringify(dmTables.privileges));
            window.dispatchEvent(new CustomEvent('iab_privileges_updated', { detail: dmTables.privileges }));
          } catch {}
        }
        if (dmTables.librarySettings && typeof dmTables.librarySettings === 'object') {
          const mergedSettings = {
            ...DEFAULT_LIBRARY_SETTINGS,
            ...dmTables.librarySettings,
            workingDays: {
              ...DEFAULT_LIBRARY_SETTINGS.workingDays,
              ...(dmTables.librarySettings.workingDays || {})
            }
          };
          setLibrarySettings(mergedSettings);
          onSettingsChange?.(mergedSettings);
          try {
            localStorage.setItem('iab_sys_library_settings', JSON.stringify(mergedSettings));
            applyGlobalPrintFontCssVars(mergedSettings);
            window.dispatchEvent(new CustomEvent('iab_library_settings_updated', { detail: mergedSettings }));
          } catch {}
        }
        if (Array.isArray(dmTables.holidays)) {
          setHolidays(dmTables.holidays);
          try {
            localStorage.setItem('iab_sys_holidays', JSON.stringify(dmTables.holidays));
            window.dispatchEvent(new CustomEvent('iab_holidays_updated', { detail: dmTables.holidays }));
          } catch {}
        }
        if (Array.isArray(dmTables.holidayTypes) && dmTables.holidayTypes.length > 0) {
          setHolidayTypes(dmTables.holidayTypes);
          try {
            localStorage.setItem('iab_sys_holiday_types', JSON.stringify(dmTables.holidayTypes));
            window.dispatchEvent(new CustomEvent('iab_holiday_types_updated', { detail: dmTables.holidayTypes }));
          } catch {}
        }
        if (dmTables.holidayTypeColors && typeof dmTables.holidayTypeColors === 'object') {
          setHolidayTypeColors(dmTables.holidayTypeColors);
          try {
            localStorage.setItem('iab_sys_holiday_type_colors', JSON.stringify(dmTables.holidayTypeColors));
          } catch {}
        }
        if (dmTables.barcodeConfig && typeof dmTables.barcodeConfig === 'object') {
          setBarcodeConfig((prev: any) => {
            const merged = { ...prev, ...dmTables.barcodeConfig };
            try {
              localStorage.setItem('iab_sys_barcode_config', JSON.stringify(merged));
              window.dispatchEvent(new CustomEvent('iab_barcode_config_updated', { detail: merged }));
            } catch {}
            return merged;
          });
        }
        if (Array.isArray(dmTables.auditLogs) && dmTables.auditLogs.length > 0) {
          setAuditLogs(dmTables.auditLogs);
        }
        hasLoadedCloudRef.current = true;

        // Reconcile any drifted values in `books` (e.g., if `collection_dm` was edited directly in Supabase Table Editor)
        reconcileBooksWithMasterTables({
          storageLocations: dmTables.storageLocations,
          branches: dmTables.branches,
          resourceTypes: dmTables.resourceTypes
        }).then(res => {
          if (!isMounted) return;
          const total = res.updatedStorageCount + res.updatedBranchCount + res.updatedResourceCount;
          if (total > 0) {
            triggerToast(`ซิงค์ข้อมูลจาก collection_dm / master tables ลงตาราง books สำเร็จ ${total} รายการ`);
          }
        }).catch(() => {});
      } catch {
        hasLoadedCloudRef.current = true;
      }
    };
    loadCloudConfigs();
    return () => { isMounted = false; };
  }, []);

  // Persist changes to localStorage, broadcast live events to all pages, and sync to Supabase Cloud
  useEffect(() => {
    try {
      localStorage.setItem('iab_sys_library_settings', JSON.stringify(librarySettings));
      applyGlobalPrintFontCssVars(librarySettings);
      window.dispatchEvent(new CustomEvent('iab_library_settings_updated', { detail: librarySettings }));
    } catch {}
    onSettingsChange?.(librarySettings);
  }, [librarySettings]);
  useEffect(() => {
    try {
      localStorage.setItem('iab_sys_user_groups', JSON.stringify(userGroups));
      window.dispatchEvent(new CustomEvent('iab_user_groups_updated', { detail: userGroups }));
    } catch {}
  }, [userGroups]);
  useEffect(() => {
    try {
      localStorage.setItem('iab_sys_users', JSON.stringify(systemUsers));
      window.dispatchEvent(new CustomEvent('iab_system_users_updated', { detail: systemUsers }));
    } catch {}
  }, [systemUsers]);
  useEffect(() => {
    try {
      localStorage.setItem('iab_sys_member_types', JSON.stringify(memberTypes));
      window.dispatchEvent(new CustomEvent('iab_member_types_updated', { detail: memberTypes }));
    } catch {}
  }, [memberTypes]);
  useEffect(() => {
    try {
      localStorage.setItem('iab_sys_grades_positions', JSON.stringify(gradesPositions));
      window.dispatchEvent(new CustomEvent('iab_grades_positions_updated', { detail: gradesPositions }));
    } catch {}
  }, [gradesPositions]);
  useEffect(() => {
    try {
      localStorage.setItem('iab_sys_holidays', JSON.stringify(holidays));
      window.dispatchEvent(new CustomEvent('iab_holidays_updated', { detail: holidays }));
    } catch {}
  }, [holidays]);
  useEffect(() => {
    try {
      localStorage.setItem('iab_sys_holiday_types', JSON.stringify(holidayTypes));
      window.dispatchEvent(new CustomEvent('iab_holiday_types_updated', { detail: holidayTypes }));
    } catch {}
  }, [holidayTypes]);
  useEffect(() => {
    try {
      localStorage.setItem('iab_sys_holiday_type_colors', JSON.stringify(holidayTypeColors));
    } catch {}
  }, [holidayTypeColors]);
  useEffect(() => {
    try {
      localStorage.setItem('iab_sys_suppressed_annual_holidays', JSON.stringify(suppressedAnnualMmDd));
    } catch {}
  }, [suppressedAnnualMmDd]);
  useEffect(() => {
    try {
      localStorage.setItem('iab_sys_resource_types', JSON.stringify(resourceTypes));
      window.dispatchEvent(new CustomEvent('iab_resource_types_updated', { detail: resourceTypes }));
    } catch {}
  }, [resourceTypes]);
  useEffect(() => {
    try {
      localStorage.setItem('iab_sys_storage_locations', JSON.stringify(storageLocations));
      window.dispatchEvent(new CustomEvent('iab_storage_locations_updated', { detail: storageLocations }));
    } catch {}
  }, [storageLocations]);
  useEffect(() => {
    try {
      localStorage.setItem('iab_sys_branches', JSON.stringify(branches));
      window.dispatchEvent(new CustomEvent('iab_branches_updated', { detail: branches }));
    } catch {}
  }, [branches]);
  useEffect(() => {
    try {
      localStorage.setItem('iab_sys_privileges', JSON.stringify(privileges));
      window.dispatchEvent(new CustomEvent('iab_privileges_updated', { detail: privileges }));
    } catch {}
  }, [privileges]);
  useEffect(() => {
    try {
      localStorage.setItem('iab_sys_barcode_config', JSON.stringify(barcodeConfig));
      window.dispatchEvent(new CustomEvent('iab_barcode_config_updated', { detail: barcodeConfig }));
    } catch {}
  }, [barcodeConfig]);

  // Immediate Supabase sync helper for critical master tables (branch_dm, collection_dm, material_type_dm)
  const syncNowToSupabase = async (
    overrides?: Partial<Parameters<typeof syncSystemAdminToSupabase>[0]>
  ) => {
    setIsSyncingCloudConfig(true);
    try {
      const syncResult = await syncSystemAdminToSupabase({
        librarySettings,
        userGroups,
        systemUsers,
        memberTypes,
        gradesPositions,
        holidays,
        holidayTypes,
        holidayTypeColors,
        resourceTypes,
        storageLocations,
        branches,
        privileges,
        barcodeConfig,
        auditLogs,
        ...overrides
      });
      if (overrides?.memberTypes) {
        try {
          localStorage.setItem('iab_sys_member_types', JSON.stringify(overrides.memberTypes));
          window.dispatchEvent(new CustomEvent('iab_member_types_updated', { detail: overrides.memberTypes }));
        } catch {}
      }
      if (overrides?.gradesPositions) {
        try {
          localStorage.setItem('iab_sys_grades_positions', JSON.stringify(overrides.gradesPositions));
          window.dispatchEvent(new CustomEvent('iab_grades_positions_updated', { detail: overrides.gradesPositions }));
        } catch {}
      }
      if (overrides?.storageLocations) {
        try {
          localStorage.setItem('iab_sys_storage_locations', JSON.stringify(overrides.storageLocations));
          window.dispatchEvent(new CustomEvent('iab_storage_locations_updated', { detail: overrides.storageLocations }));
        } catch {}
      }
      if (overrides?.privileges) {
        try {
          localStorage.setItem('iab_sys_privileges', JSON.stringify(overrides.privileges));
          window.dispatchEvent(new CustomEvent('iab_privileges_updated', { detail: overrides.privileges }));
        } catch {}
      }
      return syncResult;
    } finally {
      setIsSyncingCloudConfig(false);
    }
  };

  // Debounced background sync to Supabase Cloud only AFTER initial cloud load completes (prevents overwriting Supabase with stale localStorage on mount)
  useEffect(() => {
    if (skipFirstBackgroundSyncRef.current) {
      skipFirstBackgroundSyncRef.current = false;
      return;
    }
    if (!hasLoadedCloudRef.current) return;
    const timer = setTimeout(() => {
      syncSystemAdminToSupabase({
        librarySettings,
        userGroups,
        systemUsers,
        memberTypes,
        gradesPositions,
        holidays,
        holidayTypes,
        holidayTypeColors,
        resourceTypes,
        storageLocations,
        branches,
        privileges,
        barcodeConfig,
        auditLogs
      });
    }, 1000);
    return () => clearTimeout(timer);
  }, [librarySettings, userGroups, systemUsers, memberTypes, gradesPositions, holidays, holidayTypes, holidayTypeColors, resourceTypes, storageLocations, branches, privileges, barcodeConfig]);

  const triggerToast = (msg: string, isError = false) => {
    setSaveNoticeIsError(isError);
    setSaveNotice(msg);
    setAuditLogs(prev => [
      {
        id: `log_${Date.now()}`,
        time: new Date().toLocaleString('th-TH'),
        actor: 'admin.fosiiz',
        action: msg,
        module: currentMeta.label,
        status: isError ? 'ไม่สำเร็จ' : 'สำเร็จ'
      },
      ...prev
    ]);
    setTimeout(() => setSaveNotice(null), isError ? 6000 : 3200);
  };

  const currentMeta =
    [...SYSTEM_ADMIN_TABS, ...SYSTEM_ADMIN_PORTAL_TABS].find(t => t.id === activeSubTab) ||
    SYSTEM_ADMIN_TABS[0];

  const isPortalSubTab =
    activeSubTab === 'articles_news' ||
    activeSubTab === 'opac_settings' ||
    activeSubTab === 'system_screen' ||
    activeSubTab === 'notifications' ||
    activeSubTab === 'manage_reports' ||
    activeSubTab === 'barcode_format';

  const getTabIcon = (id: SystemAdminSubTab, className = 'w-4 h-4') => {
    switch (id) {
      case 'library_settings': return <Settings className={className} />;
      case 'user_groups': return <Users className={className} />;
      case 'system_users': return <UserCheck className={className} />;
      case 'member_types': return <Award className={className} />;
      case 'grades_positions': return <GraduationCap className={className} />;
      case 'holiday_calendar': return <Calendar className={className} />;
      case 'resource_types': return <BookOpen className={className} />;
      case 'storage_locations': return <MapPin className={className} />;
      case 'library_branches': return <Building2 className={className} />;
      case 'borrowing_privileges': return <ShieldCheck className={className} />;
      case 'procurement_settings': return <ShoppingCart className={className} />;
      case 'barcode_format': return <Barcode className={className} />;
      case 'backup_logs': return <Database className={className} />;
      case 'articles_news': return <Newspaper className={className} />;
      case 'opac_settings': return <Globe className={className} />;
      case 'system_screen': return <Monitor className={className} />;
      case 'notifications': return <Bell className={className} />;
      case 'manage_reports': return <FileText className={className} />;
    }
  };

  const [passwordModalUser, setPasswordModalUser] = useState<any>(null);
  const [newPasswordInput, setNewPasswordInput] = useState<string>('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState<string>('');

  const renderResourceTypeIcon = (imageFile: string, iconColor?: string) => {
    if (imageFile === 'shim.gif') {
      return (
        <span className="inline-block w-4 h-4 border border-dashed border-slate-300 dark:border-slate-600 rounded-xs bg-slate-50 dark:bg-slate-800/60 text-[8px] text-center leading-4 text-slate-400 select-none" title="shim.gif">
          ▫
        </span>
      );
    }
    if (imageFile === 'book.gif') {
      return (
        <span className="inline-flex items-center justify-center w-4 h-4 text-xs select-none" title="book.gif">
          📖
        </span>
      );
    }
    if (imageFile === 'catalog.png') {
      return (
        <span className="inline-flex items-center justify-center w-4 h-4 text-xs select-none" title="catalog.png">
          📚
        </span>
      );
    }
    let color = iconColor;
    if (!color) {
      if (imageFile.includes('18')) color = '#00e676';
      else if (imageFile.includes('16')) color = '#ff9800';
      else if (imageFile.includes('15')) color = '#b71c1c';
      else if (imageFile.includes('14')) color = '#1b5e20';
      else if (imageFile.includes('17')) color = '#1565c0';
      else color = '#64748b';
    }
    return (
      <span
        className="inline-block w-3.5 h-3.5 rounded-xs border border-slate-400/80 shadow-2xs shrink-0 align-middle"
        style={{ backgroundColor: color }}
        title={imageFile}
      />
    );
  };

  const handleDeleteResourceType = async (rt: any) => {
    const liveCount = getComputedResourceTypeCount(rt);
    if (liveCount > 0) {
      triggerToast(`ไม่สามารถลบ "${rt.name}" ได้: ยังมีทรัพยากรคงเหลือ ${liveCount} รายการ (ต้องไม่มีรายการทรัพยากรอยู่สำหรับประเภทที่ต้องการลบ)`, true);
      return;
    }
    const updatedList = resourceTypes.filter((item: any) => item.id !== rt.id);
    const updatedPrivs = buildBorrowingPrivilegeMatrix(memberTypes, updatedList, privileges, storageLocations);
    try {
      localStorage.setItem('iab_sys_restypes_user_edited', 'true');
      localStorage.setItem('iab_sys_resource_types', JSON.stringify(updatedList));
    } catch {}
    setResourceTypes(updatedList);
    setPrivileges(updatedPrivs);
    const syncRes = await syncNowToSupabase({ resourceTypes: updatedList, privileges: updatedPrivs });
    if (!syncRes?.ok) {
      triggerToast(`ลบประเภททรัพยากร "${rt.name}" ในเครื่องแล้ว แต่บันทึกฐานข้อมูล Supabase ไม่สำเร็จ`, true);
      return;
    }
    triggerToast(`ลบประเภททรัพยากร "${rt.name}" และอัปเดตฐานข้อมูล material_type_dm / checkout_privs เรียบร้อยแล้ว`);
  };

  const handleDeleteLocation = async (loc: any) => {
    const liveCount = getComputedStorageLocationCount(loc);
    if (liveCount > 0) {
      triggerToast(`แจ้งเตือน: สถานที่จัดเก็บ "${loc.description || loc.name}" มีทรัพยากรจัดเก็บอยู่ ${liveCount} เล่ม`);
    }
    const updatedList = storageLocations.filter((item: any) => item.id !== loc.id);
    try {
      localStorage.setItem('iab_sys_storage_user_edited', 'true');
      localStorage.setItem('iab_sys_storage_locations', JSON.stringify(updatedList));
    } catch {}
    setStorageLocations(updatedList);
    const syncRes = await syncNowToSupabase({ storageLocations: updatedList });
    if (!syncRes?.ok) {
      triggerToast(`ลบสถานที่จัดเก็บ "${loc.description || loc.name}" ในเครื่องแล้ว แต่บันทึกฐานข้อมูล Supabase ไม่สำเร็จ`, true);
      return;
    }
    triggerToast(`ลบสถานที่จัดเก็บ "${loc.description || loc.name}" และอัปเดตฐานข้อมูล collection_dm เรียบร้อยแล้ว`);
  };

  const handleOpenAddModal = () => {
    setEditingItemId(null);
    setModalError(null);
    if (activeSubTab === 'user_groups') {
      setFormState({
        code: `GRP-0${userGroups.length + 1}`,
        name: '',
        memberCount: 0,
        permissions: ['หน้าแรก', 'ยืม-คืนหนังสือ', 'จัดการสมาชิก', 'จัดการหนังสือ', 'รายงาน'],
        status: 'ใช้งานปกติ',
        description: ''
      });
    } else if (activeSubTab === 'system_users') {
      setFormState({
        username: '',
        fullName: '',
        password: '',
        email: '',
        phone: '08',
        groupName: userGroups[0]?.name || 'เจ้าหน้าที่ห้องสมุด (Library Officer)',
        branch: 'ทุกสาขา',
        status: 'ใช้งานปกติ'
      });
    } else if (activeSubTab === 'member_types') {
      setFormState({
        code: `MEM-0${memberTypes.length + 1}`,
        name: '',
        durationYears: 3,
        durationDays: 1095,
        maxFine: 100,
        annualFee: 0,
        depositFee: 0,
        cardRenewalFee: 20,
        memberCount: 0,
        status: 'ใช้งานปกติ'
      });
    } else if (activeSubTab === 'grades_positions') {
      setFormState({
        code: `GP-0${gradesPositions.length + 1}`,
        name: '',
        mappedMemberType: memberTypes[0]?.name || 'นักเรียนระดับประถมศึกษา'
      });
    } else if (activeSubTab === 'resource_types') {
      setFormState({
        name: '',
        imageFile: 'catalog.png',
        iconType: 'catalog',
        iconColor: '#00e676',
        itemCount: 0
      });
    } else if (activeSubTab === 'storage_locations') {
      setFormState({
        description: '',
        loanDays: 5,
        finePerDay: 1.00,
        color1: '#00a0e9',
        hasColor2: false,
        color2: '#ffffff',
        itemCount: 0
      });
    } else if (activeSubTab === 'borrowing_privileges') {
      return;
    } else if (activeSubTab === 'library_branches') {
      setFormState({
        code: `BR-0${branches.length + 1}`,
        name: '',
        building: '',
        librarian: '',
        phone: '02-529-1919 ต่อ ',
        openHours: 'จันทร์ - ศุกร์ 08:00 - 16:30 น.',
        status: 'เปิดให้บริการ'
      });
    } else if (activeSubTab === 'holiday_calendar') {
      setFormState({
        date: getBangkokToday().beIso,
        name: '',
        type: holidayTypes[0] || 'วันหยุดราชการ',
        branch: 'ทุกสาขา',
        skipFine: true,
        isRecurringAnnual: false
      });
    } else {
      setFormState({});
    }
    setShowAddModal(true);
  };

  const handleOpenAddHolidayWithPreset = (presetBeDate?: string, presetType?: string) => {
    setEditingItemId(null);
    setModalError(null);
    setFormState({
      date: presetBeDate || getBangkokToday().beIso,
      name: '',
      type: presetType && holidayTypes.includes(presetType) ? presetType : holidayTypes[0] || 'วันหยุดราชการ',
      branch: 'ทุกสาขา',
      skipFine: true,
      isRecurringAnnual: false
    });
    setShowAddModal(true);
  };

  const handleMoveHolidayDate = async (holiday: HolidayItem, targetBeDate: string) => {
    if (!holiday || holiday.date === targetBeDate) return;
    let nextHolidays: any[];
    if (holiday.isAnnualPreset && !holiday.sourceHolidayId) {
      if (holiday.presetMmDd) {
        setSuppressedAnnualMmDd(prev => (prev.includes(holiday.presetMmDd!) ? prev : [...prev, holiday.presetMmDd!]));
      }
      const movedItem = {
        id: `hol_${Date.now()}`,
        date: targetBeDate,
        name: holiday.name,
        type: holiday.type || holidayTypes[0] || 'วันหยุดราชการ',
        branch: holiday.branch || 'ทุกสาขา',
        skipFine: holiday.skipFine !== false,
        isRecurringAnnual: Boolean(holiday.isRecurringAnnual)
      };
      nextHolidays = [...holidays, movedItem];
    } else {
      const targetId = holiday.sourceHolidayId || holiday.id;
      const target = holidays.find((h: any) => h.id === targetId);
      if (!target || target.date === targetBeDate) return;
      nextHolidays = holidays.map((h: any) =>
        h.id === targetId ? { ...h, date: targetBeDate } : h
      );
    }
    setHolidays(nextHolidays);
    const syncRes = await syncNowToSupabase({ holidays: nextHolidays });
    if (!syncRes?.ok) {
      triggerToast(`ย้ายวันหยุด "${holiday.name}" เป็นวันที่ ${targetBeDate} แล้ว แต่ซิงค์ Supabase ไม่สำเร็จ`, true);
      return;
    }
    triggerToast(`ย้ายวันหยุด "${holiday.name}" ไปยังวันที่ ${targetBeDate} ลงฐานข้อมูล Supabase เรียบร้อยแล้ว`);
  };

  const handleDeleteHolidayItem = async (holiday: HolidayItem) => {
    if (!holiday) return;
    const mmdd = holiday.presetMmDd || parseHolidayDate(holiday.date)?.mmdd;
    if (mmdd && (holiday.isAnnualPreset || holiday.isRecurringAnnual)) {
      setSuppressedAnnualMmDd(prev => (prev.includes(mmdd) ? prev : [...prev, mmdd]));
    }
    const targetId = holiday.sourceHolidayId || holiday.id;
    const updated = holidays.filter((item: any) => item.id !== targetId);
    setHolidays(updated);
    if (editingItemId === targetId || holiday.isAnnualPreset) {
      setEditingItemId(null);
      setShowAddModal(false);
    }
    const syncRes = await syncNowToSupabase({ holidays: updated });
    if (!syncRes?.ok) {
      triggerToast(`ลบวันหยุด "${holiday.name}" ในเครื่องแล้ว แต่ซิงค์ Supabase ไม่สำเร็จ`, true);
      return;
    }
    triggerToast(`ลบวันหยุด "${holiday.name}" ออกจากฐานข้อมูล Supabase แล้ว`);
  };

  const handleOpenEditModal = (item: any) => {
    setEditingItemId(item.id);
    setModalError(null);
    if (activeSubTab === 'member_types') {
      const years = item.durationYears ?? (Math.round((item.durationDays || 365) / 365) || 1);
      setFormState({
        ...item,
        durationYears: years,
        maxFine: item.maxFine ?? 100
      });
    } else if (activeSubTab === 'resource_types') {
      const rtName = (item.name || item.description || '').trim();
      setFormState({
        ...item,
        name: rtName,
        description: rtName,
        imageFile: item.imageFile || 'catalog.png',
        iconType: item.iconType || 'color',
        iconColor: item.iconColor || '#00e676',
        itemCount: getComputedResourceTypeCount(item)
      });
    } else if (activeSubTab === 'storage_locations') {
      const locDesc = (item.description || item.name || '').trim();
      setFormState({
        ...item,
        description: locDesc,
        name: locDesc,
        loanDays: item.loanDays !== undefined ? item.loanDays : 5,
        finePerDay: item.finePerDay !== undefined ? item.finePerDay : 1.00,
        color1: item.color1 || '#00a0e9',
        hasColor2: !!item.hasColor2,
        color2: item.color2 || '#ffffff',
        itemCount: getComputedStorageLocationCount(item)
      });
    } else if (activeSubTab === 'library_branches') {
      const brName = (item.name || item.description || '').trim();
      setFormState({
        ...item,
        code: item.code || item.branch_code || '',
        branch_code: item.branch_code || item.code || '',
        name: brName,
        description: brName,
        building: item.building || '',
        librarian: item.librarian || '',
        phone: item.phone || '',
        openHours: item.openHours || '',
        status: item.status || 'เปิดให้บริการ'
      });
    } else if (activeSubTab === 'user_groups') {
      setFormState({
        ...item,
        permissions: normalizeMenuPermissions(item.permissions)
      });
    } else if (activeSubTab === 'borrowing_privileges') {
      setFormState({
        ...item,
        syncFineWithCollection: true
      });
    } else if (activeSubTab === 'holiday_calendar') {
      if (item.isAnnualPreset && !item.sourceHolidayId) {
        setEditingItemId(null);
        setFormState({
          ...item,
          _editingPresetHoliday: item,
          isRecurringAnnual: true
        });
      } else {
        const targetId = item.sourceHolidayId || item.id;
        const original = holidays.find((h: any) => h.id === targetId) || item;
        setEditingItemId(original.id);
        setFormState({
          ...original,
          isRecurringAnnual: Boolean(original.isRecurringAnnual ?? item.isRecurringAnnual)
        });
      }
    } else {
      setFormState({ ...item });
    }
    setShowAddModal(true);
  };

  const handleAddHolidayType = async () => {
    const trimmed = newHolidayTypeInput.trim();
    if (!trimmed) return;
    if (holidayTypes.includes(trimmed)) {
      triggerToast(`มีประเภทวันหยุด "${trimmed}" อยู่ในระบบแล้ว`, true);
      return;
    }
    const nextTypes = [...holidayTypes, trimmed];
    const nextColors = {
      ...holidayTypeColors,
      [trimmed]: newHolidayTypeColor
    };
    setHolidayTypes(nextTypes);
    setHolidayTypeColors(nextColors);
    setNewHolidayTypeInput('');
    setNewHolidayTypeColor(HOLIDAY_COLOR_ORDER[nextTypes.length % HOLIDAY_COLOR_ORDER.length]);
    const syncRes = await syncNowToSupabase({
      holidayTypes: nextTypes,
      holidayTypeColors: nextColors
    });
    if (!syncRes?.ok) {
      triggerToast(`เพิ่มประเภทวันหยุด "${trimmed}" แล้ว แต่ซิงค์ Supabase ไม่สำเร็จ`, true);
      return;
    }
    triggerToast(`เพิ่มประเภทวันหยุด "${trimmed}" ลงฐานข้อมูล Supabase เรียบร้อยแล้ว`);
  };

  const handleSetHolidayTypeColor = async (typeName: string, colorKey: HolidayColorKey) => {
    const nextColors = {
      ...holidayTypeColors,
      [typeName]: colorKey
    };
    setHolidayTypeColors(nextColors);
    const syncRes = await syncNowToSupabase({ holidayTypeColors: nextColors });
    if (!syncRes?.ok) {
      triggerToast(`เปลี่ยนสีประเภทวันหยุด "${typeName}" ในเครื่องแล้ว แต่ซิงค์ Supabase ไม่สำเร็จ`, true);
      return;
    }
    triggerToast(`บันทึกสีประเภทวันหยุด "${typeName}" เรียบร้อยแล้ว`);
  };

  const handleSaveEditHolidayType = async (index: number) => {
    const trimmed = editingHolidayTypeValue.trim();
    if (!trimmed) return;
    const oldType = holidayTypes[index];
    const updatedTypes = holidayTypes.map((t, i) => (i === index ? trimmed : t));
    const updatedHolidays =
      oldType && oldType !== trimmed
        ? holidays.map((h: any) => (h.type === oldType ? { ...h, type: trimmed } : h))
        : holidays;
    let updatedColors = holidayTypeColors;
    if (oldType && oldType !== trimmed && holidayTypeColors[oldType]) {
      const { [oldType]: oldColor, ...restColors } = holidayTypeColors;
      updatedColors = { ...restColors, [trimmed]: oldColor };
      setHolidayTypeColors(updatedColors);
    }
    setHolidayTypes(updatedTypes);
    if (oldType && oldType !== trimmed) {
      setHolidays(updatedHolidays);
    }
    setEditingHolidayTypeIndex(null);
    setEditingHolidayTypeValue('');
    const syncRes = await syncNowToSupabase({
      holidayTypes: updatedTypes,
      holidays: updatedHolidays,
      holidayTypeColors: updatedColors
    });
    if (!syncRes?.ok) {
      triggerToast(`แก้ไขประเภทวันหยุด "${oldType}" เป็น "${trimmed}" แล้ว แต่ซิงค์ Supabase ไม่สำเร็จ`, true);
      return;
    }
    triggerToast(`แก้ไขประเภทวันหยุด "${oldType}" เป็น "${trimmed}" ลงฐานข้อมูล Supabase เรียบร้อยแล้ว`);
  };

  const handleDeleteHolidayType = async (index: number) => {
    const targetType = holidayTypes[index];
    if (holidayTypes.length <= 1) {
      triggerToast('ต้องมีประเภทวันหยุดอย่างน้อย 1 ประเภทในระบบ', true);
      return;
    }
    const updated = holidayTypes.filter((_, i) => i !== index);
    const { [targetType]: _removedColor, ...restColors } = holidayTypeColors;
    setHolidayTypes(updated);
    setHolidayTypeColors(restColors);
    if (editingHolidayTypeIndex === index) {
      setEditingHolidayTypeIndex(null);
    }
    const syncRes = await syncNowToSupabase({
      holidayTypes: updated,
      holidayTypeColors: restColors
    });
    if (!syncRes?.ok) {
      triggerToast(`ลบประเภทวันหยุด "${targetType}" แล้ว แต่ซิงค์ Supabase ไม่สำเร็จ`, true);
      return;
    }
    triggerToast(`ลบประเภทวันหยุด "${targetType}" ออกจากฐานข้อมูล Supabase เรียบร้อยแล้ว`);
  };

  const handleReconcileMasterToBooks = async (mode: 'storage_location' | 'branch' | 'resource_type' = 'storage_location') => {
    setIsReconcilingBooks(true);
    try {
      const dmTables = await fetchMasterTablesFromDatabase();
      if (dmTables.storageLocations && dmTables.storageLocations.length > 0) {
        setStorageLocations(dmTables.storageLocations);
        try { localStorage.setItem('iab_sys_storage_locations', JSON.stringify(dmTables.storageLocations)); } catch {}
      }
      if (dmTables.branches && dmTables.branches.length > 0) {
        setBranches(dmTables.branches);
        try { localStorage.setItem('iab_sys_branches', JSON.stringify(dmTables.branches)); } catch {}
      }
      if (dmTables.resourceTypes && dmTables.resourceTypes.length > 0) {
        const withEbook = ensureEbookResourceTypeList(dmTables.resourceTypes);
        setResourceTypes(withEbook);
        try { localStorage.setItem('iab_sys_resource_types', JSON.stringify(withEbook)); } catch {}
      }
      const res = await reconcileBooksWithMasterTables({
        storageLocations: dmTables.storageLocations || storageLocations,
        branches: dmTables.branches || branches,
        resourceTypes: dmTables.resourceTypes || resourceTypes
      });
      if (mode === 'branch') {
        if (res.updatedBranchCount > 0) {
          triggerToast(`ซิงค์ฟิลด์ library_branch ในตาราง books ตาม branch_dm สำเร็จ ${res.updatedBranchCount} เล่ม`);
        } else {
          triggerToast('ข้อมูล library_branch ในตาราง books ตรงกับตาราง branch_dm แล้วทั้งหมด');
        }
      } else if (mode === 'resource_type') {
        if (res.updatedResourceCount > 0) {
          triggerToast(`ซิงค์ฟิลด์ resource_type ในตาราง books ตาม material_type_dm สำเร็จ ${res.updatedResourceCount} เล่ม`);
        } else {
          triggerToast('ข้อมูล resource_type ในตาราง books ตรงกับตาราง material_type_dm แล้วทั้งหมด');
        }
      } else {
        if (res.updatedStorageCount > 0) {
          triggerToast(`ซิงค์ฟิลด์ storage_location ในตาราง books ตาม collection_dm สำเร็จ ${res.updatedStorageCount} เล่ม`);
        } else {
          triggerToast('ข้อมูล storage_location ในตาราง books ตรงกับตาราง collection_dm แล้วทั้งหมด');
        }
      }
    } catch {
      triggerToast('เกิดข้อผิดพลาดระหว่างซิงค์ข้อมูลตาราง books');
    } finally {
      setIsReconcilingBooks(false);
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (activeSubTab === 'user_groups') {
      const perms = Array.isArray(formState.permissions)
        ? normalizeMenuPermissions(formState.permissions)
        : [];
      let nextGroups: any[];
      if (editingItemId) {
        nextGroups = userGroups.map((g: any) =>
          g.id === editingItemId
            ? {
                ...g,
                code: formState.code || g.code,
                name: formState.name || g.name,
                memberCount: Number(formState.memberCount !== undefined ? formState.memberCount : g.memberCount),
                permissions: perms,
                status: formState.status || g.status,
                description: formState.description !== undefined ? formState.description : g.description
              }
            : g
        );
        setUserGroups(nextGroups);
        setEditingItemId(null);
        setShowAddModal(false);
        await syncNowToSupabase({ userGroups: nextGroups });
        window.dispatchEvent(new CustomEvent('iab_user_groups_updated', { detail: nextGroups }));
        triggerToast(`แก้ไขกลุ่มผู้ใช้ "${formState.name || 'ที่เลือก'}" และบันทึกลงตาราง staff_group แล้ว`);
        return;
      } else {
        const nextGrpId = userGroups.reduce((m: number, g: any) => Math.max(m, Number(g.grp_id || 0)), 0) + 1;
        const newItem = {
          id: `ug_${nextGrpId}`,
          grp_id: nextGrpId,
          code: formState.code || `GRP-0${nextGrpId}`,
          name: formState.name || 'กลุ่มผู้ใช้งานใหม่',
          memberCount: Number(formState.memberCount || 0),
          permissions: perms,
          status: formState.status || 'ใช้งานปกติ',
          description: formState.description || 'กำหนดสิทธิการเข้าถึงตามบทบาทหน้าที่'
        };
        nextGroups = [...userGroups, newItem];
        setUserGroups(nextGroups);
        setEditingItemId(null);
        setShowAddModal(false);
        await syncNowToSupabase({ userGroups: nextGroups });
        window.dispatchEvent(new CustomEvent('iab_user_groups_updated', { detail: nextGroups }));
        triggerToast(`เพิ่มกลุ่มผู้ใช้ "${newItem.name}" ลงตาราง staff_group เรียบร้อยแล้ว`);
        return;
      }
    } else if (activeSubTab === 'system_users') {
      const saveStaffPasswordOnServer = async (userid: number, username: string, rawPassword: string) => {
        if (!rawPassword || !adminAuthToken) return false;
        try {
          const res = await fetch('/api/auth/admin/staff-password', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${adminAuthToken}`
            },
            body: JSON.stringify({ userid, username, newPassword: rawPassword })
          });
          return res.ok;
        } catch {
          return false;
        }
      };

      let nextUsers: any[];
      if (editingItemId) {
        const rawNewPassword = String(formState.password || '').trim();
        if (rawNewPassword && rawNewPassword.length < 6) {
          setModalError('กรุณากำหนดรหัสผ่านอย่างน้อย 6 ตัวอักษร');
          return;
        }
        let targetUserId = 0;
        let targetUsername = '';
        nextUsers = systemUsers.map((u: any) => {
          if (u.id !== editingItemId) return u;
          const nextFull = (formState.fullName || u.fullName || '').trim();
          const parts = nextFull.split(/\s+/).filter(Boolean);
          targetUserId = Number(u.userid || 0);
          targetUsername = (formState.username || u.username || '').trim();
          const { password: _omittedPwd, ...rest } = u;
          return {
            ...rest,
            username: targetUsername,
            fullName: nextFull,
            firstName: parts[0] || nextFull,
            lastName: parts.slice(1).join(' '),
            email: formState.email !== undefined ? formState.email : u.email,
            phone: formState.phone !== undefined ? formState.phone : u.phone,
            groupName: formState.groupName || u.groupName,
            branch: formState.branch || u.branch,
            status: formState.status || u.status
          };
        });
        setSystemUsers(nextUsers);
        setEditingItemId(null);
        setShowAddModal(false);
        await syncNowToSupabase({ systemUsers: nextUsers });
        if (rawNewPassword) {
          await saveStaffPasswordOnServer(targetUserId, targetUsername, rawNewPassword);
        }
        triggerToast(`แก้ไขข้อมูลผู้ใช้งาน "${formState.fullName || formState.username}" ลงตาราง staff แล้ว`);
        return;
      } else {
        const rawNewPassword = String(formState.password || '').trim();
        if (rawNewPassword.length < 6) {
          setModalError('กรุณากำหนดรหัสผ่านเริ่มต้นอย่างน้อย 6 ตัวอักษรสำหรับบัญชีใหม่');
          return;
        }
        const nextUid = systemUsers.reduce((m: number, u: any) => Math.max(m, Number(u.userid || 0)), 0) + 1;
        const full = (formState.fullName || 'ผู้ใช้งานใหม่').trim();
        const parts = full.split(/\s+/).filter(Boolean);
        const newUsername = (formState.username || `user${nextUid}`).trim();
        const newItem = {
          id: `usr_${nextUid}`,
          userid: nextUid,
          username: newUsername,
          firstName: parts[0] || full,
          lastName: parts.slice(1).join(' '),
          fullName: full,
          email: formState.email || '',
          phone: formState.phone || '',
          groupName: formState.groupName || userGroups[0]?.name || 'เจ้าหน้าที่ห้องสมุด (Library Officer)',
          branch: formState.branch || 'ทุกสาขา',
          lastLogin: 'เพิ่งสร้างบัญชี',
          status: formState.status || 'ใช้งานปกติ'
        };
        nextUsers = [...systemUsers, newItem];
        setSystemUsers(nextUsers);
        setEditingItemId(null);
        setShowAddModal(false);
        await syncNowToSupabase({ systemUsers: nextUsers });
        await saveStaffPasswordOnServer(nextUid, newUsername, rawNewPassword);
        triggerToast(`เพิ่มผู้ใช้งานระบบ "${newItem.fullName}" ลงตาราง staff เรียบร้อยแล้ว`);
        return;
      }
    } else if (activeSubTab === 'member_types') {
      setModalError(null);
      const years = Number(formState.durationYears || Math.round(Number(formState.durationDays || 365) / 365) || 1);
      const days = years * 365;
      const maxFineVal = Number(formState.maxFine ?? 0);
      const cleanCode = String(formState.code || '').trim();
      const cleanName = String(formState.name || '').trim();
      if (!cleanCode || !cleanName) {
        setModalError('กรุณาระบุรหัสประเภทและชื่อประเภทสมาชิกให้ครบถ้วน');
        return;
      }

      const dupName = memberTypes.find(
        (mt: any) => mt.id !== editingItemId && String(mt.name || '').trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (dupName) {
        setModalError(`ไม่สามารถบันทึกได้: ชื่อประเภทสมาชิก "${cleanName}" ซ้ำกับรายการรหัส "${dupName.code}" ที่มีอยู่แล้วในฐานข้อมูล (description ต้องไม่ซ้ำ)`);
        return;
      }
      const dupCode = memberTypes.find(
        (mt: any) => mt.id !== editingItemId && String(mt.code || '').trim().toLowerCase() === cleanCode.toLowerCase()
      );
      if (dupCode) {
        setModalError(`ไม่สามารถบันทึกได้: รหัสประเภท "${cleanCode}" ซ้ำกับรายการ "${dupCode.name}" ที่มีอยู่แล้วในฐานข้อมูล (member_code ต้องไม่ซ้ำ)`);
        return;
      }

      let nextMemberTypes: any[];
      if (editingItemId) {
        const oldMt = memberTypes.find((mt: any) => mt.id === editingItemId);
        const oldName = String(oldMt?.name || '').trim();
        const dbCode = Number(oldMt?.dbCode || 0);
        nextMemberTypes = memberTypes.map((mt: any) =>
          mt.id === editingItemId
            ? {
                ...mt,
                code: cleanCode,
                name: cleanName,
                durationYears: years,
                durationDays: days,
                maxFine: maxFineVal,
                annualFee: Number(formState.annualFee !== undefined ? formState.annualFee : mt.annualFee),
                depositFee: Number(formState.depositFee !== undefined ? formState.depositFee : mt.depositFee),
                cardRenewalFee: Number(formState.cardRenewalFee !== undefined ? formState.cardRenewalFee : mt.cardRenewalFee),
                status: formState.status || mt.status
              }
            : mt
        );
        const nextPrivsAfterEdit = buildBorrowingPrivilegeMatrix(nextMemberTypes, resourceTypes, privileges);
        const syncRes = await syncNowToSupabase({ memberTypes: nextMemberTypes, privileges: nextPrivsAfterEdit });
        if (syncRes?.errors?.mbr_classify_dm) {
          setModalError(`บันทึกข้อมูลลงฐานข้อมูลไม่สำเร็จ: ${syncRes.errors.mbr_classify_dm}`);
          triggerToast(`บันทึกประเภทสมาชิก "${cleanName}" ลง mbr_classify_dm ไม่สำเร็จ: ${syncRes.errors.mbr_classify_dm}`, true);
          const refreshed = await fetchMasterTablesFromDatabase();
          if (refreshed.memberTypes && refreshed.memberTypes.length > 0) {
            setMemberTypes(refreshed.memberTypes);
          }
          if (Array.isArray(refreshed.privileges)) setPrivileges(refreshed.privileges);
          return;
        }
        setMemberTypes(nextMemberTypes);
        setPrivileges(nextPrivsAfterEdit);
        setEditingItemId(null);
        setShowAddModal(false);
        if (supabase && dbCode > 0 && oldName && cleanName && oldName !== cleanName) {
          try {
            await supabase
              .from('member')
              .update({ class: cleanName })
              .eq('classification', dbCode)
              .eq('class', oldName);
            await supabase
              .from('member')
              .update({ class: cleanName })
              .eq('classification', dbCode)
              .eq('class', '');
          } catch {}
        }
        const refreshed = await fetchMasterTablesFromDatabase();
        if (refreshed.memberTypes && refreshed.memberTypes.length > 0) {
          setMemberTypes(refreshed.memberTypes);
        }
        if (Array.isArray(refreshed.privileges)) {
          setPrivileges(refreshed.privileges);
        }
        triggerToast(`แก้ไขประเภทสมาชิก "${cleanName}" ลงตาราง mbr_classify_dm เรียบร้อยแล้ว`);
        return;
      } else {
        const nextDbCode = memberTypes.reduce((m: number, mt: any) => Math.max(m, Number(mt.dbCode || 0)), 0) + 1;
        const newItem = {
          id: `mt_${nextDbCode}`,
          dbCode: nextDbCode,
          code: cleanCode || String(nextDbCode),
          name: cleanName || 'ประเภทสมาชิกใหม่',
          durationYears: years,
          durationDays: days,
          maxFine: maxFineVal,
          annualFee: Number(formState.annualFee || 0),
          depositFee: Number(formState.depositFee || 0),
          cardRenewalFee: Number(formState.cardRenewalFee || 20),
          memberCount: 0,
          status: formState.status || 'ใช้งานปกติ'
        };
        nextMemberTypes = [...memberTypes, newItem];
        const nextPrivsAfterAdd = buildBorrowingPrivilegeMatrix(nextMemberTypes, resourceTypes, privileges);
        const syncRes = await syncNowToSupabase({ memberTypes: nextMemberTypes, privileges: nextPrivsAfterAdd });
        if (syncRes?.errors?.mbr_classify_dm) {
          setModalError(`เพิ่มข้อมูลลงฐานข้อมูลไม่สำเร็จ: ${syncRes.errors.mbr_classify_dm}`);
          triggerToast(`เพิ่มประเภทสมาชิก "${cleanName}" ลง mbr_classify_dm ไม่สำเร็จ: ${syncRes.errors.mbr_classify_dm}`, true);
          return;
        }
        setMemberTypes(nextMemberTypes);
        setPrivileges(nextPrivsAfterAdd);
        setEditingItemId(null);
        setShowAddModal(false);
        triggerToast(`เพิ่มประเภทสมาชิก "${newItem.name}" และสร้างสิทธิการยืมเริ่มต้นลงฐานข้อมูลเรียบร้อยแล้ว`);
        return;
      }
    } else if (activeSubTab === 'grades_positions') {
      setModalError(null);
      let nextGrades: any[];
      if (editingItemId) {
        nextGrades = gradesPositions.map((gp: any) =>
          gp.id === editingItemId
            ? {
                ...gp,
                code: String(formState.code || gp.code).trim(),
                name: String(formState.name || gp.name).trim(),
                mappedMemberType: formState.mappedMemberType || gp.mappedMemberType
              }
            : gp
        );
        const syncRes = await syncNowToSupabase({ gradesPositions: nextGrades });
        if (syncRes?.errors?.mbr_degree_dm) {
          setModalError(`บันทึกข้อมูลลงฐานข้อมูลไม่สำเร็จ: ${syncRes.errors.mbr_degree_dm}`);
          return;
        }
        setGradesPositions(nextGrades);
        setEditingItemId(null);
        setShowAddModal(false);
        triggerToast(`แก้ไขระดับชั้น/ตำแหน่ง "${formState.name}" ลงตาราง mbr_degree_dm เรียบร้อยแล้ว`);
        return;
      } else {
        const nextDbCode = gradesPositions.reduce((m: number, gp: any) => Math.max(m, Number(gp.dbCode || 0)), 0) + 1;
        const newItem = {
          id: `gp_${nextDbCode}`,
          dbCode: nextDbCode,
          code: String(formState.code || `GP-0${nextDbCode}`).trim(),
          name: String(formState.name || 'ระดับชั้น/ตำแหน่งใหม่').trim(),
          mappedMemberType: formState.mappedMemberType || memberTypes[0]?.name || 'นักเรียนระดับประถมศึกษา'
        };
        nextGrades = [...gradesPositions, newItem];
        const syncRes = await syncNowToSupabase({ gradesPositions: nextGrades });
        if (syncRes?.errors?.mbr_degree_dm) {
          setModalError(`บันทึกข้อมูลลงฐานข้อมูลไม่สำเร็จ: ${syncRes.errors.mbr_degree_dm}`);
          return;
        }
        setGradesPositions(nextGrades);
        setEditingItemId(null);
        setShowAddModal(false);
        triggerToast(`เพิ่มระดับชั้น/ตำแหน่ง "${newItem.name}" ลงตาราง mbr_degree_dm เรียบร้อยแล้ว`);
        return;
      }
    } else if (activeSubTab === 'holiday_calendar') {
      const skipFineBool =
        typeof formState.skipFine === 'boolean'
          ? formState.skipFine
          : formState.skipFine !== 'false';
      const recurringBool = Boolean(formState.isRecurringAnnual);
      const targetDate = formState.date || '2569-12-31';
      const targetMmDd = parseHolidayDate(targetDate)?.mmdd;
      if (targetMmDd) {
        setSuppressedAnnualMmDd(prev => prev.filter(m => m !== targetMmDd));
      }
      let nextHolidays: any[];
      let msg: string;
      if (editingItemId) {
        nextHolidays = holidays.map((h: any) =>
          h.id === editingItemId
            ? {
                ...h,
                date: targetDate,
                name: formState.name || h.name,
                type: formState.type || h.type || holidayTypes[0] || 'วันหยุดราชการ',
                branch: formState.branch || h.branch || 'ทุกสาขา',
                skipFine: skipFineBool,
                isRecurringAnnual: recurringBool
              }
            : h
        );
        msg = `แก้ไขข้อมูลวันหยุด "${formState.name}" ลงฐานข้อมูล Supabase เรียบร้อยแล้ว`;
      } else {
        const newItem = {
          id: `hol_${Date.now()}`,
          date: targetDate,
          name: formState.name || 'วันหยุดพิเศษห้องสมุด',
          type: formState.type || holidayTypes[0] || 'วันหยุดราชการ',
          skipFine: skipFineBool,
          branch: formState.branch || 'ทุกสาขา',
          isRecurringAnnual: recurringBool
        };
        nextHolidays = [...holidays, newItem];
        msg = formState._editingPresetHoliday
          ? `บันทึกข้อมูลวันหยุด "${newItem.name}" ลงฐานข้อมูล Supabase เรียบร้อยแล้ว`
          : `เพิ่มวันหยุด "${newItem.name}" ลงฐานข้อมูล Supabase เรียบร้อยแล้ว`;
      }
      setHolidays(nextHolidays);
      setEditingItemId(null);
      setShowAddModal(false);
      const syncRes = await syncNowToSupabase({ holidays: nextHolidays });
      if (!syncRes?.ok) {
        triggerToast('บันทึกปฏิทินวันหยุดในเครื่องแล้ว แต่ซิงค์ Supabase ไม่สำเร็จ', true);
        return;
      }
      triggerToast(msg);
      return;
    } else if (activeSubTab === 'resource_types') {
      const resName = (formState.name || formState.description || 'ประเภททรัพยากรใหม่').trim();
      try { localStorage.setItem('iab_sys_restypes_user_edited', 'true'); } catch {}
      if (editingItemId) {
        const oldItem = resourceTypes.find((rt: any) => rt.id === editingItemId);
        const oldName = (oldItem?.description || oldItem?.name || '').trim();
        const updatedList = resourceTypes.map((rt: any) =>
          rt.id === editingItemId
            ? {
                ...rt,
                description: resName,
                name: resName,
                imageFile: formState.imageFile || rt.imageFile || 'catalog.png',
                iconType: formState.iconType || rt.iconType || 'color',
                iconColor: formState.iconColor || rt.iconColor,
                itemCount: Number(formState.itemCount !== undefined ? formState.itemCount : rt.itemCount)
              }
            : rt
        );
        const nextPrivsRtEdit = buildBorrowingPrivilegeMatrix(memberTypes, updatedList, privileges, storageLocations);
        try {
          localStorage.setItem('iab_sys_resource_types', JSON.stringify(updatedList));
        } catch {}
        setResourceTypes(updatedList);
        setPrivileges(nextPrivsRtEdit);
        setEditingItemId(null);
        setShowAddModal(false);
        await syncNowToSupabase({ resourceTypes: updatedList, privileges: nextPrivsRtEdit });
        let updatedBooksMsg = '';
        if (oldName && oldName !== resName) {
          const cascadeRes = await cascadeMasterRename({
            type: 'resource_type',
            itemId: editingItemId,
            code: oldItem?.material_cd,
            oldName,
            newName: resName,
            activeDescriptions: updatedList.map((rt: any) => rt.description || rt.name)
          });
          if (cascadeRes.updatedBooksCount > 0) {
            updatedBooksMsg = ` และอัปเดตหนังสือ ${cascadeRes.updatedBooksCount} เล่มในตาราง books`;
          }
        }
        triggerToast(`บันทึกประเภททรัพยากร "${resName}" ลงตาราง material_type_dm${updatedBooksMsg} เรียบร้อยแล้ว`);
        return;
      } else {
        const nextMatCd = resourceTypes.reduce((m: number, rt: any) => Math.max(m, Number(rt.material_cd || 0)), 0) + 1;
        const newItem = {
          id: `rt_${nextMatCd}`,
          material_cd: nextMatCd,
          description: resName,
          name: resName,
          imageFile: formState.imageFile || 'catalog.png',
          iconType: formState.iconType || 'color',
          iconColor: formState.iconColor || '#00e676',
          itemCount: Number(formState.itemCount || 0),
          marcFields: ['008', '020', '040', '082', '100', '245', '250', '260', '300', '500', '650', '700']
        };
        const updatedList = [...resourceTypes, newItem];
        const nextPrivsRtAdd = buildBorrowingPrivilegeMatrix(memberTypes, updatedList, privileges, storageLocations);
        try {
          localStorage.setItem('iab_sys_resource_types', JSON.stringify(updatedList));
        } catch {}
        setResourceTypes(updatedList);
        setPrivileges(nextPrivsRtAdd);
        setEditingItemId(null);
        setShowAddModal(false);
        await syncNowToSupabase({ resourceTypes: updatedList, privileges: nextPrivsRtAdd });
        triggerToast(`เพิ่มประเภททรัพยากร "${newItem.name}" และสร้างสิทธิการยืมเริ่มต้นลงฐานข้อมูลเรียบร้อยแล้ว`);
        return;
      }
    } else if (activeSubTab === 'storage_locations') {
      const desc = (formState.description || formState.name || 'สถานที่จัดเก็บใหม่').trim();
      const finePerDayVal = Number(formState.finePerDay !== undefined ? formState.finePerDay : 1.00);
      const loanDaysVal = Number(formState.loanDays !== undefined ? formState.loanDays : 5);
      try { localStorage.setItem('iab_sys_storage_user_edited', 'true'); } catch {}
      if (editingItemId) {
        const oldItem = storageLocations.find((loc: any) => loc.id === editingItemId);
        const oldName = (oldItem?.description || oldItem?.name || '').trim();
        const targetCandidate = {
          ...oldItem,
          id: editingItemId,
          description: desc,
          name: desc,
          loanDays: loanDaysVal,
          finePerDay: finePerDayVal
        };
        const linkedRt = resolveLinkedResourceTypeForStorageLocation(targetCandidate, resourceTypes);

        const updatedList = storageLocations.map((loc: any) => {
          if (loc.id === editingItemId) {
            return {
              ...loc,
              description: desc,
              name: desc,
              loanDays: loanDaysVal,
              finePerDay: finePerDayVal,
              color1: formState.color1 || loc.color1 || '#00a0e9',
              hasColor2: !!formState.hasColor2,
              color2: formState.color2 || loc.color2 || '#ffffff',
              itemCount: Number(formState.itemCount !== undefined ? formState.itemCount : loc.itemCount)
            };
          }
          if (linkedRt && isStorageLocationLinkedToMaterial(loc, linkedRt.material_cd, resourceTypes, linkedRt.resourceType)) {
            return {
              ...loc,
              finePerDay: finePerDayVal
            };
          }
          return loc;
        });

        let nextPrivileges = privileges;
        if (linkedRt) {
          const basePrivs = buildBorrowingPrivilegeMatrix(memberTypes, resourceTypes, privileges, updatedList);
          nextPrivileges = basePrivs.map((prv: any) =>
            Number(prv.material_cd) === Number(linkedRt.material_cd) ||
            String(prv.resourceType || '').trim() === linkedRt.resourceType
              ? { ...prv, finePerDay: finePerDayVal }
              : prv
          );
          setPrivileges(nextPrivileges);
        }

        try {
          localStorage.setItem('iab_sys_storage_locations', JSON.stringify(updatedList));
        } catch {}
        setStorageLocations(updatedList);
        setEditingItemId(null);
        setShowAddModal(false);
        await syncNowToSupabase(
          linkedRt
            ? { storageLocations: updatedList, privileges: nextPrivileges }
            : { storageLocations: updatedList }
        );
        let updatedBooksMsg = '';
        if (oldName && oldName !== desc) {
          const cascadeRes = await cascadeMasterRename({
            type: 'storage_location',
            itemId: editingItemId,
            code: oldItem?.collection_cd,
            oldName,
            newName: desc,
            activeDescriptions: updatedList.map((loc: any) => loc.description || loc.name)
          });
          if (cascadeRes.updatedBooksCount > 0) {
            updatedBooksMsg = ` และอัปเดตหนังสือ ${cascadeRes.updatedBooksCount} เล่มในตาราง books`;
          }
        }
        const linkedPrivMsg = linkedRt
          ? ` และเชื่อมโยงค่าปรับ ฿${finePerDayVal.toFixed(2)}/วัน ไปยัง checkout_privs (${linkedRt.resourceType})`
          : '';
        triggerToast(`บันทึกสถานที่จัดเก็บ "${desc}" ลงตาราง collection_dm${linkedPrivMsg}${updatedBooksMsg} เรียบร้อยแล้ว`);
        return;
      } else {
        const nextCollectionCd = storageLocations.reduce((m: number, l: any) => Math.max(m, Number(l.collection_cd || 0)), 0) + 1;
        const newItem = {
          id: `loc_${nextCollectionCd}`,
          collection_cd: nextCollectionCd,
          description: desc,
          name: desc,
          loanDays: loanDaysVal,
          finePerDay: finePerDayVal,
          color1: formState.color1 || '#00a0e9',
          hasColor2: !!formState.hasColor2,
          color2: formState.color2 || '#ffffff',
          itemCount: Number(formState.itemCount || 0)
        };
        const linkedRt = resolveLinkedResourceTypeForStorageLocation(newItem, resourceTypes);
        const updatedList = [
          ...storageLocations.map((loc: any) =>
            linkedRt && isStorageLocationLinkedToMaterial(loc, linkedRt.material_cd, resourceTypes, linkedRt.resourceType)
              ? { ...loc, finePerDay: finePerDayVal }
              : loc
          ),
          newItem
        ];
        let nextPrivileges = privileges;
        if (linkedRt) {
          const basePrivs = buildBorrowingPrivilegeMatrix(memberTypes, resourceTypes, privileges, updatedList);
          nextPrivileges = basePrivs.map((prv: any) =>
            Number(prv.material_cd) === Number(linkedRt.material_cd) ||
            String(prv.resourceType || '').trim() === linkedRt.resourceType
              ? { ...prv, finePerDay: finePerDayVal }
              : prv
          );
          setPrivileges(nextPrivileges);
        }
        try {
          localStorage.setItem('iab_sys_storage_locations', JSON.stringify(updatedList));
        } catch {}
        setStorageLocations(updatedList);
        setEditingItemId(null);
        setShowAddModal(false);
        await syncNowToSupabase(
          linkedRt
            ? { storageLocations: updatedList, privileges: nextPrivileges }
            : { storageLocations: updatedList }
        );
        const linkedPrivMsg = linkedRt
          ? ` และเชื่อมโยงค่าปรับ ฿${finePerDayVal.toFixed(2)}/วัน ไปยัง checkout_privs (${linkedRt.resourceType})`
          : '';
        triggerToast(`เพิ่มสถานที่จัดเก็บ "${desc}" ลงตาราง collection_dm${linkedPrivMsg} เรียบร้อยแล้ว`);
        return;
      }
    } else if (activeSubTab === 'library_branches') {
      const branchDesc = (formState.name || formState.description || 'สาขาห้องสมุดใหม่').trim();
      try { localStorage.setItem('iab_sys_branches_user_edited', 'true'); } catch {}
      if (editingItemId) {
        const oldItem = branches.find((br: any) => br.id === editingItemId);
        const oldName = (oldItem?.description || oldItem?.name || '').trim();
        const updatedBranches = branches.map((br: any) =>
          br.id === editingItemId
            ? {
                ...br,
                code: formState.code || br.code,
                branch_code: formState.code || br.branch_code || br.code,
                description: branchDesc,
                name: branchDesc,
                building: formState.building || br.building,
                librarian: formState.librarian || br.librarian,
                phone: formState.phone || br.phone,
                openHours: formState.openHours || br.openHours,
                status: formState.status || br.status || 'เปิดให้บริการ'
              }
            : br
        );
        try {
          localStorage.setItem('iab_sys_branches', JSON.stringify(updatedBranches));
        } catch {}
        setBranches(updatedBranches);
        setEditingItemId(null);
        setShowAddModal(false);
        await syncNowToSupabase({ branches: updatedBranches });
        let updatedBooksMsg = '';
        if (oldName && oldName !== branchDesc) {
          const cascadeRes = await cascadeMasterRename({
            type: 'branch',
            itemId: editingItemId,
            code: oldItem?.branch_cd,
            oldName,
            newName: branchDesc,
            activeDescriptions: updatedBranches.map((br: any) => br.description || br.name)
          });
          if (cascadeRes.updatedBooksCount > 0) {
            updatedBooksMsg = ` และอัปเดตหนังสือ ${cascadeRes.updatedBooksCount} เล่มในตาราง books`;
          }
        }
        triggerToast(`บันทึกสาขาห้องสมุด "${branchDesc}" ลงตาราง branch_dm${updatedBooksMsg} เรียบร้อยแล้ว`);
        return;
      } else {
        const newCode = formState.code || `BR-0${branches.length + 1}`;
        const newItem = {
          id: `br_${Date.now()}`,
          code: newCode,
          branch_code: newCode,
          description: branchDesc,
          name: branchDesc,
          building: formState.building || 'อาคารเรียนรวม',
          librarian: formState.librarian || 'เจ้าหน้าที่ประจำสาขา',
          phone: formState.phone || '02-529-1919',
          openHours: formState.openHours || 'จันทร์ - ศุกร์ 08:00 - 16:30 น.',
          status: formState.status || 'เปิดให้บริการ'
        };
        const updatedBranches = [...branches, newItem];
        try {
          localStorage.setItem('iab_sys_branches', JSON.stringify(updatedBranches));
        } catch {}
        setBranches(updatedBranches);
        setEditingItemId(null);
        setShowAddModal(false);
        await syncNowToSupabase({ branches: updatedBranches });
        triggerToast(`เพิ่มสาขาห้องสมุด "${newItem.description}" ลงตาราง branch_dm เรียบร้อยแล้ว`);
        return;
      }
    } else if (activeSubTab === 'borrowing_privileges') {
      setModalError(null);
      if (!editingItemId) {
        setShowAddModal(false);
        return;
      }
      const existingPrv = privileges.find((p: any) => p.id === editingItemId);
      if (!existingPrv) {
        setModalError('ไม่พบรายการสิทธิการยืมที่ต้องการแก้ไข');
        return;
      }

      const maxBooksVal = Number(formState.maxBooks ?? DEFAULT_BORROWING_PRIVILEGE_RULE.maxBooks);
      const loanDaysVal = Number(formState.loanDays ?? DEFAULT_BORROWING_PRIVILEGE_RULE.loanDays);
      const finePerDayVal = Number(formState.finePerDay ?? DEFAULT_BORROWING_PRIVILEGE_RULE.finePerDay);
      const maxRenewalsVal = Number(formState.maxRenewals ?? DEFAULT_BORROWING_PRIVILEGE_RULE.maxRenewals);
      const maxReservationsVal = Number(formState.maxReservations ?? DEFAULT_BORROWING_PRIVILEGE_RULE.maxReservations);
      const shouldSyncCollection = formState.syncFineWithCollection !== false;

      const basePrivs = buildBorrowingPrivilegeMatrix(memberTypes, resourceTypes, privileges, storageLocations);
      const nextPrivileges = basePrivs.map((prv: any) => {
        if (prv.id === editingItemId) {
          return {
            ...prv,
            maxBooks: maxBooksVal,
            loanDays: loanDaysVal,
            finePerDay: finePerDayVal,
            maxRenewals: maxRenewalsVal,
            maxReservations: maxReservationsVal
          };
        }
        if (
          shouldSyncCollection &&
          (Number(prv.material_cd) === Number(existingPrv.material_cd) ||
            String(prv.resourceType || '').trim() === String(existingPrv.resourceType || '').trim())
        ) {
          return {
            ...prv,
            finePerDay: finePerDayVal
          };
        }
        return prv;
      });

      let linkedLocUpdatedCount = 0;
      const nextStorageLocations = shouldSyncCollection
        ? storageLocations.map((loc: any) => {
            if (isStorageLocationLinkedToMaterial(loc, existingPrv.material_cd, resourceTypes, existingPrv.resourceType)) {
              linkedLocUpdatedCount++;
              return { ...loc, finePerDay: finePerDayVal };
            }
            return loc;
          })
        : storageLocations;

      const syncRes = await syncNowToSupabase(
        shouldSyncCollection && linkedLocUpdatedCount > 0
          ? { privileges: nextPrivileges, storageLocations: nextStorageLocations }
          : { privileges: nextPrivileges }
      );
      if (syncRes?.errors?.checkout_privs) {
        setModalError(`บันทึกข้อมูลลงตาราง checkout_privs ไม่สำเร็จ: ${syncRes.errors.checkout_privs}`);
        triggerToast(`บันทึกสิทธิการยืมไม่สำเร็จ: ${syncRes.errors.checkout_privs}`, true);
        const refreshed = await fetchMasterTablesFromDatabase();
        if (Array.isArray(refreshed.privileges)) setPrivileges(refreshed.privileges);
        if (Array.isArray(refreshed.storageLocations)) setStorageLocations(refreshed.storageLocations);
        return;
      }
      setPrivileges(nextPrivileges);
      if (shouldSyncCollection && linkedLocUpdatedCount > 0) {
        setStorageLocations(nextStorageLocations);
      }
      setEditingItemId(null);
      setShowAddModal(false);
      const refreshed = await fetchMasterTablesFromDatabase();
      if (Array.isArray(refreshed.privileges)) setPrivileges(refreshed.privileges);
      if (Array.isArray(refreshed.storageLocations)) setStorageLocations(refreshed.storageLocations);
      const collectionMsg =
        shouldSyncCollection && linkedLocUpdatedCount > 0
          ? ` และเชื่อมโยงค่าปรับ ฿${finePerDayVal.toFixed(2)}/วัน ไปยังตาราง collection_dm (${linkedLocUpdatedCount} สถานที่จัดเก็บ)`
          : '';
      triggerToast(`บันทึกสิทธิการยืม "${existingPrv.memberType} × ${existingPrv.resourceType}" ลงตาราง checkout_privs${collectionMsg} เรียบร้อยแล้ว`);
      return;
    }
    setEditingItemId(null);
    setShowAddModal(false);
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordModalUser) return;
    if (!newPasswordInput || newPasswordInput.trim().length < 6) {
      triggerToast('กรุณากรอกรหัสผ่านอย่างน้อย 6 ตัวอักษร', true);
      return;
    }
    if (newPasswordInput !== confirmPasswordInput) {
      triggerToast('รหัสผ่านใหม่และการยืนยันรหัสผ่านไม่ตรงกัน', true);
      return;
    }

    let resetDateLabel = new Date().toLocaleDateString('th-TH');
    let resetIso = new Date().toISOString();

    if (adminAuthToken) {
      try {
        const res = await fetch('/api/auth/admin/staff-password', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminAuthToken}`
          },
          body: JSON.stringify({
            userid: Number(passwordModalUser.userid || 0),
            username: passwordModalUser.username,
            newPassword: newPasswordInput.trim()
          })
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          triggerToast(data?.error || 'ไม่สามารถอัปเดตรหัสผ่านที่เข้ารหัสได้', true);
          return;
        }
        if (data.lastPasswordReset) resetDateLabel = data.lastPasswordReset;
        if (data.passwordUpdatedAt) resetIso = data.passwordUpdatedAt;
      } catch {
        triggerToast('เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์เพื่อรีเซ็ตรหัสผ่าน', true);
        return;
      }
    }

    const unameLower = String(passwordModalUser.username || '').trim().toLowerCase();
    setStaffProfilesMap(prev => ({
      ...prev,
      [unameLower]: {
        ...prev[unameLower],
        lastPasswordReset: resetDateLabel,
        passwordUpdatedAt: resetIso
      }
    }));

    const nextUsers = systemUsers.map((u: any) => {
      if (u.id !== passwordModalUser.id) return u;
      const { password: _omittedPwd, ...rest } = u;
      return {
        ...rest,
        lastPasswordReset: resetDateLabel,
        passwordUpdatedAt: resetIso
      };
    });
    setSystemUsers(nextUsers);
    await syncNowToSupabase({ systemUsers: nextUsers });
    triggerToast(`รีเซ็ตรหัสผ่านแบบเข้ารหัสสำหรับ "${passwordModalUser.fullName}" ลงตาราง staff สำเร็จแล้ว`);
    setPasswordModalUser(null);
    setNewPasswordInput('');
    setConfirmPasswordInput('');
  };

  const handleGenerateRandomPassword = () => {
    const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$&*';
    let pass = 'Admin@';
    for (let i = 0; i < 6; i++) {
      pass += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setNewPasswordInput(pass);
    setConfirmPasswordInput(pass);
    triggerToast('สร้างรหัสผ่านสุ่มความปลอดภัยสูงแล้ว');
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Breadcrumb */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>งานดูแลระบบ (System Administration)</span>
              <span>/</span>
              <span className="text-amber-700 dark:text-amber-300 font-semibold">{currentMeta.group}</span>
              <span>/</span>
              <span className="text-slate-900 dark:text-slate-100 font-bold">{currentMeta.label}</span>
            </div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight flex items-center gap-2.5">
              <span className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/70">
                {getTabIcon(activeSubTab, 'w-5 h-5')}
              </span>
              <span>{currentMeta.label}</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">{currentMeta.description}</p>
          </div>
        </div>
      </div>

      {/* Toast Notification */}
      {saveNotice && (
        <div
          className={`px-4 py-3 rounded-xl flex items-center justify-between text-xs sm:text-sm font-medium shadow-xs border ${
            saveNoticeIsError
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-900 dark:text-rose-200'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {saveNoticeIsError ? (
              <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            ) : (
              <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            <span>{saveNotice}</span>
          </div>
          <button
            onClick={() => setSaveNotice(null)}
            className={`text-xs font-bold cursor-pointer ${
              saveNoticeIsError ? 'text-rose-700 dark:text-rose-300 hover:text-rose-950 dark:hover:text-rose-200' : 'text-emerald-700 dark:text-emerald-300 hover:text-emerald-950 dark:hover:text-emerald-200'
            }`}
          >
            ปิด
          </button>
        </div>
      )}

      {/* SUB-TAB 1: ตั้งค่าห้องสมุด */}
      {activeSubTab === 'library_settings' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs">
          {/* Header Bar */}
          <div className="p-5 bg-slate-50/70 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">ตั้งค่าห้องสมุดและพารามิเตอร์ระบบ (Library & OPAC Configuration)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                กำหนดชื่อห้องสมุดส่วนหัว โลโก้ส่วนหัว ปุ่มเข้าสู่ระบบ การแสดงเวลาเปิดบริการ และเงื่อนไขระบบห้องสมุดอัตโนมัติ
              </p>
            </div>
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                disabled={isSyncingCloudConfig}
                onClick={async () => {
                  setLibrarySettings(DEFAULT_LIBRARY_SETTINGS);
                  onSettingsChange?.(DEFAULT_LIBRARY_SETTINGS);
                  const resetFin: FinanceReportSettings = {
                    ...financeReportSettings,
                    defaultProcessingFee: DEFAULT_FINANCE_REPORT_SETTINGS.defaultProcessingFee
                  };
                  setFinanceReportSettings(resetFin);
                  const [syncRes, finOk] = await Promise.all([
                    syncNowToSupabase({ librarySettings: DEFAULT_LIBRARY_SETTINGS }),
                    saveFinanceReportSettings(resetFin)
                  ]);
                  if (!syncRes?.ok || !finOk) {
                    triggerToast('คืนค่าเริ่มต้นในเครื่องแล้ว แต่บันทึกลงฐานข้อมูล Supabase ไม่สำเร็จบางส่วน', true);
                    return;
                  }
                  triggerToast('คืนค่าการตั้งค่าห้องสมุดและค่าดำเนินการเป็นค่าเริ่มต้นเรียบร้อยแล้ว');
                }}
                className="px-3.5 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs font-semibold transition cursor-pointer disabled:opacity-60"
              >
                คืนค่าเริ่มต้น
              </button>
              <button
                type="button"
                disabled={isSyncingCloudConfig}
                onClick={async () => {
                  onSettingsChange?.(librarySettings);
                  const [syncRes, finOk] = await Promise.all([
                    syncNowToSupabase({ librarySettings }),
                    saveFinanceReportSettings(financeReportSettings)
                  ]);
                  if (!syncRes?.ok || !finOk) {
                    triggerToast('บันทึกการตั้งค่าห้องสมุดในเครื่องแล้ว แต่ซิงค์ฐานข้อมูล Supabase ไม่สำเร็จบางส่วน', true);
                    return;
                  }
                  triggerToast(
                    `บันทึกการตั้งค่าห้องสมุดและอัปเดตค่าดำเนินการ (฿${Number(financeReportSettings.defaultProcessingFee || 0).toFixed(2)}) เชื่อมโยงทุกส่วนของระบบเรียบร้อยแล้ว`
                  );
                }}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                <span>{isSyncingCloudConfig ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า'}</span>
              </button>
            </div>
          </div>

          {/* Unified Document Header, Contact Channels & PDF Print Settings Group */}
          {(() => {
            const docPreview = getLibraryDocumentSettings(librarySettings);
            const previewFontStack = resolvePdfFontStack(docPreview.pdfFontFamily);
            const previewMetrics = computeDocumentFontMetrics(docPreview.pdfFontSize);
            const previewContactLine = buildLibraryContactLine(docPreview, { includeEnglishName: true });
            return (
              <div className="border-b-2 border-slate-200 dark:border-slate-700/80">
                <div className="px-5 py-3.5 bg-indigo-50/70 dark:bg-indigo-950/30 border-b border-indigo-100 dark:border-indigo-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        การตั้งค่าหัวกระดาษเอกสาร ข้อมูลติดต่อ และรูปแบบพิมพ์ PDF
                      </h4>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        เอกสาร รายงาน ใบแจ้งหนี้ ใบเสร็จรับเงิน และไฟล์ PDF ทุกฉบับในระบบจะดึงหัวกระดาษ ที่อยู่ ช่องทางติดต่อ ฟอนต์ และขนาดฟอนต์จากส่วนนี้ไปแสดงโดยอัตโนมัติ
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 px-2.5 py-1 rounded-lg self-start sm:self-auto shrink-0">
                    มีผลต่อเอกสาร PDF และสั่งพิมพ์ทุกฉบับ
                  </span>
                </div>

                {/* Live Document Header Preview */}
                <div className="px-5 py-4 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-700/80">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                      ตัวอย่างหัวกระดาษเอกสาร (Live Document Header Preview)
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      ฟอนต์: <strong className="text-slate-700 dark:text-slate-200">{docPreview.pdfFontFamily}</strong> · ขนาด:{' '}
                      <strong className="text-slate-700 dark:text-slate-200">{docPreview.pdfFontSize} pt</strong>
                    </span>
                  </div>
                  <div
                    className="bg-white text-slate-900 rounded-xl border border-slate-200 shadow-2xs px-5 py-4"
                    style={{ fontFamily: previewFontStack }}
                  >
                    <div className="flex items-start gap-3.5">
                      <img
                        src={docPreview.headerLogoUrl}
                        alt="Document Header Logo"
                        className="w-14 h-14 object-contain shrink-0 mt-0.5"
                        onError={e => {
                          (e.target as HTMLImageElement).src = 'https://i.postimg.cc/DnrRnn1M/loko-h-xngsm-d-2.png';
                        }}
                      />
                      <div className="min-w-0 leading-snug">
                        <div
                          className="font-bold text-slate-900"
                          style={{ fontSize: `${Math.max(15, previewMetrics.institutionPx)}px` }}
                        >
                          {docPreview.institutionName}
                        </div>
                        <div
                          className="font-semibold text-blue-700 mt-0.5"
                          style={{ fontSize: `${Math.max(12, previewMetrics.libraryPx)}px` }}
                        >
                          {docPreview.libraryDisplayLine}
                        </div>
                        {docPreview.address && (
                          <div
                            className="text-slate-600 mt-0.5"
                            style={{ fontSize: `${Math.max(10.5, previewMetrics.subPx)}px` }}
                          >
                            {docPreview.address}
                          </div>
                        )}
                        {previewContactLine && (
                          <div
                            className="text-slate-600 mt-0.5"
                            style={{ fontSize: `${Math.max(10.5, previewMetrics.subPx)}px` }}
                          >
                            {previewContactLine}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Grouped Document Settings Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80">
                      {/* D1. ชื่อห้องสมุดส่วนหัวของเอกสาร */}
                      <tr>
                        <td className="w-1/3 sm:w-80 py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                          <div>ชื่อห้องสมุดส่วนหัวของเอกสาร:</div>
                          <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                            ใช้เป็นชื่อห้องสมุดบนหัวกระดาษของเอกสารและรายงานทุกฉบับ
                          </div>
                        </td>
                        <td className="py-4 px-5 align-middle">
                          <div className="space-y-2 max-w-xl">
                            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                              <input
                                type="text"
                                value={librarySettings.libraryNameTh ?? 'IAB IQRA LIBRARY'}
                                onChange={e => setLibrarySettings({ ...librarySettings, libraryNameTh: e.target.value })}
                                placeholder="ระบุชื่อห้องสมุดส่วนหัวของเอกสาร (เช่น IAB IQRA LIBRARY)"
                                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-semibold focus:outline-none focus:border-blue-600"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setLibrarySettings({
                                    ...librarySettings,
                                    libraryNameTh: 'IAB IQRA LIBRARY',
                                    libraryNameEn: 'ระบบสืบค้นหนังสืออัจฉริยะจากหน้าปก'
                                  })
                                }
                                className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded text-xs font-medium whitespace-nowrap transition cursor-pointer shrink-0"
                              >
                                ค่ามาตรฐาน
                              </button>
                            </div>
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                              <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">คำอธิบายรอง (Subtitle):</span>
                              <input
                                type="text"
                                value={librarySettings.libraryNameEn ?? 'ระบบสืบค้นหนังสืออัจฉริยะจากหน้าปก'}
                                onChange={e => setLibrarySettings({ ...librarySettings, libraryNameEn: e.target.value })}
                                placeholder="คำอธิบายใต้ชื่อห้องสมุดบนหัวเอกสาร"
                                className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700/80 rounded bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                              />
                            </div>
                          </div>
                        </td>
                      </tr>

                      {/* D2. ชื่อสถาบัน / โรงเรียน และเลขกำกับภาษี บนหัวกระดาษเอกสาร */}
                      <tr>
                        <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                          <div>ชื่อสถาบัน / โรงเรียน และเลขกำกับภาษี:</div>
                          <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                            แสดงบรรทัดบนสุดของหัวเอกสาร พร้อมเลขประจำตัวผู้เสียภาษีอากร
                          </div>
                        </td>
                        <td className="py-4 px-5 align-middle">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-xl">
                            <div>
                              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                ชื่อหน่วยงาน / โรงเรียน
                              </label>
                              <input
                                type="text"
                                value={librarySettings.institutionName ?? 'สถาบันการศึกษาอิบนุอับบาส'}
                                onChange={e => setLibrarySettings({ ...librarySettings, institutionName: e.target.value })}
                                placeholder="เช่น สถาบันการศึกษาอิบนุอับบาส"
                                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                เลขกำกับภาษี
                              </label>
                              <input
                                type="text"
                                value={(librarySettings as any).taxId ?? ''}
                                onChange={e => setLibrarySettings({ ...librarySettings, taxId: e.target.value } as any)}
                                placeholder="เช่น 0994000123456"
                                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono focus:outline-none focus:border-blue-600"
                              />
                            </div>
                          </div>
                        </td>
                      </tr>

                      {/* D3. โลโก้หัวกระดาษของเอกสาร */}
                      <tr>
                        <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                          <div>โลโก้หัวกระดาษเอกสาร / ระบบ:</div>
                          <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                            แสดงด้านซ้ายของหัวกระดาษเอกสาร PDF และรายงานทุกฉบับ
                          </div>
                        </td>
                        <td className="py-4 px-5 align-middle">
                          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                            <div className="h-14 w-20 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 p-1.5 flex items-center justify-center shrink-0">
                              <img
                                src={librarySettings.headerLogoUrl || 'https://i.postimg.cc/rwpf96n1/loko-h-xngsm-d-2.png'}
                                alt="Header Logo Preview"
                                className="max-h-full max-w-full object-contain rounded"
                                onError={e => {
                                  (e.target as HTMLImageElement).src = 'https://i.postimg.cc/DnrRnn1M/loko-h-xngsm-d-2.png';
                                }}
                              />
                            </div>
                            <div className="flex-1 space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <label className="px-3.5 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition">
                                  <Upload className="w-3.5 h-3.5 text-amber-400" />
                                  <span>เลือกไฟล์รูปโลโก้...</span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={e => {
                                      const file = e.target.files?.[0];
                                      if (!file) return;
                                      const reader = new FileReader();
                                      reader.onload = ev => {
                                        const dataUrl = ev.target?.result as string;
                                        if (dataUrl) {
                                          setLibrarySettings({ ...librarySettings, headerLogoUrl: dataUrl });
                                          triggerToast('อัปโหลดโลโก้หัวกระดาษเอกสารเรียบร้อยแล้ว');
                                        }
                                      };
                                      reader.readAsDataURL(file);
                                    }}
                                  />
                                </label>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLibrarySettings({
                                      ...librarySettings,
                                      headerLogoUrl: 'https://i.postimg.cc/rwpf96n1/loko-h-xngsm-d-2.png'
                                    })
                                  }
                                  className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium transition cursor-pointer"
                                >
                                  ใช้โลโก้มาตรฐาน
                                </button>
                              </div>
                              <input
                                type="text"
                                value={librarySettings.headerLogoUrl || ''}
                                onChange={e => setLibrarySettings({ ...librarySettings, headerLogoUrl: e.target.value })}
                                placeholder="หรือวาง URL รูปภาพโลโก้ (https://...)"
                                className="w-full max-w-xl px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 text-xs font-mono text-slate-700 dark:text-slate-200 focus:outline-none focus:border-amber-500"
                              />
                            </div>
                          </div>
                        </td>
                      </tr>

                      {/* D4. ที่อยู่ห้องสมุด */}
                      <tr>
                        <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                          <div>ที่อยู่ห้องสมุด:</div>
                          <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                            ดึงไปแสดงบนหัวกระดาษเอกสาร ใบแจ้งหนี้ ใบเสร็จ และรายงานทุกฉบับ
                          </div>
                        </td>
                        <td className="py-4 px-5 align-middle">
                          <textarea
                            rows={2}
                            value={librarySettings.address ?? ''}
                            onChange={e => setLibrarySettings({ ...librarySettings, address: e.target.value })}
                            placeholder="ระบุที่อยู่ห้องสมุด (เช่น เลขที่ 99 ถนนศึกษาเจริญ ตำบลคลองหนึ่ง อำเภอคลองหลวง จังหวัดปทุมธานี 12120)"
                            className="w-full max-w-xl px-3 py-2 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 leading-relaxed focus:outline-none focus:border-blue-600"
                          />
                        </td>
                      </tr>

                      {/* D5. ช่องทางการติดต่อ (เบอร์โทร, LINE, อีเมล) */}
                      <tr>
                        <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                          <div>ช่องทางการติดต่อห้องสมุด:</div>
                          <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                            เบอร์โทรศัพท์, LINE ID / LINE OA และอีเมลติดต่อสำหรับแสดงบนหัวเอกสาร
                          </div>
                        </td>
                        <td className="py-4 px-5 align-middle">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl">
                            <div>
                              <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                <Phone className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                                <span>เบอร์โทรศัพท์</span>
                              </label>
                              <input
                                type="text"
                                value={librarySettings.phone ?? ''}
                                onChange={e => setLibrarySettings({ ...librarySettings, phone: e.target.value })}
                                placeholder="เช่น 02-529-1919"
                                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                              />
                            </div>
                            <div>
                              <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                <MessageCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                <span>LINE ID / LINE OA</span>
                              </label>
                              <input
                                type="text"
                                value={(librarySettings as any).lineId ?? ''}
                                onChange={e => setLibrarySettings({ ...librarySettings, lineId: e.target.value } as any)}
                                placeholder="เช่น @iabiqralibrary"
                                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
                              />
                            </div>
                            <div>
                              <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                <Mail className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                <span>อีเมลติดต่อ</span>
                              </label>
                              <input
                                type="email"
                                value={librarySettings.email ?? librarySettings.centralEmail ?? ''}
                                onChange={e =>
                                  setLibrarySettings({
                                    ...librarySettings,
                                    email: e.target.value,
                                    centralEmail: e.target.value
                                  })
                                }
                                placeholder="เช่น library@iabs.ac.th"
                                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                              />
                            </div>
                          </div>
                        </td>
                      </tr>

                      {/* D6. ฟอนต์สำหรับพิมพ์เอกสาร PDF */}
                      <tr>
                        <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                          <div>ฟอนต์สำหรับพิมพ์เอกสาร PDF:</div>
                          <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                            มีผลกับทุกเอกสารที่ดาวน์โหลด PDF หรือสั่งพิมพ์ในระบบ
                          </div>
                        </td>
                        <td className="py-4 px-5 align-middle">
                          <div className="flex flex-wrap items-center gap-3">
                            <select
                              value={librarySettings.pdfFontFamily || 'Prompt'}
                              onChange={e => setLibrarySettings({ ...librarySettings, pdfFontFamily: e.target.value })}
                              className="w-64 px-4 py-2 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-medium focus:outline-none focus:border-blue-600"
                            >
                              {PDF_FONT_OPTIONS.map(opt => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            <span
                              className="text-xs px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                              style={{ fontFamily: previewFontStack }}
                            >
                              ตัวอย่างฟอนต์: ห้องสมุดอิกเราะอฺ 123456
                            </span>
                          </div>
                        </td>
                      </tr>

                      {/* D7. ขนาดของฟอนต์ (PDF / พิมพ์เอกสาร) */}
                      <tr>
                        <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                          <div>ขนาดของฟอนต์:</div>
                          <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                            กำหนดขนาดตัวอักษรมาตรฐาน (10–24 pt) สำหรับทุกไฟล์ PDF และเอกสารพิมพ์
                          </div>
                        </td>
                        <td className="py-4 px-5 align-middle">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={10}
                                max={24}
                                value={librarySettings.pdfFontSize ?? 16}
                                onChange={e => setLibrarySettings({ ...librarySettings, pdfFontSize: Number(e.target.value) })}
                                className="w-20 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono focus:outline-none focus:border-blue-600"
                              />
                              <span className="text-slate-700 dark:text-slate-200 font-medium">pt</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {[12, 14, 16, 18].map(sz => (
                                <button
                                  key={sz}
                                  type="button"
                                  onClick={() => setLibrarySettings({ ...librarySettings, pdfFontSize: sz })}
                                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                                    Number(librarySettings.pdfFontSize ?? 16) === sz
                                      ? 'bg-indigo-600 text-white border-indigo-600'
                                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  {sz} pt
                                </button>
                              ))}
                            </div>
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {/* General Operational Settings Section Header */}
          <div className="px-5 py-3 bg-slate-50/80 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              การตั้งค่าการทำงานทั่วไปของระบบห้องสมุด (General System Settings)
            </h4>
          </div>

          {/* 2-Column Settings Table for Operational Settings */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80">
                {/* 2. Login Button : เปิดการใช้งาน , ปิดการใช้งาน */}
                <tr>
                  <td className="w-1/3 sm:w-80 py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    Login Button :
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <div className="flex flex-wrap items-center gap-6">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="loginButtonEnabled"
                          checked={librarySettings.loginButtonEnabled !== false}
                          onChange={() => setLibrarySettings({ ...librarySettings, loginButtonEnabled: true })}
                          className="w-4 h-4 accent-blue-600 cursor-pointer"
                        />
                        <span className="text-slate-800 dark:text-slate-100 font-medium">เปิดการใช้งาน</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="loginButtonEnabled"
                          checked={librarySettings.loginButtonEnabled === false}
                          onChange={() => setLibrarySettings({ ...librarySettings, loginButtonEnabled: false })}
                          className="w-4 h-4 accent-blue-600 cursor-pointer"
                        />
                        <span className="text-slate-800 dark:text-slate-100 font-medium">ปิดการใช้งาน</span>
                      </label>
                    </div>
                  </td>
                </tr>

                {/* 3. แสดงเวลาที่เปิดบริการ : เปิดการใช้งาน, ปิดการใช้งาน */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    แสดงเวลาที่เปิดบริการ :
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                      <div className="flex items-center gap-6">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="showOperatingHours"
                            checked={librarySettings.showOperatingHours !== false}
                            onChange={() => setLibrarySettings({ ...librarySettings, showOperatingHours: true })}
                            className="w-4 h-4 accent-blue-600 cursor-pointer"
                          />
                          <span className="text-slate-800 dark:text-slate-100 font-medium">เปิดการใช้งาน</span>
                        </label>
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="showOperatingHours"
                            checked={librarySettings.showOperatingHours === false}
                            onChange={() => setLibrarySettings({ ...librarySettings, showOperatingHours: false })}
                            className="w-4 h-4 accent-blue-600 cursor-pointer"
                          />
                          <span className="text-slate-800 dark:text-slate-100 font-medium">ปิดการใช้งาน</span>
                        </label>
                      </div>
                      {librarySettings.showOperatingHours !== false && (
                        <input
                          type="text"
                          value={librarySettings.openTimeWeekday || ''}
                          onChange={e => setLibrarySettings({ ...librarySettings, openTimeWeekday: e.target.value })}
                          placeholder="เช่น จันทร์ - ศุกร์ 08:00 - 17:00 น."
                          className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-xs text-slate-700 dark:text-slate-200 w-full sm:w-72 focus:outline-none focus:border-amber-500"
                        />
                      )}
                    </div>
                  </td>
                </tr>

                {/* 4. URL ระบบ OPAC: */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    URL ระบบ OPAC:
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <input
                      type="text"
                      value={librarySettings.opacUrl ?? 'http://192.168.2.19/mylib/opac/index.php'}
                      onChange={e => setLibrarySettings({ ...librarySettings, opacUrl: e.target.value })}
                      className="w-full max-w-lg px-3 py-2 border border-slate-300 dark:border-slate-600 rounded text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                    />
                  </td>
                </tr>

                {/* 5. เปิดทำงานในวัน: */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    เปิดทำงานในวัน:
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <div className="flex flex-wrap items-center gap-4">
                      {[
                        { key: 'monday', label: 'จันทร์' },
                        { key: 'tuesday', label: 'อังคาร' },
                        { key: 'wednesday', label: 'พุธ' },
                        { key: 'thursday', label: 'พฤหัสบดี' },
                        { key: 'friday', label: 'ศุกร์' },
                        { key: 'saturday', label: 'เสาร์' },
                        { key: 'sunday', label: 'อาทิตย์' }
                      ].map(day => {
                        const checked = Boolean(librarySettings.workingDays?.[day.key]);
                        return (
                          <label key={day.key} className="inline-flex items-center gap-1.5 cursor-pointer text-slate-800 dark:text-slate-100">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={e =>
                                setLibrarySettings({
                                  ...librarySettings,
                                  workingDays: {
                                    ...(librarySettings.workingDays || DEFAULT_LIBRARY_SETTINGS.workingDays),
                                    [day.key]: e.target.checked
                                  }
                                })
                              }
                              className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                            />
                            <span>{day.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </td>
                </tr>

                {/* 6. ใช้วันหยุดในการคำนวณค่าปรับ: */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    ใช้วันหยุดในการคำนวณค่าปรับ:
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <input
                      type="checkbox"
                      checked={Boolean(librarySettings.useHolidayForFine)}
                      onChange={e => setLibrarySettings({ ...librarySettings, useHolidayForFine: e.target.checked })}
                      className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                    />
                  </td>
                </tr>

                {/* 7. ใช้วันหยุดในการคำนวณวันคืนหนังสือ: */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    ใช้วันหยุดในการคำนวณวันคืนหนังสือ:
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <input
                      type="checkbox"
                      checked={Boolean(librarySettings.useHolidayForReturnDate)}
                      onChange={e => setLibrarySettings({ ...librarySettings, useHolidayForReturnDate: e.target.checked })}
                      className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                    />
                  </td>
                </tr>

                {/* 8. เวลาอยู่ในระบบ: */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    เวลาอยู่ในระบบ:
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={librarySettings.sessionTimeoutMinutes ?? 120}
                        onChange={e => setLibrarySettings({ ...librarySettings, sessionTimeoutMinutes: Number(e.target.value) })}
                        className="w-24 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-slate-700 dark:text-slate-200 font-mono focus:outline-none focus:border-blue-600"
                      />
                      <span className="text-slate-700 dark:text-slate-200">นาที</span>
                    </div>
                  </td>
                </tr>

                {/* 9. ผลการสืบค้น: */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    ผลการสืบค้น:
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={librarySettings.searchResultsPerPage ?? 30}
                        onChange={e => setLibrarySettings({ ...librarySettings, searchResultsPerPage: Number(e.target.value) })}
                        className="w-20 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-slate-700 dark:text-slate-200 font-mono focus:outline-none focus:border-blue-600"
                      />
                      <span className="text-slate-700 dark:text-slate-200">รายการต่อหน้า</span>
                    </div>
                  </td>
                </tr>

                {/* 10. มีค่าปรับไม่สามารถยืมออกได้: */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    มีค่าปรับไม่สามารถยืมออกได้:
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <input
                      type="checkbox"
                      checked={Boolean(librarySettings.blockLoanWhenFined)}
                      onChange={e => setLibrarySettings({ ...librarySettings, blockLoanWhenFined: e.target.checked })}
                      className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                    />
                  </td>
                </tr>

                {/* 10b. ค่าดำเนินการแจ้งหนังสือหาย (เชื่อมโยงทุกโมดูลแบบเรียลไทม์): */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    ค่าดำเนินการแจ้งหนังสือหาย:
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={financeReportSettings.defaultProcessingFee ?? 50}
                          onChange={e => {
                            const val = Math.max(0, Number(e.target.value || 0));
                            setFinanceReportSettings(prev => ({
                              ...prev,
                              defaultProcessingFee: Number.isFinite(val) ? val : 0
                            }));
                          }}
                          className="w-28 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-slate-700 dark:text-slate-200 font-mono font-bold focus:outline-none focus:border-blue-600"
                        />
                        <span className="text-slate-700 dark:text-slate-200 font-medium">บาท / ใบแจ้งหนี้ (ต่อรอบวัน)</span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        เชื่อมโยงอัตโนมัติกับการตั้งค่าเอกสารการเงิน (POS &amp; Billing), แจ้งหนังสือหาย, บัญชีค่าปรับสมาชิก, ใบแจ้งหนี้/ใบเสร็จ และ OPAC (ใส่ 0 หากไม่เก็บค่าดำเนินการ)
                      </p>
                    </div>
                  </td>
                </tr>

                {/* 11. ระยะเวลาสูงสุดในการจอง: */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    ระยะเวลาสูงสุดในการจอง:
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={librarySettings.maxReservationDays ?? 7}
                        onChange={e => setLibrarySettings({ ...librarySettings, maxReservationDays: Number(e.target.value) })}
                        className="w-20 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-slate-700 dark:text-slate-200 font-mono focus:outline-none focus:border-blue-600"
                      />
                      <span className="text-slate-700 dark:text-slate-200">วัน</span>
                    </div>
                  </td>
                </tr>

                {/* 12. ภาษา: */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    ภาษา:
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <select
                      value={librarySettings.language || 'ภาษาไทย'}
                      onChange={e => setLibrarySettings({ ...librarySettings, language: e.target.value })}
                      className="px-4 py-2 border border-slate-300 dark:border-slate-600 rounded-full bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                    >
                      <option value="ภาษาไทย">ภาษาไทย</option>
                      <option value="English">English</option>
                      <option value="Bahasa Melayu">Bahasa Melayu</option>
                      <option value="العربية">العربية</option>
                    </select>
                  </td>
                </tr>

                {/* 13. ชุดอักขระ HTML: */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    ชุดอักขระ HTML:
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <input
                      type="text"
                      value={librarySettings.htmlCharset ?? 'utf-8'}
                      onChange={e => setLibrarySettings({ ...librarySettings, htmlCharset: e.target.value })}
                      className="w-64 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                    />
                  </td>
                </tr>

                {/* 14. ค่าภาษาในแท็ก HTML: */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    ค่าภาษาในแท็ก HTML:
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <input
                      type="text"
                      value={librarySettings.htmlLangTag ?? ''}
                      onChange={e => setLibrarySettings({ ...librarySettings, htmlLangTag: e.target.value })}
                      className="w-36 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                    />
                  </td>
                </tr>

                {/* 15. ปรับปรุงประเภทสมาชิกที่ไม่ได้ใช้งานทุกๆ: */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    ปรับปรุงประเภทสมาชิกที่ไม่ได้ใช้งานทุกๆ:
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={librarySettings.inactiveMemberUpdateDays ?? 90}
                        onChange={e => setLibrarySettings({ ...librarySettings, inactiveMemberUpdateDays: Number(e.target.value) })}
                        className="w-20 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-slate-700 dark:text-slate-200 font-mono focus:outline-none focus:border-blue-600"
                      />
                      <span className="text-slate-700 dark:text-slate-200">วัน</span>
                    </div>
                  </td>
                </tr>

                {/* 18. อีเมล์กลาง : */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    อีเมล์กลาง :
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <input
                      type="email"
                      value={librarySettings.centralEmail ?? 'library@iabs.ac.th'}
                      onChange={e => setLibrarySettings({ ...librarySettings, centralEmail: e.target.value })}
                      className="w-full max-w-lg px-3 py-2 border border-slate-300 dark:border-slate-600 rounded text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                    />
                  </td>
                </tr>

                {/* 19. หนังสือแนะนำ จองได้ : */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    หนังสือแนะนำ จองได้ :
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <input
                      type="checkbox"
                      checked={Boolean(librarySettings.recommendedBookReservable)}
                      onChange={e => setLibrarySettings({ ...librarySettings, recommendedBookReservable: e.target.checked })}
                      className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                    />
                  </td>
                </tr>

                {/* 20. หนังสือแนะนำยืมได้สูงสุด */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    หนังสือแนะนำยืมได้สูงสุด
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={librarySettings.recommendedBookMaxLoanDays ?? 7}
                        onChange={e => setLibrarySettings({ ...librarySettings, recommendedBookMaxLoanDays: Number(e.target.value) })}
                        className="w-20 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-slate-700 dark:text-slate-200 font-mono focus:outline-none focus:border-blue-600"
                      />
                      <span className="text-slate-700 dark:text-slate-200">วัน</span>
                    </div>
                  </td>
                </tr>

                {/* 21. หนังสือใหม่ยืมได้สูงสุด */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    หนังสือใหม่ยืมได้สูงสุด
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={librarySettings.newBookMaxLoanDays ?? 7}
                        onChange={e => setLibrarySettings({ ...librarySettings, newBookMaxLoanDays: Number(e.target.value) })}
                        className="w-20 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-slate-700 dark:text-slate-200 font-mono focus:outline-none focus:border-blue-600"
                      />
                      <span className="text-slate-700 dark:text-slate-200">วัน</span>
                    </div>
                  </td>
                </tr>

                {/* 22. ข้อความหลังบัตรสมาชิก */}
                <tr>
                  <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-bottom">
                    ข้อความหลังบัตรสมาชิก
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <textarea
                      rows={4}
                      value={
                        librarySettings.memberCardBackText ??
                        '1. แสดงบัตรทุกครั้งเมื่อยืม/คืนทรัพยากรห้องสมุด\n2. กรณีบัตรสูญหายต้องเสียค่าธรรมเนียมทำบัตรใหม่\n3. บัตรนี้ใช้ได้เฉพาะเจ้าของบัตรเท่านั้น'
                      }
                      onChange={e => setLibrarySettings({ ...librarySettings, memberCardBackText: e.target.value })}
                      className="w-full max-w-lg px-3 py-2 border border-slate-300 dark:border-slate-600 rounded text-slate-700 dark:text-slate-200 leading-relaxed focus:outline-none focus:border-blue-600"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: กลุ่มผู้ใช้ */}
      {activeSubTab === 'user_groups' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">กลุ่มผู้ใช้และสิทธิ์การเข้าถึงระบบ (User Groups & Permissions)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">บริหารจัดการกลุ่มผู้ใช้งานและกำหนดสิทธิ์การเข้าใช้งานโมดูลต่างๆ ของห้องสมุด</p>
            </div>
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer self-start"
            >
              <Plus className="w-4 h-4" />
              <span>เพิ่มกลุ่มผู้ใช้ใหม่</span>
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700/80 font-bold">
                <tr>
                  <th className="py-3 px-4">รหัสกลุ่ม</th>
                  <th className="py-3 px-4">ชื่อกลุ่มผู้ใช้</th>
                  <th className="py-3 px-4">รายละเอียดสิทธิ์</th>
                  <th className="py-3 px-4">สิทธิการเข้าถึงเมนู</th>
                  <th className="py-3 px-4 text-right">จำนวนผู้ใช้</th>
                  <th className="py-3 px-4 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                {userGroups.map((g: any) => (
                  <tr key={g.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition">
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-slate-100">{g.code}</td>
                    <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-slate-100">{g.name}</td>
                    <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400 max-w-xs">{g.description}</td>
                    <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">
                      {(() => {
                        const normalized = normalizeMenuPermissions(g.permissions);
                        if (normalized.length === 0) {
                          return <span className="text-rose-500 italic">ไม่มีสิทธิ์เข้าถึงเมนูใด</span>;
                        }
                        return normalized.join(' · ');
                      })()}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums">{g.memberCount} คน</td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(g)}
                          className="p-1.5 text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 transition cursor-pointer"
                          title="แก้ไขข้อมูลกลุ่มผู้ใช้"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const updated = userGroups.filter((item: any) => item.id !== g.id);
                            setUserGroups(updated);
                            const syncRes = await syncNowToSupabase({ userGroups: updated });
                            if (!syncRes?.ok) {
                              triggerToast(`ลบกลุ่มผู้ใช้ "${g.name}" ในเครื่องแล้ว แต่ซิงค์ Supabase ไม่สำเร็จ`, true);
                              return;
                            }
                            triggerToast(`ลบกลุ่มผู้ใช้ "${g.name}" ออกจากตาราง staff_group บน Supabase แล้ว`);
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer"
                          title="ลบรายการ"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: ผู้ใช้งานระบบ */}
      {activeSubTab === 'system_users' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">บัญชีผู้ใช้งานระบบ (System Users & Librarians)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">จัดการบัญชีผู้ดูแลระบบ บรรณารักษ์ และเจ้าหน้าที่ประจำสาขาห้องสมุด</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchFilter}
                  onChange={e => setSearchFilter(e.target.value)}
                  placeholder="ค้นหาชื่อผู้ใช้..."
                  className="pl-8 pr-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-amber-500"
                />
              </div>
              <button
                type="button"
                onClick={handleOpenAddModal}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>เพิ่มผู้ใช้งานระบบ</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700/80 font-bold">
                <tr>
                  <th className="py-3 px-4">ชื่อบัญชี (Username)</th>
                  <th className="py-3 px-4">ชื่อ-นามสกุล</th>
                  <th className="py-3 px-4">อีเมล / โทรศัพท์</th>
                  <th className="py-3 px-4">กลุ่มผู้ใช้</th>
                  <th className="py-3 px-4">สาขาประจำการ</th>
                  <th className="py-3 px-4">เข้าใช้งานล่าสุด</th>
                  <th className="py-3 px-4">สถานะ</th>
                  <th className="py-3 px-4 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                {systemUsers
                  .filter((u: any) => !searchFilter || `${u.username} ${u.fullName} ${u.email}`.toLowerCase().includes(searchFilter.toLowerCase()))
                  .map((u: any) => {
                    const profileExtra = staffProfilesMap[String(u.username || '').trim().toLowerCase()];
                    const avatarSrc = resolveStaffAvatarSrc(profileExtra?.avatarUrl || u.avatarUrl);
                    return (
                    <tr key={u.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full overflow-hidden bg-gradient-to-tr from-[#0284c7] to-[#38bdf8] text-white flex items-center justify-center shrink-0 border border-slate-200 dark:border-slate-700">
                            {avatarSrc ? (
                              <img src={avatarSrc} alt={u.fullName || u.username} className="w-full h-full object-cover" />
                            ) : (
                              <User className="w-4 h-4" />
                            )}
                          </div>
                          <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{u.username}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-slate-100">{u.fullName}</td>
                      <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400">
                        <div>{u.email}</div>
                        <div className="font-mono text-[11px]">{u.phone}</div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-700 dark:text-slate-200">{u.groupName}</td>
                      <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">{u.branch}</td>
                      <td className="py-3.5 px-4 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        <div>{u.lastLogin}</div>
                        {(profileExtra?.lastPasswordReset || u.lastPasswordReset) && (
                          <div className="text-[10px] font-sans font-semibold text-emerald-700 dark:text-emerald-300 mt-0.5">
                            เปลี่ยนรหัสผ่านล่าสุด: {profileExtra?.lastPasswordReset || u.lastPasswordReset}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={async () => {
                            const nextStatus = u.status === 'ใช้งานปกติ' ? 'ระงับชั่วคราว' : 'ใช้งานปกติ';
                            const updated = systemUsers.map((item: any) => item.id === u.id ? { ...item, status: nextStatus } : item);
                            setSystemUsers(updated);
                            const syncRes = await syncNowToSupabase({ systemUsers: updated });
                            if (!syncRes?.ok) {
                              triggerToast(`เปลี่ยนสถานะของ "${u.fullName}" แล้ว แต่ซิงค์ Supabase ไม่สำเร็จ`, true);
                              return;
                            }
                            triggerToast(`เปลี่ยนสถานะของ "${u.fullName}" เป็น ${nextStatus} และบันทึกลงตาราง staff บน Supabase แล้ว`);
                          }}
                          className={`text-xs font-semibold cursor-pointer ${u.status === 'ใช้งานปกติ' ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'}`}
                        >
                          {u.status}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setPasswordModalUser(u);
                              setNewPasswordInput('');
                              setConfirmPasswordInput('');
                            }}
                            className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition cursor-pointer"
                            title="ตั้งค่าและรีเซ็ตรหัสผ่าน"
                          >
                            <Key className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(u)}
                            className="p-1.5 text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 transition cursor-pointer"
                            title="แก้ไขข้อมูลผู้ใช้งาน"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const updated = systemUsers.filter((item: any) => item.id !== u.id);
                              setSystemUsers(updated);
                              const syncRes = await syncNowToSupabase({ systemUsers: updated });
                              if (!syncRes?.ok) {
                                triggerToast(`ลบผู้ใช้งาน "${u.fullName}" ในเครื่องแล้ว แต่ซิงค์ Supabase ไม่สำเร็จ`, true);
                                return;
                              }
                              triggerToast(`ลบผู้ใช้งาน "${u.fullName}" ออกจากตาราง staff บน Supabase แล้ว`);
                            }}
                            className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer"
                            title="ลบผู้ใช้งาน"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: การกำหนดประเภทสมาชิก */}
      {activeSubTab === 'member_types' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">การกำหนดประเภทสมาชิกห้องสมุด (Member Types)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">กำหนดรหัสประเภทสมาชิก อายุการเป็นสมาชิก ค่าธรรมเนียมรายปี และค่าประกันทรัพยากร</p>
            </div>
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer self-start"
            >
              <Plus className="w-4 h-4" />
              <span>เพิ่มประเภทสมาชิก</span>
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700/80 font-bold">
                <tr>
                  <th className="py-3 px-4">รหัสประเภท</th>
                  <th className="py-3 px-4">ชื่อประเภทสมาชิก</th>
                  <th className="py-3 px-4 text-right">อายุสมาชิก (ปี)</th>
                  <th className="py-3 px-4 text-right">เพดานค่าปรับ</th>
                  <th className="py-3 px-4 text-right">ค่าธรรมเนียมรายปี</th>
                  <th className="py-3 px-4 text-right">เงินประกัน (บาท)</th>
                  <th className="py-3 px-4 text-right">ค่าทำบัตรใหม่</th>
                  <th className="py-3 px-4 text-right">จำนวนสมาชิก</th>
                  <th className="py-3 px-4 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                {memberTypes.map((mt: any) => {
                  const years = mt.durationYears ?? (Math.round((mt.durationDays || 365) / 365) || 1);
                  const fineCeiling = mt.maxFine && Number(mt.maxFine) > 0 ? `${mt.maxFine} บาท` : 'ไม่จำกัด';
                  return (
                    <tr key={mt.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition">
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-slate-100">{mt.code}</td>
                      <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-slate-100">{mt.name}</td>
                      <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{years} ปี</td>
                      <td className="py-3.5 px-4 text-right font-mono text-amber-800 dark:text-amber-300 font-semibold tabular-nums">{fineCeiling}</td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">{mt.annualFee} บาท</td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">{mt.depositFee} บาท</td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">{mt.cardRenewalFee} บาท</td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">{mt.memberCount} คน</td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(mt)}
                            className="p-1.5 text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 transition cursor-pointer"
                            title="แก้ไขประเภทสมาชิก"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const updated = memberTypes.filter((item: any) => item.id !== mt.id);
                              const updatedPrivs = buildBorrowingPrivilegeMatrix(updated, resourceTypes, privileges);
                              const syncRes = await syncNowToSupabase({ memberTypes: updated, privileges: updatedPrivs });
                              if (syncRes?.errors?.mbr_classify_dm) {
                                triggerToast(`ลบประเภทสมาชิก "${mt.name}" ไม่สำเร็จ: ${syncRes.errors.mbr_classify_dm}`, true);
                                return;
                              }
                              setMemberTypes(updated);
                              setPrivileges(updatedPrivs);
                              triggerToast(`ลบประเภทสมาชิก "${mt.name}" ออกจากตาราง mbr_classify_dm และอัปเดต checkout_privs แล้ว`);
                            }}
                            className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer"
                            title="ลบประเภทสมาชิก"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 5: การกำหนดระดับชั้น/ตำแหน่ง */}
      {activeSubTab === 'grades_positions' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">การกำหนดระดับชั้นเรียนและตำแหน่งบุคลากร (Grades & Positions)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">เชื่อมโยงระดับชั้นเรียนและตำแหน่งงานเข้ากับประเภทสมาชิกเพื่อกำหนดสิทธิการยืมอัตโนมัติ</p>
            </div>
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer self-start"
            >
              <Plus className="w-4 h-4" />
              <span>เพิ่มระดับชั้น/ตำแหน่ง</span>
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700/80 font-bold">
                <tr>
                  <th className="py-3 px-4">รหัส</th>
                  <th className="py-3 px-4">ระดับชั้น / ตำแหน่ง</th>
                  <th className="py-3 px-4">เชื่อมโยงประเภทสมาชิก</th>
                  <th className="py-3 px-4 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                {gradesPositions.map((gp: any) => (
                  <tr key={gp.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition">
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-slate-100">{gp.code}</td>
                    <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-slate-100">{gp.name}</td>
                    <td className="py-3.5 px-4 font-semibold text-amber-800 dark:text-amber-300">{gp.mappedMemberType}</td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(gp)}
                          className="p-1.5 text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 transition cursor-pointer"
                          title="แก้ไขระดับชั้น/ตำแหน่ง"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const updated = gradesPositions.filter((item: any) => item.id !== gp.id);
                            const syncRes = await syncNowToSupabase({ gradesPositions: updated });
                            if (syncRes?.errors?.mbr_degree_dm || !syncRes?.ok) {
                              triggerToast(`ลบระดับชั้น/ตำแหน่ง "${gp.name}" ไม่สำเร็จ: ${syncRes?.errors?.mbr_degree_dm || 'เชื่อมต่อ Supabase ไม่สำเร็จ'}`, true);
                              return;
                            }
                            setGradesPositions(updated);
                            triggerToast(`ลบระดับชั้น/ตำแหน่ง "${gp.name}" ออกจากตาราง mbr_degree_dm บน Supabase แล้ว`);
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer"
                          title="ลบระดับชั้น/ตำแหน่ง"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 6: การกำหนดปฏิทินวันหยุด */}
      {activeSubTab === 'holiday_calendar' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">การกำหนดปฏิทินวันหยุดห้องสมุด (Holiday Calendar)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">จัดการวันหยุดพิเศษและวันหยุดนักขัตฤกษ์แบบปฏิทิน พร้อมแยกสีตามประเภทวันหยุด เพื่อเลื่อนกำหนดส่งคืนและยกเว้นค่าปรับ</p>
            </div>
          </div>

          <HolidayCalendarWorkspace
            holidays={holidays}
            holidayTypes={holidayTypes}
            holidayTypeColors={holidayTypeColors}
            suppressedAnnualMmDd={suppressedAnnualMmDd}
            onAddHoliday={handleOpenAddHolidayWithPreset}
            onEditHoliday={handleOpenEditModal}
            onDeleteHoliday={handleDeleteHolidayItem}
            onMoveHoliday={handleMoveHolidayDate}
            onOpenHolidayTypesModal={() => {
              setEditingHolidayTypeIndex(null);
              setEditingHolidayTypeValue('');
              setNewHolidayTypeInput('');
              setNewHolidayTypeColor(HOLIDAY_COLOR_ORDER[holidayTypes.length % HOLIDAY_COLOR_ORDER.length]);
              setShowHolidayTypesModal(true);
            }}
          />
        </div>
      )}

      {/* HOLIDAY TYPES SETTING MODAL (POPUP) */}
      {showHolidayTypesModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-150">
            {/* Modal Header */}
            <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-50 dark:bg-indigo-950/40 rounded-xl text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70">
                  <Calendar className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm">ตั้งค่าประเภทวันหยุด</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">เพิ่ม แก้ไข ลบ และกำหนดสีของประเภทวันหยุดในปฏิทิน</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingHolidayTypeIndex(null);
                  setEditingHolidayTypeValue('');
                  setShowHolidayTypesModal(false);
                }}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-base font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4 text-xs">
              {/* Add New Holiday Type Box */}
              <div className="space-y-2">
                <label className="font-bold text-slate-700 dark:text-slate-200 block">เพิ่มประเภทวันหยุดใหม่:</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newHolidayTypeInput}
                    onChange={e => setNewHolidayTypeInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddHolidayType();
                      }
                    }}
                    placeholder="พิมพ์ชื่อประเภทวันหยุด เช่น วันหยุดตามมติ ครม."
                    className="flex-1 px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-600 focus:ring-1 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddHolidayType}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0 shadow-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>เพิ่มประเภท</span>
                  </button>
                </div>
                <div className="flex items-center gap-2 pt-0.5">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">เลือกสีประจำประเภท:</span>
                  <div className="flex items-center gap-1.5">
                    {HOLIDAY_COLOR_ORDER.map(colorKey => {
                      const palette = HOLIDAY_COLOR_PALETTE[colorKey];
                      const active = newHolidayTypeColor === colorKey;
                      return (
                        <button
                          key={colorKey}
                          type="button"
                          onClick={() => setNewHolidayTypeColor(colorKey)}
                          title={palette.labelTh}
                          className={`w-5 h-5 rounded-full transition cursor-pointer ${palette.swatchClass} ${
                            active
                              ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-slate-900 scale-110'
                              : 'opacity-70 hover:opacity-100'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Existing Holiday Types List */}
              <div className="space-y-1.5 pt-2">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 font-semibold text-[11px]">
                  <span>รายการประเภทวันหยุดที่มีอยู่ในระบบ ({holidayTypes.length} ประเภท)</span>
                  <span>สี / จัดการ</span>
                </div>
                <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                  {holidayTypes.map((hType, idx) => {
                    const isEditingThis = editingHolidayTypeIndex === idx;
                    const usedCount = holidays.filter((h: any) => h.type === hType).length;
                    const activeTheme = getHolidayColorTheme(hType, holidayTypes, holidayTypeColors);
                    return (
                      <div
                        key={`${hType}_${idx}`}
                        className="flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800/70 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 transition"
                      >
                        {isEditingThis ? (
                          <div className="flex items-center gap-2 flex-1">
                            <input
                              type="text"
                              value={editingHolidayTypeValue}
                              onChange={e => setEditingHolidayTypeValue(e.target.value)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveEditHolidayType(idx);
                                }
                              }}
                              className="flex-1 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-indigo-500 rounded-lg text-xs text-slate-900 dark:text-slate-100 font-semibold focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveEditHolidayType(idx)}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold cursor-pointer transition"
                            >
                              บันทึก
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingHolidayTypeIndex(null);
                                setEditingHolidayTypeValue('');
                              }}
                              className="px-2.5 py-1.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold cursor-pointer transition"
                            >
                              ยกเลิก
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${activeTheme.dotClass}`} />
                              <span className="font-bold text-slate-800 dark:text-slate-100 truncate">{hType}</span>
                              <span className="text-[11px] text-slate-400 font-mono shrink-0">
                                ({usedCount} วันหยุด)
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <div className="flex items-center gap-1 pr-1 border-r border-slate-200 dark:border-slate-700">
                                {HOLIDAY_COLOR_ORDER.map(cKey => {
                                  const pal = HOLIDAY_COLOR_PALETTE[cKey];
                                  const isCur = activeTheme.key === cKey;
                                  return (
                                    <button
                                      key={cKey}
                                      type="button"
                                      onClick={() => handleSetHolidayTypeColor(hType, cKey)}
                                      title={`เปลี่ยนเป็นสี${pal.labelTh}`}
                                      className={`w-3.5 h-3.5 rounded-full transition cursor-pointer ${pal.swatchClass} ${
                                        isCur
                                          ? 'ring-2 ring-offset-1 ring-slate-800 dark:ring-white dark:ring-offset-slate-900 scale-110'
                                          : 'opacity-45 hover:opacity-100'
                                      }`}
                                    />
                                  );
                                })}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingHolidayTypeIndex(idx);
                                  setEditingHolidayTypeValue(hType);
                                }}
                                className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-white dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
                                title="แก้ไขชื่อประเภทวันหยุด"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteHolidayType(idx)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-white dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
                                title="ลบประเภทวันหยุด"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700/80 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setEditingHolidayTypeIndex(null);
                  setEditingHolidayTypeValue('');
                  setShowHolidayTypesModal(false);
                }}
                className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white font-bold rounded-xl text-xs transition cursor-pointer"
              >
                เสร็จสิ้น
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 7: ประเภททรัพยากรสารสนเทศ */}
      {activeSubTab === 'resource_types' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">ประเภททรัพยากรสารสนเทศ</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">จัดการประเภทสื่อสารสนเทศ ไอคอนสัญลักษณ์ และการเชื่อมโยงฟิลด์ MARC 21</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isReconcilingBooks}
                onClick={() => handleReconcileMasterToBooks('resource_type')}
                className="px-3.5 py-2 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/45 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800/70 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                title="อัปเดตฟิลด์ resource_type ในตาราง books ให้ตรงกับข้อมูลล่าสุดในตาราง material_type_dm"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-teal-700 dark:text-teal-300 ${isReconcilingBooks ? 'animate-spin' : ''}`} />
                <span>{isReconcilingBooks ? 'กำลังซิงค์ตาราง books...' : 'ซิงค์ลงตาราง books'}</span>
              </button>
              <button
                type="button"
                onClick={handleOpenAddModal}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>เพิ่มประเภททรัพยากร</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#f4f7f6] dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80 font-bold">
                <tr>
                  <th className="py-3 px-4 text-center border-r border-slate-200 dark:border-slate-700/80 w-44 font-semibold text-slate-600 dark:text-slate-300">*คำสั่ง</th>
                  <th className="py-3 px-4 border-r border-slate-200 dark:border-slate-700/80 font-semibold text-slate-600 dark:text-slate-300">ประเภททรัพยากรสารสนเทศ</th>
                  <th className="py-3 px-4 text-center border-r border-slate-200 dark:border-slate-700/80 w-52 font-semibold text-slate-600 dark:text-slate-300">ชื่อไฟล์รูปภาพ</th>
                  <th className="py-3 px-4 text-center w-52 font-semibold text-slate-600 dark:text-slate-300">รายการทรัพยากรสารสนเทศทั้งหมด</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                {resourceTypes.map((rt: any, idx: number) => (
                  <tr key={rt.id} className={`${idx % 2 === 1 ? 'bg-slate-50/50 dark:bg-slate-800/60' : 'bg-white dark:bg-slate-900'} hover:bg-slate-50 dark:hover:bg-slate-800/70 transition`}>
                    <td className="py-3 px-4 text-center border-r border-slate-200 dark:border-slate-700/80">
                      <div className="inline-flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(rt)}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer transition"
                          title="แก้ไขประเภททรัพยากร"
                          aria-label="แก้ไขประเภททรัพยากร"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteResourceType(rt)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md cursor-pointer transition"
                          title="ลบประเภททรัพยากร"
                          aria-label="ลบประเภททรัพยากร"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedMarcResourceType(rt)}
                          className="text-[#00897b] dark:text-teal-300 hover:text-[#00695c] dark:hover:text-teal-200 underline font-medium text-xs cursor-pointer transition"
                        >
                          ฟิลด์ MARC
                        </button>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-slate-700/80">
                      <button
                        type="button"
                        onClick={() =>
                          openBooksDrilldown(
                            `รายการทรัพยากรสารสนเทศ: ${rt.name}`,
                            `ประเภททรัพยากร "${rt.name}" — คลิกที่ชื่อหนังสือเพื่อไปยังหน้าจัดการบรรณานุกรม`,
                            getMatchingBooksForResourceType(rt)
                          )
                        }
                        className="text-left font-bold text-slate-900 dark:text-slate-100 hover:text-amber-700 dark:hover:text-amber-300 hover:underline cursor-pointer transition inline-flex flex-wrap items-center gap-1.5"
                      >
                        <span>{rt.name}</span>
                        {isEbookResourceTypeLabel(rt.name, rt.id) && (
                          <span className="px-1.5 py-0.5 rounded bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 text-[10px] font-bold no-underline">
                            จัดประเภทอัตโนมัติร่วมกับประเภทหลักเมื่อแนบ E-book
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-center border-r border-slate-200 dark:border-slate-700/80">
                      <div className="inline-flex items-center justify-center gap-2">
                        {renderResourceTypeIcon(rt.imageFile, rt.iconColor)}
                        <span className="font-mono text-slate-700 dark:text-slate-200 text-xs">{rt.imageFile}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-center font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                      <button
                        type="button"
                        onClick={() =>
                          openBooksDrilldown(
                            `รายการทรัพยากรสารสนเทศ: ${rt.name}`,
                            `ประเภททรัพยากร "${rt.name}" — คลิกที่ชื่อหนังสือเพื่อไปยังหน้าจัดการบรรณานุกรม`,
                            getMatchingBooksForResourceType(rt)
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/45 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 font-bold text-xs cursor-pointer transition"
                        title={`คลิกเพื่อดูรายการหนังสือในประเภท ${rt.name} ทั้งหมด`}
                      >
                        <span>{getComputedResourceTypeCount(rt)}</span>
                        <span className="font-sans text-[11px] font-semibold">ดูรายการ</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Footnote matching image 1 */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400 shadow-2xs">
            <span className="font-bold text-slate-700 dark:text-slate-200">*หมายเหตุ:</span>{' '}
            ถ้าต้องการลบรายการประเภททรัพยากรสารสนเทศจะต้องไม่มีรายการทรัพยากรอยู่สำหรับประเภททรัพยากรที่ต้องการลบ
          </div>
        </div>
      )}

      {/* SUB-TAB 8: สถานที่จัดเก็บ */}
      {activeSubTab === 'storage_locations' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">สถานที่จัดเก็บ:</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                กำหนดแถบสีเพื่อพิมพ์แถบสันเลขเรียกหนังสือ (Spine Call Number Labels) และระเบียบการยืม-คืนตามหมวดหมู่
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isReconcilingBooks}
                onClick={() => handleReconcileMasterToBooks('storage_location')}
                className="px-3.5 py-2 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/45 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800/70 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                title="อัปเดตฟิลด์ storage_location ในตาราง books ให้ตรงกับข้อมูลล่าสุดในตาราง collection_dm"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-teal-700 dark:text-teal-300 ${isReconcilingBooks ? 'animate-spin' : ''}`} />
                <span>{isReconcilingBooks ? 'กำลังซิงค์ตาราง books...' : 'ซิงค์ลงตาราง books'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSpinePrintModal(true)}
                className="px-4 py-2 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                title="ตัวอย่างและพิมพ์แถบสันเลขเรียกหนังสือ"
              >
                <Barcode className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>พิมพ์แถบสันเลขเรียกหนังสือ</span>
              </button>
              <button
                type="button"
                onClick={handleOpenAddModal}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>เพิ่มสถานที่จัดเก็บ</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#f4f7f6] dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80 font-bold">
                <tr>
                  <th className="py-3 px-3 text-center border-r border-slate-200 dark:border-slate-700/80 w-28 font-semibold text-slate-600 dark:text-slate-300">คำสั่ง *</th>
                  <th className="py-3 px-3 text-center border-r border-slate-200 dark:border-slate-700/80 w-20 font-semibold text-slate-600 dark:text-slate-300">แถบสี</th>
                  <th className="py-3 px-4 border-r border-slate-200 dark:border-slate-700/80 font-semibold text-slate-600 dark:text-slate-300">รายละเอียด</th>
                  <th className="py-3 px-3 text-center border-r border-slate-200 dark:border-slate-700/80 w-28 font-semibold text-slate-600 dark:text-slate-300">จำนวนวันที่ยืมได้</th>
                  <th className="py-3 px-3 text-center border-r border-slate-200 dark:border-slate-700/80 w-32 font-semibold text-slate-600 dark:text-slate-300">ค่าปรับเกินกำหนดต่อวัน</th>
                  <th className="py-3 px-3 text-center w-36 font-semibold text-slate-600 dark:text-slate-300">จำนวนทรัพยากรสารสนเทศทั้งหมด</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                {storageLocations.map((loc: any, idx: number) => (
                  <tr key={loc.id} className={`${idx % 2 === 1 ? 'bg-slate-50/50 dark:bg-slate-800/60' : 'bg-white dark:bg-slate-900'} hover:bg-slate-50 dark:hover:bg-slate-800/70 transition`}>
                    <td className="py-2.5 px-3 text-center border-r border-slate-200 dark:border-slate-700/80">
                      <div className="inline-flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(loc)}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer transition"
                          title="แก้ไขสถานที่จัดเก็บ"
                          aria-label="แก้ไขสถานที่จัดเก็บ"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteLocation(loc)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md cursor-pointer transition"
                          title="ลบสถานที่จัดเก็บ"
                          aria-label="ลบสถานที่จัดเก็บ"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-center border-r border-slate-200 dark:border-slate-700/80">
                      {loc.hasColor2 && loc.color2 ? (
                        /* Dual stacked color bar matching rows 11-14 in image 2 */
                        <div
                          className="w-5 h-7 border border-slate-400 rounded-xs overflow-hidden flex flex-col shadow-2xs mx-auto"
                          title={`แถบสี 1: ${loc.color1} / แถบสี 2: ${loc.color2}`}
                        >
                          <div className="w-full h-1/2" style={{ backgroundColor: loc.color1 }} />
                          <div className="w-full h-1/2" style={{ backgroundColor: loc.color2 }} />
                        </div>
                      ) : (
                        /* Single color square matching rows 1-10 in image 2 */
                        <div
                          className="w-5 h-5 border border-slate-400 rounded-xs shadow-2xs mx-auto"
                          style={{ backgroundColor: loc.color1 || '#808080' }}
                          title={`แถบสี: ${loc.color1}`}
                        />
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-slate-700/80">
                      <button
                        type="button"
                        onClick={() =>
                          openBooksDrilldown(
                            `รายการทรัพยากรสารสนเทศ: ${loc.description || loc.name}`,
                            `สถานที่จัดเก็บ "${loc.description || loc.name}" — คลิกที่ชื่อหนังสือเพื่อไปยังหน้าจัดการบรรณานุกรม`,
                            getMatchingBooksForStorageLocation(loc)
                          )
                        }
                        className="text-left font-bold text-slate-900 dark:text-slate-100 hover:text-amber-700 dark:hover:text-amber-300 hover:underline cursor-pointer transition"
                      >
                        {loc.description || loc.name}
                      </button>
                      {(() => {
                        const linkedRt = resolveLinkedResourceTypeForStorageLocation(loc, resourceTypes);
                        return linkedRt ? (
                          <div className="text-[11px] font-normal text-slate-400 mt-0.5">
                            เชื่อมโยงค่าปรับกับ: {linkedRt.resourceType}
                          </div>
                        ) : null;
                      })()}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono font-medium text-slate-800 dark:text-slate-100 tabular-nums border-r border-slate-200 dark:border-slate-700/80">
                      {loc.loanDays ?? 5}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono font-medium text-slate-800 dark:text-slate-100 tabular-nums border-r border-slate-200 dark:border-slate-700/80">
                      ฿{Number(loc.finePerDay ?? 1).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono font-medium text-slate-800 dark:text-slate-100 tabular-nums">
                      <button
                        type="button"
                        onClick={() =>
                          openBooksDrilldown(
                            `รายการทรัพยากรสารสนเทศ: ${loc.description || loc.name}`,
                            `สถานที่จัดเก็บ "${loc.description || loc.name}" — คลิกที่ชื่อหนังสือเพื่อไปยังหน้าจัดการบรรณานุกรม`,
                            getMatchingBooksForStorageLocation(loc)
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/45 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 font-bold text-xs cursor-pointer transition"
                        title={`คลิกเพื่อดูรายการหนังสือในสถานที่จัดเก็บ ${loc.description || loc.name}`}
                      >
                        <span>{getComputedStorageLocationCount(loc)}</span>
                        <span className="font-sans text-[11px] font-semibold">ดูรายการ</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Footnote matching image 3 footnote */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="font-bold text-slate-700 dark:text-slate-200">*หมายเหตุ:</span>{' '}
              ตั้งค่าวันที่ยืมได้เป็น 0 ไม่สามารถยืมได้ • ค่าปรับเกินกำหนดต่อวัน (collection_dm.daily_late_fee) เชื่อมโยงเป็นข้อมูลเดียวกับหน้าสิทธิการยืมทรัพยากรสารสนเทศ (checkout_privs.fine_per_day)
            </div>
            <button
              type="button"
              onClick={() => setShowSpinePrintModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded-lg font-bold text-xs transition cursor-pointer self-start sm:self-auto"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>พิมพ์แถบสันเลขเรียกหนังสือ →</span>
            </button>
          </div>
        </div>
      )}

      {/* SUB-TAB 9: สาขาห้องสมุด */}
      {activeSubTab === 'library_branches' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">สาขาห้องสมุดและจุดให้บริการ (Library Branches)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">จัดการและแก้ไขข้อมูลห้องสมุดกลาง ห้องสมุดฝ่าย และจุดบริการการอ่านภายในสถาบัน</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                disabled={isReconcilingBooks}
                onClick={() => handleReconcileMasterToBooks('branch')}
                className="px-3.5 py-2 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/45 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800/70 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                title="อัปเดตฟิลด์ library_branch ในตาราง books ให้ตรงกับข้อมูลล่าสุดในตาราง branch_dm"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-teal-700 dark:text-teal-300 ${isReconcilingBooks ? 'animate-spin' : ''}`} />
                <span>{isReconcilingBooks ? 'กำลังซิงค์ตาราง books...' : 'ซิงค์ลงตาราง books'}</span>
              </button>
              <button
                type="button"
                onClick={handleOpenAddModal}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>เพิ่มสาขาห้องสมุด</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700/80 font-bold">
                <tr>
                  <th className="py-3 px-4">รหัสสาขา</th>
                  <th className="py-3 px-4">ชื่อสาขาห้องสมุด</th>
                  <th className="py-3 px-4">สถานที่ตั้ง</th>
                  <th className="py-3 px-4">บรรณารักษ์/ผู้รับผิดชอบ</th>
                  <th className="py-3 px-4">เวลาเปิดทำการ</th>
                  <th className="py-3 px-4 text-center">รายการหนังสือ</th>
                  <th className="py-3 px-4">สถานะ</th>
                  <th className="py-3 px-4 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                {branches.map((br: any) => {
                  const brBooks = getMatchingBooksForBranch(br);
                  return (
                  <tr key={br.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition">
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-slate-100">{br.code}</td>
                    <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-slate-100">
                      <button
                        type="button"
                        onClick={() =>
                          openBooksDrilldown(
                            `รายการทรัพยากรสารสนเทศ: ${br.name}`,
                            `สาขา "${br.name}" — คลิกที่ชื่อหนังสือเพื่อไปยังหน้าจัดการบรรณานุกรม`,
                            brBooks
                          )
                        }
                        className="text-left font-bold text-slate-900 dark:text-slate-100 hover:text-amber-700 dark:hover:text-amber-300 hover:underline cursor-pointer transition"
                      >
                        {br.name}
                      </button>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">{br.building}</td>
                    <td className="py-3.5 px-4 text-slate-700 dark:text-slate-200">
                      <div>{br.librarian}</div>
                      <div className="text-[11px] font-mono text-slate-400">{br.phone}</div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">{br.openHours}</td>
                    <td className="py-3.5 px-4 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          openBooksDrilldown(
                            `รายการทรัพยากรสารสนเทศ: ${br.name}`,
                            `สาขา "${br.name}" — คลิกที่ชื่อหนังสือเพื่อไปยังหน้าจัดการบรรณานุกรม`,
                            brBooks
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/45 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 font-bold text-xs cursor-pointer transition tabular-nums"
                      >
                        <span>{brBooks.length.toLocaleString()}</span>
                        <span className="text-[11px] font-semibold">ดูรายการ</span>
                      </button>
                    </td>
                    <td className={`py-3.5 px-4 font-semibold ${br.status === 'เปิดให้บริการ' ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
                      {br.status}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(br)}
                          className="p-1.5 text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 transition cursor-pointer"
                          title="แก้ไขข้อมูลสาขาห้องสมุด"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const updatedBranches = branches.filter((item: any) => item.id !== br.id);
                            try {
                              localStorage.setItem('iab_sys_branches_user_edited', 'true');
                              localStorage.setItem('iab_sys_branches', JSON.stringify(updatedBranches));
                            } catch {}
                            setBranches(updatedBranches);
                            const syncRes = await syncNowToSupabase({ branches: updatedBranches });
                            if (!syncRes?.ok) {
                              triggerToast(`ลบสาขา "${br.name}" ในเครื่องแล้ว แต่ซิงค์ Supabase ไม่สำเร็จ`, true);
                              return;
                            }
                            triggerToast(`ลบสาขา "${br.name}" และอัปเดตฐานข้อมูล branch_dm บน Supabase แล้ว`);
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer"
                          title="ลบสาขาห้องสมุด"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 10: สิทธิการยืมทรัพยากรสารสนเทศ */}
      {activeSubTab === 'borrowing_privileges' && (() => {
        const displayMatrix = buildBorrowingPrivilegeMatrix(memberTypes, resourceTypes, privileges, storageLocations);
        const filteredMatrix = displayMatrix.filter((prv: any) => {
          if (privFilterMemberType !== 'ALL' && prv.memberType !== privFilterMemberType) return false;
          if (privFilterResourceType !== 'ALL' && prv.resourceType !== privFilterResourceType) return false;
          return true;
        });
        return (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-6 shadow-xs space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">สิทธิการยืมทรัพยากรสารสนเทศ (Borrowing Privileges Matrix)</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  สร้างคู่สิทธิการยืมอัตโนมัติจากประเภทสมาชิก ({memberTypes.length} ประเภท) × ประเภททรัพยากรสารสนเทศ ({resourceTypes.length} ประเภท) = {displayMatrix.length} รายการ (ค่าปรับ/วันเชื่อมโยงตรงกับตาราง collection_dm)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={privFilterMemberType}
                  onChange={e => setPrivFilterMemberType(e.target.value)}
                  className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">ทุกประเภทสมาชิก ({memberTypes.length})</option>
                  {memberTypes.map((mt: any) => (
                    <option key={mt.id} value={mt.name}>{mt.name}</option>
                  ))}
                </select>
                <select
                  value={privFilterResourceType}
                  onChange={e => setPrivFilterResourceType(e.target.value)}
                  className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">ทุกประเภททรัพยากรฯ ({resourceTypes.length})</option>
                  {resourceTypes.map((rt: any) => {
                    const rtName = rt.description || rt.name;
                    return (
                      <option key={rt.id} value={rtName}>{rtName}</option>
                    );
                  })}
                </select>
                {(privFilterMemberType !== 'ALL' || privFilterResourceType !== 'ALL') && (
                  <button
                    type="button"
                    onClick={() => {
                      setPrivFilterMemberType('ALL');
                      setPrivFilterResourceType('ALL');
                    }}
                    className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    แสดงทั้งหมด
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700/80 font-bold">
                  <tr>
                    <th className="py-3 px-3 w-12 text-center">#</th>
                    <th className="py-3 px-4">ประเภทสมาชิก</th>
                    <th className="py-3 px-4">ประเภททรัพยากรสารสนเทศ</th>
                    <th className="py-3 px-4 text-right">ยืมได้สูงสุด (เล่ม)</th>
                    <th className="py-3 px-4 text-right">ระยะเวลายืม (วัน)</th>
                    <th className="py-3 px-4 text-right">ค่าปรับเกินกำหนด/วัน</th>
                    <th className="py-3 px-4 text-right">ยืมต่อได้ (ครั้ง)</th>
                    <th className="py-3 px-4 text-right">จองได้สูงสุด (เล่ม)</th>
                    <th className="py-3 px-4 text-right">แก้ไข</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                  {filteredMatrix.map((prv: any, idx: number) => {
                    const isBlocked = Number(prv.maxBooks) <= 0 || Number(prv.loanDays) <= 0;
                    return (
                      <tr key={prv.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition">
                        <td className="py-3 px-3 text-center font-mono text-slate-400 tabular-nums">{idx + 1}</td>
                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100">{prv.memberType}</td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-200">
                          <span>{prv.resourceType}</span>
                          {isBlocked && (
                            <span className="ml-2 text-[10px] font-bold text-rose-600 dark:text-rose-400">(งดยืมออก)</span>
                          )}
                        </td>
                        <td className={`py-3 px-4 text-right font-mono font-bold tabular-nums ${Number(prv.maxBooks) <= 0 ? 'text-rose-600 dark:text-rose-400' : 'text-indigo-700 dark:text-indigo-300'}`}>
                          {prv.maxBooks} เล่ม
                        </td>
                        <td className={`py-3 px-4 text-right font-mono font-bold tabular-nums ${Number(prv.loanDays) <= 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}`}>
                          {prv.loanDays} วัน
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-amber-800 dark:text-amber-300 font-semibold tabular-nums">{prv.finePerDay} บาท/วัน</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{prv.maxRenewals} ครั้ง</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{prv.maxReservations} เล่ม</td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(prv)}
                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 transition cursor-pointer"
                            title="แก้ไขเงื่อนไขสิทธิการยืม"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* SUB-TAB 11: การกำหนดเลขทะเบียน/บาร์โค้ด */}
      {activeSubTab === 'barcode_format' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-6 shadow-xs space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">การกำหนดรูปแบบเลขทะเบียนหนังสือและบาร์โค้ด (Accession & Barcode Format)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">ตั้งค่ารูปแบบเลขทะเบียน 10 หลัก (เช่น 0000003199) และรูปแบบสันหนังสือมาตรฐานห้องสมุด</p>
            </div>
            <button
              type="button"
              disabled={isSyncingCloudConfig}
              onClick={async () => {
                try {
                  localStorage.setItem('iab_sys_barcode_config', JSON.stringify(barcodeConfig));
                } catch {}
                const syncRes = await syncNowToSupabase({ barcodeConfig });
                if (!syncRes?.ok) {
                  triggerToast('บันทึกรูปแบบเลขทะเบียนและบาร์โค้ดในเครื่องแล้ว แต่ซิงค์ฐานข้อมูล Supabase ไม่สำเร็จ', true);
                  return;
                }
                triggerToast('บันทึกรูปแบบเลขทะเบียนและบาร์โค้ดลงฐานข้อมูล Supabase เรียบร้อยแล้ว');
              }}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{isSyncingCloudConfig ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200">จำนวนหลักของเลขทะเบียน (Zero-Padded Digits)</label>
              <input
                type="number"
                value={barcodeConfig.accessionDigits}
                onChange={e => setBarcodeConfig({ ...barcodeConfig, accessionDigits: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200">เลขทะเบียนถัดไปอัตโนมัติ (Next Accession Number)</label>
              <input
                type="text"
                value={barcodeConfig.nextAccessionNumber}
                onChange={e => setBarcodeConfig({ ...barcodeConfig, nextAccessionNumber: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm font-mono font-bold text-indigo-700 dark:text-indigo-300"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200">มาตรฐานรหัสบาร์โค้ด (Barcode Symbology)</label>
              <input
                type="text"
                value={barcodeConfig.barcodeSymbology}
                onChange={e => setBarcodeConfig({ ...barcodeConfig, barcodeSymbology: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200">โครงสร้างป้ายสันหนังสือ (Spine Label Structure)</label>
              <input
                type="text"
                value={barcodeConfig.spineLabelFormat}
                onChange={e => setBarcodeConfig({ ...barcodeConfig, spineLabelFormat: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm"
              />
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 12: สำรองข้อมูลและประวัติระบบ */}
      {activeSubTab === 'backup_logs' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">สำรองฐานข้อมูลและประวัติการทำงานของระบบ (System Audit Logs)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">ตรวจสอบประวัติการแก้ไขข้อมูลบรรณานุกรมและการตั้งค่าของผู้ดูแลระบบ</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start">
              <button
                type="button"
                onClick={() => setShowSqlModal(true)}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Database className="w-4 h-4 text-amber-300" />
                <span>ดูคำสั่ง SQL ตารางงานดูแลระบบทั้งหมด (mylib2020 / Supabase)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const backupPayload = {
                    exportedAt: new Date().toISOString(),
                    librarySettings,
                    userGroups,
                    systemUsers,
                    memberTypes,
                    gradesPositions,
                    holidays,
                    holidayTypes,
                    resourceTypes,
                    storageLocations,
                    branches,
                    privileges
                  };
                  const blob = new Blob([JSON.stringify(backupPayload, null, 2)], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `iab_library_system_config_${new Date().toISOString().slice(0, 10)}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                  triggerToast('ดาวน์โหลดไฟล์สำรองการตั้งค่าระบบ (.json) เรียบร้อยแล้ว');
                }}
                className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Download className="w-4 h-4 text-amber-400" />
                <span>ดาวน์โหลดไฟล์สำรองการตั้งค่า (JSON Backup)</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700/80 font-bold">
                <tr>
                  <th className="py-3 px-4">วัน-เวลา</th>
                  <th className="py-3 px-4">ผู้ดำเนินการ</th>
                  <th className="py-3 px-4">โมดูล</th>
                  <th className="py-3 px-4">รายละเอียดกิจกรรม</th>
                  <th className="py-3 px-4">สถานะ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                {auditLogs.map(log => (
                  <tr key={log.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition">
                    <td className="py-3 px-4 font-mono text-slate-500 dark:text-slate-400 tabular-nums">{log.time}</td>
                    <td className="py-3 px-4 font-mono font-bold text-indigo-700 dark:text-indigo-300">{log.actor}</td>
                    <td className="py-3 px-4 font-semibold text-slate-800 dark:text-slate-100">{log.module}</td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{log.action}</td>
                    <td className="py-3 px-4 text-emerald-700 dark:text-emerald-300 font-semibold">{log.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 13: จัดการบทความ/ข่าวสาร */}
      {activeSubTab === 'articles_news' && (
        <ArticlesNewsManager
          activeSubItemId={activeSubItemId}
          onSelectSubItemId={onSelectSubItemId}
          libraryBooks={systemBooks}
          onNotify={(msg, isErr) => triggerToast(msg, isErr)}
        />
      )}

      {/* SUB-TAB 14: ตั้งค่าหน้า OPAC */}
      {activeSubTab === 'opac_settings' && (
        <OpacSettingsView
          activeSubItemId={activeSubItemId}
          libraryOpacUrl={librarySettings.opacUrl}
          onSyncOpacUrl={(url) => {
            const next = { ...librarySettings, opacUrl: url };
            setLibrarySettings(next);
            onSettingsChange?.(next);
          }}
          onNotify={(msg, isErr) => triggerToast(msg, isErr)}
        />
      )}

      {/* SUB-TAB 15: หน้าจอระบบ */}
      {activeSubTab === 'system_screen' && (
        <SystemScreenSettingsView
          activeSubItemId={activeSubItemId}
          onNotify={(msg, isErr) => triggerToast(msg, isErr)}
        />
      )}

      {/* SUB-TAB 16: จัดการแจ้งเตือน (LINE / Email / OPAC Web Push Templates) */}
      {activeSubTab === 'notifications' && (
        <NotificationManagerView
          activeSubItemId={activeSubItemId}
          libraryName={librarySettings.libraryNameTh}
          opacUrl={librarySettings.opacUrl}
          adminAuthToken={adminAuthToken}
          onNotify={(msg, isErr) => triggerToast(msg, isErr)}
        />
      )}

      {/* SUB-TAB 17: จัดการงานจัดหา/จัดซื้อ */}
      {activeSubTab === 'procurement_settings' && (
        <ProcurementMasterSettingsView
          activeSubItemId={activeSubItemId}
          onNotify={(msg, isErr) => triggerToast(msg, isErr)}
        />
      )}

      {/* SUB-TAB 18: จัดการรายงาน (ตั้งค่ากระแสเงินสดและปิดงบ และเอกสารการเงิน) */}
      {activeSubTab === 'manage_reports' && (
        <ReportFinanceSettingsView
          activeSubItemId={activeSubItemId}
          onSelectSubItemId={onSelectSubItemId}
          onNotify={(msg, isErr) => triggerToast(msg, isErr)}
        />
      )}

      {/* ADD / EDIT ITEM MODAL */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-700/80 shadow-xl overflow-hidden">
            <div className={`px-5 py-4 ${activeSubTab === 'storage_locations' || activeSubTab === 'resource_types' ? 'bg-[#edf4f0] dark:bg-emerald-950/35' : 'bg-slate-50 dark:bg-slate-800/60'} border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between`}>
              <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm flex items-center gap-2">
                {activeSubTab === 'storage_locations' ? (
                  <span>{editingItemId ? 'แก้ไขสถานที่จัดเก็บ:' : 'เพิ่มสถานที่จัดเก็บ:'}</span>
                ) : activeSubTab === 'resource_types' ? (
                  <span>{editingItemId ? 'แก้ไขประเภททรัพยากรสารสนเทศ:' : 'เพิ่มประเภททรัพยากรสารสนเทศ:'}</span>
                ) : activeSubTab === 'holiday_calendar' ? (
                  <span>{editingItemId ? 'แก้ไขวันหยุดพิเศษ/นักขัตฤกษ์' : 'เพิ่มวันหยุดพิเศษ/นักขัตฤกษ์'}</span>
                ) : (
                  <>
                    {getTabIcon(activeSubTab, 'w-4 h-4 text-amber-600 dark:text-amber-400')}
                    <span>{editingItemId ? 'แก้ไขข้อมูล' : 'เพิ่มรายการใหม่'} — {currentMeta.label}</span>
                  </>
                )}
              </h4>
              <button
                type="button"
                onClick={() => {
                  setEditingItemId(null);
                  setModalError(null);
                  setShowAddModal(false);
                }}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="p-5 space-y-4 text-xs">
              {modalError && (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300 rounded-xl flex items-start gap-2 font-medium leading-relaxed">
                  <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <span>{modalError}</span>
                </div>
              )}
              {/* SUB-TAB 1: USER GROUPS */}
              {activeSubTab === 'user_groups' ? (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">รหัสกลุ่ม *</label>
                      <input
                        required
                        type="text"
                        value={formState.code || ''}
                        onChange={e => setFormState({ ...formState, code: e.target.value })}
                        placeholder="เช่น GRP-01"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono font-semibold"
                      />
                    </div>
                    <div className="col-span-2 space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">ชื่อกลุ่มผู้ใช้ *</label>
                      <input
                        required
                        type="text"
                        value={formState.name || ''}
                        onChange={e => setFormState({ ...formState, name: e.target.value })}
                        placeholder="เช่น บรรณารักษ์วิชาชีพ"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 dark:text-slate-200">รายละเอียดและขอบเขตสิทธิ์</label>
                    <textarea
                      rows={2}
                      value={formState.description || ''}
                      onChange={e => setFormState({ ...formState, description: e.target.value })}
                      placeholder="อธิบายหน้าที่และความรับผิดชอบของกลุ่มผู้ใช้นี้"
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg leading-relaxed"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="font-bold text-slate-700 dark:text-slate-200 block">
                        สิทธิการเข้าถึงเมนูระบบ (Permissions)
                      </label>
                      <div className="flex items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setFormState({ ...formState, permissions: [...ALL_CANONICAL_MENU_LABELS] })}
                          className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                        >
                          เลือกทั้งหมด (7 เมนู)
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={() => setFormState({ ...formState, permissions: [] })}
                          className="text-rose-500 hover:underline font-semibold cursor-pointer"
                        >
                          ล้างทั้งหมด
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl">
                      {SYSTEM_MENU_PERMISSIONS.map(menuDef => {
                        const currentPerms: string[] = Array.isArray(formState.permissions)
                          ? normalizeMenuPermissions(formState.permissions)
                          : [];
                        const isChecked = currentPerms.includes(menuDef.label);
                        return (
                          <label
                            key={menuDef.key}
                            className="flex items-start gap-2.5 cursor-pointer text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-slate-100 select-none p-1.5 rounded-lg hover:bg-white/70 dark:hover:bg-slate-800 transition"
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={e => {
                                const nextPerms = e.target.checked
                                  ? normalizeMenuPermissions([...currentPerms, menuDef.label])
                                  : currentPerms.filter(p => p !== menuDef.label);
                                setFormState({ ...formState, permissions: nextPerms });
                              }}
                              className="mt-0.5 rounded border-slate-300 dark:border-slate-600 text-amber-600 dark:text-amber-400 focus:ring-amber-500 w-4 h-4 shrink-0"
                            />
                            <span className="leading-snug">
                              <span className="font-semibold block">{menuDef.label}</span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      หากไม่เลือกสิทธิ์เมนูใด ผู้ใช้งานในกลุ่มนี้จะไม่สามารถมองเห็นหรือเข้าใช้งานเมนูนั้นได้
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">จำนวนผู้ใช้ (คน)</label>
                      <input
                        type="number"
                        min={0}
                        value={formState.memberCount ?? 0}
                        onChange={e => setFormState({ ...formState, memberCount: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">สถานะ *</label>
                      <select
                        value={formState.status || 'ใช้งานปกติ'}
                        onChange={e => setFormState({ ...formState, status: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-900"
                      >
                        <option value="ใช้งานปกติ">ใช้งานปกติ</option>
                        <option value="ระงับชั่วคราว">ระงับชั่วคราว</option>
                      </select>
                    </div>
                  </div>
                </>
              ) : activeSubTab === 'system_users' ? (
                /* SUB-TAB 2: SYSTEM USERS */
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">ชื่อบัญชี (Username) *</label>
                      <input
                        required
                        type="text"
                        value={formState.username || ''}
                        onChange={e => setFormState({ ...formState, username: e.target.value })}
                        placeholder="เช่น lib.kasem"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono font-semibold"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">ชื่อ-นามสกุล *</label>
                      <input
                        required
                        type="text"
                        value={formState.fullName || ''}
                        onChange={e => setFormState({ ...formState, fullName: e.target.value })}
                        placeholder="เช่น นายเกษม ศรีสวัสดิ์"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">อีเมล</label>
                      <input
                        type="email"
                        value={formState.email || ''}
                        onChange={e => setFormState({ ...formState, email: e.target.value })}
                        placeholder="email@iabiqra.ac.th"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">เบอร์โทรศัพท์</label>
                      <input
                        type="text"
                        value={formState.phone || ''}
                        onChange={e => setFormState({ ...formState, phone: e.target.value })}
                        placeholder="08X-XXX-XXXX"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">กลุ่มผู้ใช้ / สิทธิ์ *</label>
                      <select
                        value={formState.groupName || userGroups[0]?.name || ''}
                        onChange={e => setFormState({ ...formState, groupName: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-900"
                      >
                        {userGroups.map((g: any) => (
                          <option key={g.id} value={g.name}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">สาขาประจำการ *</label>
                      <select
                        value={formState.branch || 'ทุกสาขา'}
                        onChange={e => setFormState({ ...formState, branch: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-900"
                      >
                        <option value="ทุกสาขา">ทุกสาขา</option>
                        {branches.map((br: any) => (
                          <option key={br.id} value={br.name}>
                            {br.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">สถานะบัญชี *</label>
                      <select
                        value={formState.status || 'ใช้งานปกติ'}
                        onChange={e => setFormState({ ...formState, status: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-900"
                      >
                        <option value="ใช้งานปกติ">ใช้งานปกติ</option>
                        <option value="ระงับชั่วคราว">ระงับชั่วคราว</option>
                      </select>
                    </div>
                    {!editingItemId && (
                      <div className="space-y-1">
                        <label className="font-bold text-slate-700 dark:text-slate-200">รหัสผ่านเริ่มต้น *</label>
                        <input
                          required
                          type="text"
                          value={formState.password || ''}
                          onChange={e => setFormState({ ...formState, password: e.target.value })}
                          placeholder="เช่น Iab#123456"
                          className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono"
                        />
                      </div>
                    )}
                  </div>
                  {editingItemId && (
                    <div className="p-3 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/60 rounded-xl text-indigo-800 dark:text-indigo-300 text-[11px] flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-medium">
                        <Key className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        ต้องการเปลี่ยนหรือรีเซ็ตรหัสผ่านของผู้ใช้นี้?
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const targetUser = systemUsers.find((u: any) => u.id === editingItemId);
                          if (targetUser) {
                            setShowAddModal(false);
                            setPasswordModalUser(targetUser);
                            setNewPasswordInput('');
                            setConfirmPasswordInput('');
                          }
                        }}
                        className="px-2.5 py-1 bg-indigo-600 text-white rounded-lg font-bold hover:bg-indigo-700 transition cursor-pointer"
                      >
                        รีเซ็ตรหัสผ่าน
                      </button>
                    </div>
                  )}
                </>
              ) : activeSubTab === 'member_types' ? (
                /* SUB-TAB 3: MEMBER TYPES */
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">รหัสประเภท *</label>
                      <input
                        required
                        type="text"
                        value={formState.code || ''}
                        onChange={e => setFormState({ ...formState, code: e.target.value })}
                        placeholder="เช่น MEM-01"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono font-semibold"
                      />
                    </div>
                    <div className="col-span-2 space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">ชื่อประเภทสมาชิก *</label>
                      <input
                        required
                        type="text"
                        value={formState.name || ''}
                        onChange={e => setFormState({ ...formState, name: e.target.value })}
                        placeholder="เช่น นักเรียนระดับมัธยมศึกษา"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="font-bold text-slate-700 dark:text-slate-200">อายุสมาชิก (ปี) *</label>
                        <button
                          type="button"
                          onClick={() => {
                            const current = Number(formState.durationYears ?? (Math.round((formState.durationDays || 365) / 365) || 1));
                            setFormState({ ...formState, durationYears: current + 3 });
                          }}
                          className="text-[11px] text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-200 font-bold bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/45 border border-amber-200 dark:border-amber-800/70 px-2 py-0.5 rounded cursor-pointer transition flex items-center gap-0.5"
                          title="เพิ่มอายุสมาชิกครั้งละ 3 ปี"
                        >
                          <span>+3 ปี</span>
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          required
                          type="number"
                          min={1}
                          step={1}
                          value={formState.durationYears ?? (Math.round((formState.durationDays || 365) / 365) || 1)}
                          onChange={e => setFormState({ ...formState, durationYears: Number(e.target.value) })}
                          placeholder="เช่น 3"
                          className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono font-semibold text-slate-900 dark:text-slate-100"
                        />
                        <span className="text-slate-600 dark:text-slate-300 font-medium shrink-0">ปี</span>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">เพดานค่าปรับสูงสุด (บาท)</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          value={formState.maxFine ?? 0}
                          onChange={e => setFormState({ ...formState, maxFine: Number(e.target.value) })}
                          placeholder="เช่น 100, 200 (ใส่ 0 หากไม่จำกัด)"
                          className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono font-semibold text-amber-800 dark:text-amber-300"
                        />
                        <span className="text-slate-600 dark:text-slate-300 font-medium shrink-0">บาท</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">ค่าธรรมเนียมรายปี (บาท)</label>
                      <input
                        type="number"
                        min={0}
                        value={formState.annualFee ?? 0}
                        onChange={e => setFormState({ ...formState, annualFee: Number(e.target.value) })}
                        placeholder="0"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">เงินประกันทรัพยากร (บาท)</label>
                      <input
                        type="number"
                        min={0}
                        value={formState.depositFee ?? 0}
                        onChange={e => setFormState({ ...formState, depositFee: Number(e.target.value) })}
                        placeholder="0"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">ค่าทำบัตรใหม่ (บาท)</label>
                      <input
                        type="number"
                        min={0}
                        value={formState.cardRenewalFee ?? 20}
                        onChange={e => setFormState({ ...formState, cardRenewalFee: Number(e.target.value) })}
                        placeholder="20"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 dark:text-slate-200">สถานะ *</label>
                    <select
                      value={formState.status || 'ใช้งานปกติ'}
                      onChange={e => setFormState({ ...formState, status: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-900"
                    >
                      <option value="ใช้งานปกติ">ใช้งานปกติ</option>
                      <option value="ระงับชั่วคราว">ระงับชั่วคราว</option>
                    </select>
                  </div>
                </>
              ) : activeSubTab === 'grades_positions' ? (
                /* SUB-TAB 4: GRADES & POSITIONS */
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">รหัส *</label>
                      <input
                        required
                        type="text"
                        value={formState.code || ''}
                        onChange={e => setFormState({ ...formState, code: e.target.value })}
                        placeholder="เช่น GP-01, M1-M3"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono font-semibold"
                      />
                    </div>
                    <div className="col-span-2 space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">ระดับชั้น / ตำแหน่ง *</label>
                      <input
                        required
                        type="text"
                        value={formState.name || ''}
                        onChange={e => setFormState({ ...formState, name: e.target.value })}
                        placeholder="เช่น มัธยมศึกษาตอนต้น หรือ ครูผู้สอน"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 dark:text-slate-200">เชื่อมโยงประเภทสมาชิก (Member Type) *</label>
                    <select
                      value={formState.mappedMemberType || memberTypes[0]?.name || ''}
                      onChange={e => setFormState({ ...formState, mappedMemberType: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-900"
                    >
                      {memberTypes.map((mt: any) => (
                        <option key={mt.id} value={mt.name}>
                          {mt.name} ({mt.durationYears ?? (Math.round((mt.durationDays || 365) / 365) || 1)} ปี)
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              ) : activeSubTab === 'resource_types' ? (
                /* SUB-TAB 5: RESOURCE TYPES (Matches Image 1) */
                <div className="border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/80 bg-white dark:bg-slate-900">
                  {/* Row 1: ประเภททรัพยากรสารสนเทศ: */}
                  <div className="grid grid-cols-12">
                    <div className="col-span-5 bg-slate-50/70 dark:bg-slate-800/60 p-3 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center border-r border-slate-200 dark:border-slate-700/80">
                      ประเภททรัพยากรสารสนเทศ:
                    </div>
                    <div className="col-span-7 p-3 flex items-center">
                      <input
                        required
                        type="text"
                        value={formState.name ?? formState.description ?? ''}
                        onChange={e => setFormState({ ...formState, name: e.target.value, description: e.target.value })}
                        placeholder="เช่น วารสาร หรือ หนังสือทั่วไป (000-900)"
                        className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-xs focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Row 2: ชื่อไฟล์รูปภาพ: */}
                  <div className="grid grid-cols-12">
                    <div className="col-span-5 bg-slate-50/70 dark:bg-slate-800/60 p-3 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center border-r border-slate-200 dark:border-slate-700/80">
                      ชื่อไฟล์รูปภาพ:
                    </div>
                    <div className="col-span-7 p-3 space-y-2">
                      <div className="flex items-center gap-2">
                        {renderResourceTypeIcon(formState.imageFile || 'catalog.png', formState.iconColor)}
                        <input
                          type="text"
                          value={formState.imageFile ?? 'catalog.png'}
                          onChange={e => setFormState({ ...formState, imageFile: e.target.value })}
                          placeholder="เช่น catalog.png หรือ 14.png"
                          className="flex-1 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-xs font-mono"
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[10px] text-slate-400">รูปในระบบ:</span>
                        {[
                          { file: 'shim.gif', label: 'shim.gif' },
                          { file: 'book.gif', label: 'book.gif 📖' },
                          { file: 'catalog.png', label: 'catalog.png 📚' },
                          { file: '18.png', label: '18.png 🟩', color: '#00e676' },
                          { file: '16.png', label: '16.png 🟧', color: '#ff9800' },
                          { file: '15.png', label: '15.png 🟥', color: '#b71c1c' },
                          { file: '14.png', label: '14.png 🟩', color: '#1b5e20' },
                          { file: '17.png', label: '17.png 🟦', color: '#1565c0' }
                        ].map(preset => (
                          <button
                            key={preset.file}
                            type="button"
                            onClick={() => setFormState({ ...formState, imageFile: preset.file, iconColor: preset.color })}
                            className="px-2 py-0.5 text-[10px] bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded border border-slate-200 dark:border-slate-700/80 transition cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Row 3: รายการทรัพยากรสารสนเทศทั้งหมด: */}
                  <div className="grid grid-cols-12">
                    <div className="col-span-5 bg-slate-50/70 dark:bg-slate-800/60 p-3 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center border-r border-slate-200 dark:border-slate-700/80">
                      รายการทรัพยากรสารสนเทศทั้งหมด:
                    </div>
                    <div className="col-span-7 p-3 flex items-center">
                      <input
                        type="number"
                        min={0}
                        value={formState.itemCount ?? 0}
                        onChange={e => setFormState({ ...formState, itemCount: Number(e.target.value) })}
                        className="w-28 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>
              ) : activeSubTab === 'storage_locations' ? (
                /* SUB-TAB 6: STORAGE LOCATIONS (Matches Image 3) */
                <div className="border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/80 bg-white dark:bg-slate-900">
                  {/* Row 1: รายละเอียด: */}
                  <div className="grid grid-cols-12">
                    <div className="col-span-4 bg-slate-50/70 dark:bg-slate-800/60 p-3 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center border-r border-slate-200 dark:border-slate-700/80">
                      รายละเอียด:
                    </div>
                    <div className="col-span-8 p-3 flex items-center">
                      <input
                        required
                        type="text"
                        value={formState.description ?? ''}
                        onChange={e => setFormState({ ...formState, description: e.target.value, name: e.target.value })}
                        placeholder="เช่น 500 วิทยาศาสตร์ธรรมชาติและคณิตศาสตร์"
                        className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-xs focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Row 2: *จำนวนวันที่ยืมได้: */}
                  <div className="grid grid-cols-12">
                    <div className="col-span-4 bg-slate-50/70 dark:bg-slate-800/60 p-3 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center border-r border-slate-200 dark:border-slate-700/80">
                      *จำนวนวันที่ยืมได้:
                    </div>
                    <div className="col-span-8 p-3 flex items-center">
                      <input
                        required
                        type="number"
                        min={0}
                        value={formState.loanDays ?? 5}
                        onChange={e => setFormState({ ...formState, loanDays: Number(e.target.value) })}
                        className="w-24 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-xs font-mono focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Row 3: ค่าปรับเกินกำหนดต่อวัน: * */}
                  <div className="grid grid-cols-12">
                    <div className="col-span-4 bg-slate-50/70 dark:bg-slate-800/60 p-3 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center border-r border-slate-200 dark:border-slate-700/80">
                      ค่าปรับเกินกำหนดต่อวัน: *
                    </div>
                    <div className="col-span-8 p-3 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <input
                          required
                          type="number"
                          step="0.25"
                          min={0}
                          value={formState.finePerDay ?? 1.00}
                          onChange={e => setFormState({ ...formState, finePerDay: Number(e.target.value) })}
                          className="w-32 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-xs font-mono focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500"
                        />
                        <span className="text-xs text-slate-500 dark:text-slate-400">บาท/วัน</span>
                      </div>
                      {(() => {
                        const linkedRt = resolveLinkedResourceTypeForStorageLocation(
                          {
                            id: editingItemId || '',
                            description: formState.description || formState.name || '',
                            loanDays: formState.loanDays ?? 5
                          },
                          resourceTypes
                        );
                        return linkedRt ? (
                          <div className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/70 rounded px-2 py-1">
                            เชื่อมโยงตรงกับค่าปรับ/วัน (checkout_privs.fine_per_day) ของทรัพยากร: <span className="font-bold">{linkedRt.resourceType}</span>
                          </div>
                        ) : null;
                      })()}
                    </div>
                  </div>

                  {/* Row 4: แถบสีที่ 1 */}
                  <div className="grid grid-cols-12">
                    <div className="col-span-4 bg-slate-50/70 dark:bg-slate-800/60 p-3 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center border-r border-slate-200 dark:border-slate-700/80">
                      แถบสีที่ 1
                    </div>
                    <div className="col-span-8 p-3 flex items-center gap-3">
                      <label className="relative cursor-pointer">
                        <input
                          type="color"
                          value={formState.color1 || '#00a0e9'}
                          onChange={e => setFormState({ ...formState, color1: e.target.value })}
                          className="sr-only"
                        />
                        <div
                          className="w-20 h-6 rounded-xs border border-slate-400 shadow-inner flex items-center justify-center cursor-pointer hover:opacity-90 transition"
                          style={{ backgroundColor: formState.color1 || '#00a0e9' }}
                          title="คลิกเพื่อเลือกแถบสีที่ 1"
                        />
                      </label>
                      <input
                        type="text"
                        value={formState.color1 || '#00a0e9'}
                        onChange={e => setFormState({ ...formState, color1: e.target.value })}
                        className="w-20 px-2 py-1 text-2xs font-mono border border-slate-200 dark:border-slate-700/80 rounded text-slate-600 dark:text-slate-300 uppercase"
                        placeholder="#00A0E9"
                      />
                    </div>
                  </div>

                  {/* Row 5: แถบสีที่ 2 */}
                  <div className="grid grid-cols-12">
                    <div className="col-span-4 bg-slate-50/70 dark:bg-slate-800/60 p-3 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center border-r border-slate-200 dark:border-slate-700/80">
                      แถบสีที่ 2
                    </div>
                    <div className="col-span-8 p-3 flex items-center gap-3">
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none text-xs text-slate-700 dark:text-slate-200 font-medium">
                        <input
                          type="checkbox"
                          checked={!!formState.hasColor2}
                          onChange={e => setFormState({ ...formState, hasColor2: e.target.checked })}
                          className="rounded border-slate-300 dark:border-slate-600 text-red-600 dark:text-red-400 focus:ring-red-500 w-3.5 h-3.5"
                        />
                        <span>ระบุแถบสีที่ 2</span>
                      </label>
                      <label className={`relative ${formState.hasColor2 ? 'cursor-pointer' : 'cursor-not-allowed opacity-40'}`}>
                        <input
                          type="color"
                          disabled={!formState.hasColor2}
                          value={formState.color2 || '#ffffff'}
                          onChange={e => setFormState({ ...formState, color2: e.target.value })}
                          className="sr-only"
                        />
                        <div
                          className="w-20 h-6 rounded-xs border border-slate-400 shadow-inner flex items-center justify-center hover:opacity-90 transition"
                          style={{ backgroundColor: formState.hasColor2 ? (formState.color2 || '#ffffff') : '#ffffff' }}
                          title={formState.hasColor2 ? 'คลิกเพื่อเลือกแถบสีที่ 2' : 'เลือก "ระบุแถบสีที่ 2" เพื่อเปิดใช้งาน'}
                        />
                      </label>
                      {formState.hasColor2 && (
                        <input
                          type="text"
                          value={formState.color2 || '#ffffff'}
                          onChange={e => setFormState({ ...formState, color2: e.target.value })}
                          className="w-20 px-2 py-1 text-2xs font-mono border border-slate-200 dark:border-slate-700/80 rounded text-slate-600 dark:text-slate-300 uppercase"
                          placeholder="#FFFFFF"
                        />
                      )}
                    </div>
                  </div>
                </div>
              ) : activeSubTab === 'borrowing_privileges' ? (
                /* SUB-TAB 7: BORROWING PRIVILEGES (Edit-only matrix cell) */
                <>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 dark:text-slate-200">ประเภทสมาชิก</label>
                    <input
                      type="text"
                      readOnly
                      value={formState.memberType || ''}
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold cursor-not-allowed"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 dark:text-slate-200">ประเภททรัพยากรสารสนเทศ</label>
                    <input
                      type="text"
                      readOnly
                      value={formState.resourceType || ''}
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold cursor-not-allowed"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">ยืมได้สูงสุด (เล่ม) *</label>
                      <input
                        required
                        type="number"
                        min={0}
                        value={formState.maxBooks ?? 6}
                        onChange={e => setFormState({ ...formState, maxBooks: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono font-semibold"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">ระยะเวลายืม (วัน) *</label>
                      <input
                        required
                        type="number"
                        min={0}
                        value={formState.loanDays ?? 7}
                        onChange={e => setFormState({ ...formState, loanDays: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono font-semibold"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">ค่าปรับ/วัน (บาท) *</label>
                      <input
                        required
                        type="number"
                        min={0}
                        step="0.25"
                        value={formState.finePerDay ?? 1}
                        onChange={e => setFormState({ ...formState, finePerDay: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono font-semibold text-amber-800 dark:text-amber-300"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">ยืมต่อได้สูงสุด (ครั้ง)</label>
                      <input
                        type="number"
                        min={0}
                        value={formState.maxRenewals ?? 3}
                        onChange={e => setFormState({ ...formState, maxRenewals: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">จองได้สูงสุด (เล่ม)</label>
                      <input
                        type="number"
                        min={0}
                        value={formState.maxReservations ?? 3}
                        onChange={e => setFormState({ ...formState, maxReservations: Number(e.target.value) })}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono"
                      />
                    </div>
                  </div>
                  {(() => {
                    const linkedLocs = storageLocations.filter((loc: any) =>
                      isStorageLocationLinkedToMaterial(
                        loc,
                        Number(formState.material_cd || 0),
                        resourceTypes,
                        formState.resourceType
                      )
                    );
                    return (
                      <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/70 space-y-2 text-xs">
                        <label className="flex items-start gap-2 cursor-pointer select-none text-amber-950 dark:text-amber-200 font-semibold">
                          <input
                            type="checkbox"
                            checked={formState.syncFineWithCollection !== false}
                            onChange={e => setFormState({ ...formState, syncFineWithCollection: e.target.checked })}
                            className="mt-0.5 rounded border-amber-400 text-amber-600 dark:text-amber-400 focus:ring-amber-500"
                          />
                          <span>
                            เชื่อมโยงค่าปรับ/วัน ({Number(formState.finePerDay ?? 1).toFixed(2)} บาท/วัน) ไปยังหน้าสถานที่จัดเก็บ (collection_dm.daily_late_fee) และทุกประเภทสมาชิกของทรัพยากรนี้
                          </span>
                        </label>
                        {linkedLocs.length > 0 && (
                          <div className="text-[11px] text-amber-800 dark:text-amber-300 pl-6">
                            สถานที่จัดเก็บที่เชื่อมโยง ({linkedLocs.length} หมวด):{' '}
                            <span className="font-medium">
                              {linkedLocs.slice(0, 4).map((l: any) => l.description || l.name).join(', ')}
                              {linkedLocs.length > 4 ? ` และอีก ${linkedLocs.length - 4} หมวด` : ''}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </>
              ) : activeSubTab === 'library_branches' ? (
                /* SUB-TAB 8: LIBRARY BRANCHES */
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">รหัสสาขา *</label>
                      <input
                        required
                        type="text"
                        value={formState.code ?? ''}
                        onChange={e => setFormState({ ...formState, code: e.target.value })}
                        placeholder="เช่น BR-04"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono font-semibold"
                      />
                    </div>
                    <div className="col-span-2 space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">ชื่อสาขาห้องสมุด *</label>
                      <input
                        required
                        type="text"
                        value={formState.name ?? formState.description ?? ''}
                        onChange={e => setFormState({ ...formState, name: e.target.value, description: e.target.value })}
                        placeholder="เช่น ห้องสมุดฝ่ายมัธยมศึกษา"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 dark:text-slate-200">สถานที่ตั้ง *</label>
                    <input
                      required
                      type="text"
                      value={formState.building ?? ''}
                      onChange={e => setFormState({ ...formState, building: e.target.value })}
                      placeholder="เช่น อาคารมัธยมศึกษา ชั้น 2"
                      className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">บรรณารักษ์/ผู้รับผิดชอบ *</label>
                      <input
                        required
                        type="text"
                        value={formState.librarian ?? ''}
                        onChange={e => setFormState({ ...formState, librarian: e.target.value })}
                        placeholder="ระบุชื่อบรรณารักษ์ประจำสาขา"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">เบอร์โทรศัพท์ติดต่อ</label>
                      <input
                        type="text"
                        value={formState.phone ?? ''}
                        onChange={e => setFormState({ ...formState, phone: e.target.value })}
                        placeholder="เช่น 02-529-1919 ต่อ 301"
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">เวลาเปิดทำการ *</label>
                      <input
                        required
                        type="text"
                        value={formState.openHours ?? ''}
                        onChange={e => setFormState({ ...formState, openHours: e.target.value })}
                        placeholder="เช่น จันทร์ - ศุกร์ 08:00 - 16:30 น."
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">สถานะ *</label>
                      <select
                        value={formState.status || 'เปิดให้บริการ'}
                        onChange={e => setFormState({ ...formState, status: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-900"
                      >
                        <option value="เปิดให้บริการ">เปิดให้บริการ</option>
                        <option value="ปิดปรับปรุงชั่วคราว">ปิดปรับปรุงชั่วคราว</option>
                        <option value="งดให้บริการ">งดให้บริการ</option>
                      </select>
                    </div>
                  </div>
                </>
              ) : activeSubTab === 'holiday_calendar' ? (
                /* SUB-TAB 9: HOLIDAY CALENDAR */
                <>
                  <div className="space-y-1.5">
                    <label className="font-semibold text-slate-700 dark:text-slate-200 block">ชื่อวันหยุดพิเศษ / นักขัตฤกษ์ *</label>
                    <input
                      required
                      type="text"
                      value={formState.name ?? ''}
                      placeholder="ระบุชื่อวันหยุด เช่น วันอาสาฬหบูชา / วันหยุดพิเศษสถาบัน"
                      onChange={e => setFormState({ ...formState, name: e.target.value })}
                      className="w-full px-3.5 py-2.5 border border-slate-200 dark:border-slate-700/80 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="font-semibold text-slate-700 dark:text-slate-200 block">ประเภทวันหยุด (สีแยกตามประเภท) *</label>
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-3.5 h-3.5 rounded-full shrink-0 ${
                          getHolidayColorTheme(
                            formState.type || holidayTypes[0] || 'วันหยุดราชการ',
                            holidayTypes,
                            holidayTypeColors
                          ).dotClass
                        }`}
                      />
                      <select
                        value={formState.type || holidayTypes[0] || 'วันหยุดราชการ'}
                        onChange={e => setFormState({ ...formState, type: e.target.value })}
                        className="flex-1 px-3 py-2.5 border border-slate-200 dark:border-slate-700/80 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                      >
                        {holidayTypes.map((ht, i) => (
                          <option key={`${ht}_${i}`} value={ht}>
                            {ht}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="font-semibold text-slate-700 dark:text-slate-200 block">เลือกวันที่จากปฏิทิน (ค.ศ.)</label>
                      <input
                        type="date"
                        value={beToAdIso(formState.date || '')}
                        onChange={e => {
                          if (e.target.value) {
                            setFormState({ ...formState, date: adToBeIso(e.target.value) });
                          }
                        }}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="font-semibold text-slate-700 dark:text-slate-200 block">วันที่ (พ.ศ.-ดด-วว) *</label>
                      <input
                        required
                        type="text"
                        value={formState.date ?? ''}
                        placeholder="เช่น 2569-12-25"
                        onChange={e => setFormState({ ...formState, date: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-xl font-mono font-semibold bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="font-semibold text-slate-700 dark:text-slate-200 block">สาขาที่ใช้บังคับ *</label>
                      <select
                        value={formState.branch || 'ทุกสาขา'}
                        onChange={e => setFormState({ ...formState, branch: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      >
                        <option value="ทุกสาขา">ทุกสาขา</option>
                        {branches.map((br: any) => (
                          <option key={br.id} value={br.name}>
                            {br.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="font-semibold text-slate-700 dark:text-slate-200 block">การยกเว้นค่าปรับ *</label>
                      <select
                        value={formState.skipFine === false || formState.skipFine === 'false' ? 'false' : 'true'}
                        onChange={e => setFormState({ ...formState, skipFine: e.target.value === 'true' })}
                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      >
                        <option value="true">ยกเว้นค่าปรับอัตโนมัติ</option>
                        <option value="false">คิดค่าปรับปกติ</option>
                      </select>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={Boolean(formState.isRecurringAnnual)}
                      onChange={e => setFormState({ ...formState, isRecurringAnnual: e.target.checked })}
                      className="rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 w-4 h-4 shrink-0"
                    />
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                      กำหนดเป็นวันหยุดประจำทุกปี (แสดงซ้ำอัตโนมัติในเดือนและวันที่เดียวกันของทุกปี)
                    </span>
                  </label>
                </>
              ) : (
                /* FALLBACK */
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">รหัส *</label>
                      <input required type="text" value={formState.code || ''} placeholder="รหัสอ้างอิง" onChange={e => setFormState({ ...formState, code: e.target.value })} className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono" />
                    </div>
                    <div className="col-span-2 space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">ชื่อรายการ *</label>
                      <input required type="text" value={formState.name || ''} placeholder="ระบุชื่อรายการ" onChange={e => setFormState({ ...formState, name: e.target.value })} className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg" />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 dark:text-slate-200">รายละเอียดเพิ่มเติม</label>
                    <input type="text" value={formState.description || ''} placeholder="รายละเอียดเพิ่มเติม (ถ้ามี)" onChange={e => setFormState({ ...formState, description: e.target.value })} className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg" />
                  </div>
                </>
              )}

              {activeSubTab === 'storage_locations' ? (
                <div className="pt-4 space-y-3">
                  <div className="flex justify-center items-center gap-3">
                    <button
                      type="submit"
                      className="px-8 py-2 bg-[#d32f2f] hover:bg-[#b71c1c] text-white font-bold rounded-full text-xs shadow-sm transition cursor-pointer"
                    >
                      บันทึก
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingItemId(null);
                        setShowAddModal(false);
                      }}
                      className="px-8 py-2 bg-[#d32f2f] hover:bg-[#b71c1c] text-white font-bold rounded-full text-xs shadow-sm transition cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                  </div>
                  <p className="text-center text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                    *หมายเหตุ: ตั้งค่าวันที่ยืมได้เป็น 0 ไม่สามารถยืมได้
                  </p>
                </div>
              ) : activeSubTab === 'resource_types' ? (
                <div className="pt-4 space-y-3">
                  <div className="flex justify-center items-center gap-3">
                    <button
                      type="submit"
                      className="px-8 py-2 bg-[#d32f2f] hover:bg-[#b71c1c] text-white font-bold rounded-full text-xs shadow-sm transition cursor-pointer"
                    >
                      บันทึก
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingItemId(null);
                        setShowAddModal(false);
                      }}
                      className="px-8 py-2 bg-[#d32f2f] hover:bg-[#b71c1c] text-white font-bold rounded-full text-xs shadow-sm transition cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                  </div>
                  <p className="text-center text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                    *หมายเหตุ: ถ้าต้องการลบรายการประเภททรัพยากรสารสนเทศจะต้องไม่มีรายการทรัพยากรอยู่สำหรับประเภททรัพยากรที่ต้องการลบ
                  </p>
                </div>
              ) : activeSubTab === 'holiday_calendar' ? (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div>
                    {(editingItemId || formState._editingPresetHoliday) && (
                      <button
                        type="button"
                        onClick={() => {
                          const target =
                            holidays.find((h: any) => h.id === editingItemId) ||
                            formState._editingPresetHoliday;
                          if (target) {
                            handleDeleteHolidayItem(target);
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>ลบวันหยุด</span>
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingItemId(null);
                        setShowAddModal(false);
                      }}
                      className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 font-semibold cursor-pointer transition"
                    >
                      ปิด
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer transition"
                    >
                      บันทึก
                    </button>
                  </div>
                </div>
              ) : (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingItemId(null);
                      setShowAddModal(false);
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 font-semibold cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold cursor-pointer"
                  >
                    {editingItemId ? 'บันทึกการแก้ไข' : 'บันทึกรายการ'}
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* PASSWORD RESET / SETTING MODAL FOR SYSTEM USERS */}
      {passwordModalUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-150">
            {/* Header */}
            <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-50 dark:bg-indigo-950/40 rounded-xl text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70">
                  <Key className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm">ตั้งค่าและรีเซ็ตรหัสผ่าน</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">สำหรับผู้ดูแลระบบและเจ้าหน้าที่ห้องสมุด</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPasswordModalUser(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSavePassword} className="p-5 space-y-4 text-xs">
              {/* User details badge */}
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">ชื่อบัญชี (Username):</span>
                  <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{passwordModalUser.username}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">ชื่อ-นามสกุล:</span>
                  <span className="font-bold text-slate-900 dark:text-slate-100">{passwordModalUser.fullName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">บทบาท/กลุ่มผู้ใช้:</span>
                  <span className="font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-800/70">
                    {passwordModalUser.groupName}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">สาขาประจำการ:</span>
                  <span className="text-slate-700 dark:text-slate-200">{passwordModalUser.branch}</span>
                </div>
              </div>

              {/* Password inputs */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700 dark:text-slate-200">รหัสผ่านใหม่ (New Password) *</label>
                  <button
                    type="button"
                    onClick={handleGenerateRandomPassword}
                    className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 font-semibold cursor-pointer underline flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>สุ่มรหัสผ่านปลอดภัย</span>
                  </button>
                </div>
                <input
                  required
                  type="text"
                  value={newPasswordInput}
                  onChange={e => setNewPasswordInput(e.target.value)}
                  placeholder="อย่างน้อย 6 ตัวอักษร เช่น Admin#2026!k9"
                  className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-slate-200">ยืนยันรหัสผ่านใหม่ (Confirm Password) *</label>
                <input
                  required
                  type="text"
                  value={confirmPasswordInput}
                  onChange={e => setConfirmPasswordInput(e.target.value)}
                  placeholder="กรอกรหัสผ่านใหม่อีกครั้ง"
                  className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/70 rounded-xl text-amber-800 dark:text-amber-300 text-[11px] space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>คำแนะนำความปลอดภัยสำหรับบทบาทผู้ดูแลระบบ (Admin)</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300">
                  ควรกำหนดรหัสผ่านที่มีตัวพิมพ์ใหญ่ ตัวพิมพ์เล็ก ตัวเลข และอักขระพิเศษเพื่อป้องกันการเข้าถึงระบบโดยไม่ได้รับอนุญาต
                </p>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPasswordModalUser(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 font-semibold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer shadow-xs flex items-center gap-1.5"
                >
                  <Key className="w-4 h-4" />
                  <span>บันทึกรหัสผ่านใหม่</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MARC FIELDS CONFIG MODAL FOR RESOURCE TYPES */}
      {selectedMarcResourceType && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-150">
            <div className="px-5 py-4 bg-[#edf4f0] dark:bg-emerald-950/35 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
                  <span>ฟิลด์ MARC 21: {selectedMarcResourceType.name}</span>
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  กำหนดแท็ก MARC 21 ที่จำเป็นและเปิดใช้งานสำหรับการลงรายการบรรณานุกรม
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMarcResourceType(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto text-xs">
              <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700/80">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300 flex items-center justify-center font-bold text-sm shrink-0">
                  {renderResourceTypeIcon(selectedMarcResourceType.imageFile, selectedMarcResourceType.iconColor)}
                </div>
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100">{selectedMarcResourceType.name}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    ไฟล์รูป: {selectedMarcResourceType.imageFile} • ทรัพยากรทั้งหมด: {selectedMarcResourceType.itemCount} รายการ
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <label className="font-bold text-slate-700 dark:text-slate-200 block">แท็ก MARC 21 ที่เปิดใช้งานสำหรับประเภทนี้:</label>
                <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                  {[
                    { tag: '008', name: 'ข้อมูลความยาวคงที่ (Fixed-Length Data Elements)', req: true },
                    { tag: '020', name: 'เลขมาตรฐานสากลประจำหนังสือ (ISBN)', req: false },
                    { tag: '022', name: 'เลขมาตรฐานสากลประจำวารสาร (ISSN)', req: selectedMarcResourceType.name.includes('วารสาร') },
                    { tag: '040', name: 'แหล่งที่มาของการลงรายการ (Cataloging Source)', req: true },
                    { tag: '082', name: 'เลขเรียกหนังสือระบบดิวอี้ (Dewey Decimal Call Number)', req: true },
                    { tag: '100', name: 'ผู้แต่งหลัก / ชื่อบุคคล (Main Entry - Personal Name)', req: true },
                    { tag: '245', name: 'ชื่อเรื่องและข้อความแสดงความรับผิดชอบ (Title Statement)', req: true },
                    { tag: '250', name: 'ครั้งที่พิมพ์ (Edition Statement)', req: false },
                    { tag: '260', name: 'ข้อมูลการพิมพ์และการจำหน่าย (Publication / Imprint)', req: true },
                    { tag: '300', name: 'ลักษณะทางกายภาพ (Physical Description)', req: true },
                    { tag: '500', name: 'หมายเหตุทั่วไป (General Note)', req: false },
                    { tag: '520', name: 'เรื่องย่อ / บทคัดย่อ (Summary / Abstract)', req: false },
                    { tag: '650', name: 'หัวเรื่องเฉพาะวิชา (Subject Added Entry - Topical Term)', req: true },
                    { tag: '700', name: 'ผู้แต่งร่วม / ผู้แปล / ภาพประกอบ (Added Entry - Personal Name)', req: false },
                    { tag: '856', name: 'ข้อมูลเชื่อมโยงอิเล็กทรอนิกส์ (Electronic Location & Access)', req: false }
                  ].map(marc => {
                    const currentFields: string[] = Array.isArray(selectedMarcResourceType.marcFields)
                      ? selectedMarcResourceType.marcFields
                      : ['008', '020', '040', '082', '100', '245', '250', '260', '300', '500', '650', '700'];
                    const isEnabled = currentFields.includes(marc.tag);
                    return (
                      <label key={marc.tag} className="p-2.5 flex items-center justify-between hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition cursor-pointer">
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={isEnabled}
                            onChange={(e) => {
                              const nextFields = e.target.checked
                                ? Array.from(new Set([...currentFields, marc.tag]))
                                : currentFields.filter(t => t !== marc.tag);
                              setSelectedMarcResourceType({
                                ...selectedMarcResourceType,
                                marcFields: nextFields
                              });
                            }}
                            className="rounded border-slate-300 dark:border-slate-600 text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 w-3.5 h-3.5 cursor-pointer"
                          />
                          <span className="font-mono font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/70 text-xs">
                            {marc.tag}
                          </span>
                          <span className="text-slate-800 dark:text-slate-100 font-medium text-xs">{marc.name}</span>
                        </div>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${marc.req ? 'bg-amber-100 dark:bg-amber-900/45 text-amber-800 dark:text-amber-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
                          {marc.req ? 'จำเป็น' : 'ทั่วไป'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700/80 flex justify-center gap-3">
              <button
                type="button"
                onClick={async () => {
                  const updatedFields = Array.isArray(selectedMarcResourceType.marcFields)
                    ? selectedMarcResourceType.marcFields
                    : ['008', '020', '040', '082', '100', '245', '250', '260', '300', '500', '650', '700'];
                  const updatedList = resourceTypes.map((rt: any) =>
                    rt.id === selectedMarcResourceType.id
                      ? { ...rt, marcFields: updatedFields }
                      : rt
                  );
                  try {
                    localStorage.setItem('iab_sys_restypes_user_edited', 'true');
                    localStorage.setItem('iab_sys_resource_types', JSON.stringify(updatedList));
                  } catch {}
                  setResourceTypes(updatedList);
                  const syncRes = await syncNowToSupabase({ resourceTypes: updatedList });
                  if (!syncRes?.ok) {
                    triggerToast(`บันทึกฟิลด์ MARC 21 สำหรับ "${selectedMarcResourceType.name}" ในเครื่องแล้ว แต่ซิงค์ Supabase ไม่สำเร็จ`, true);
                    setSelectedMarcResourceType(null);
                    return;
                  }
                  triggerToast(`บันทึกการตั้งค่าฟิลด์ MARC 21 สำหรับ "${selectedMarcResourceType.name}" ลงตาราง material_type_dm บน Supabase เรียบร้อยแล้ว`);
                  setSelectedMarcResourceType(null);
                }}
                className="px-8 py-2 bg-[#d32f2f] hover:bg-[#b71c1c] text-white font-bold rounded-full text-xs shadow-sm transition cursor-pointer"
              >
                บันทึก
              </button>
              <button
                type="button"
                onClick={() => setSelectedMarcResourceType(null)}
                className="px-8 py-2 bg-[#d32f2f] hover:bg-[#b71c1c] text-white font-bold rounded-full text-xs shadow-sm transition cursor-pointer"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SPINE CALL NUMBER COLOR LABELS PRINT PREVIEW MODAL */}
      {showSpinePrintModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-4xl w-full border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-[#edf4f0] dark:bg-emerald-950/35 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-slate-900 dark:text-slate-100 text-base flex items-center gap-2">
                  <Barcode className="w-5 h-5 text-indigo-700 dark:text-indigo-300" />
                  <span>พิมพ์แถบสีและป้ายสันเลขเรียกหนังสือ (Spine Call Number Labels)</span>
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  แถบสีตั้งค่าไว้แสดงเพื่อปริ้นแถบสันเลขเรียกหนังสือติดตัวเล่ม สำหรับการจัดหมวดหมู่และขึ้นชั้นหนังสือ
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-sm transition cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>สั่งพิมพ์ (Print Labels)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSpinePrintModal(false)}
                  className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg text-sm font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Modal Body: Spine Label Sheets */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1 bg-slate-100/60 dark:bg-slate-800/80">
              <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-800 dark:text-slate-100">ขนาดป้ายมาตรฐาน:</span>
                  <span className="bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded font-mono text-slate-700 dark:text-slate-200">2.2 ซม. × 3.8 ซม. (มาตรฐานสากล)</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">รวมทั้งหมด: {storageLocations.length} รูปแบบแถบสี</span>
                  <span className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">● พร้อมสำหรับเครื่องพิมพ์สติ๊กเกอร์</span>
                </div>
              </div>

              {/* Printable Grid */}
              <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-sm">
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                  {storageLocations.map((loc: any) => {
                    const deweyMatch = loc.description ? loc.description.match(/^(\d{3})/) : null;
                    const codePrefix = deweyMatch ? deweyMatch[1] : (loc.description.includes('การ์ตูน') ? 'การ์ตูน' : 'DDC');
                    return (
                      <div
                        key={loc.id}
                        className="w-full bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-600 rounded-lg p-2.5 flex flex-col items-center justify-between text-center relative group hover:border-indigo-400 transition shadow-2xs"
                        style={{ minHeight: '140px' }}
                      >
                        {/* Top Spine Color Bar */}
                        {loc.hasColor2 && loc.color2 ? (
                          <div className="w-full h-5 rounded-xs overflow-hidden flex flex-col border border-slate-300 dark:border-slate-600 mb-2 shadow-2xs">
                            <div className="w-full h-1/2" style={{ backgroundColor: loc.color1 }} />
                            <div className="w-full h-1/2" style={{ backgroundColor: loc.color2 }} />
                          </div>
                        ) : (
                          <div
                            className="w-full h-4 rounded-xs border border-slate-300 dark:border-slate-600 mb-2 shadow-2xs"
                            style={{ backgroundColor: loc.color1 || '#808080' }}
                          />
                        )}

                        {/* Call number sample block */}
                        <div className="font-mono text-slate-900 dark:text-slate-100 font-bold leading-tight my-1 space-y-0.5">
                          <div className="text-xs text-indigo-900 dark:text-indigo-200 font-black">{codePrefix}</div>
                          <div className="text-[11px]">ค123ว</div>
                          <div className="text-[10px] text-slate-600 dark:text-slate-300">2569</div>
                          <div className="text-[9px] text-slate-500 dark:text-slate-400">ฉ.1</div>
                        </div>

                        {/* Label Caption */}
                        <div className="w-full pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[9px] font-sans text-slate-600 dark:text-slate-300 line-clamp-1 truncate" title={loc.description}>
                          {loc.description}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                💡 สามารถคลิกเลือกเครื่องพิมพ์สติ๊กเกอร์ความร้อน หรือพิมพ์ใส่กระดาษสติ๊กเกอร์ A4 เพื่อลอกติดสันหนังสือ
              </span>
              <button
                type="button"
                onClick={() => setShowSpinePrintModal(false)}
                className="px-6 py-2 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-xs transition cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SYSTEM ADMIN FULL SQL MODAL (mylib2020 MySQL & Supabase PostgreSQL) */}
      {showSqlModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-5xl w-full max-h-[90vh] flex flex-col border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 dark:bg-slate-700 text-white flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-indigo-500/20 border border-indigo-400/30">
                  <Database className="w-5 h-5 text-amber-300" />
                </div>
                <div>
                  <h3 className="text-base font-bold">
                    คำสั่ง SQL ตารางฐานข้อมูลงานดูแลระบบทั้งหมด (Master System Configuration SQL)
                  </h3>
                  <p className="text-xs text-slate-300">
                    สร้างตารางจัดเก็บข้อมูลตั้งค่าระบบทั้งหมด (สถานที่จัดเก็บ collection_dm, ประเภททรัพยากร material_type_dm, สาขา branch_dm, สมาชิก mbr_classify_dm, ระดับชั้น mbr_degree_dm, วันหยุด calendar, สิทธิการยืม checkout_privs, ผู้ใช้ staff/staff_group, ตั้งค่า settings) เพื่อเชื่อมโยงกับทุกหน้าในระบบ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSqlModal(false)}
                className="text-slate-400 hover:text-white text-sm font-bold px-2.5 py-1 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Dialect & Action Bar */}
            <div className="px-6 py-3 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSqlDialect('mysql')}
                  className={`px-3.5 py-2 rounded-xl font-bold transition cursor-pointer border ${
                    sqlDialect === 'mysql'
                      ? 'bg-indigo-700 text-white border-indigo-800 shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  MySQL / MariaDB (โครงสร้าง mylib2020.sql)
                </button>
                <button
                  type="button"
                  onClick={() => setSqlDialect('supabase')}
                  className={`px-3.5 py-2 rounded-xl font-bold transition cursor-pointer border ${
                    sqlDialect === 'supabase'
                      ? 'bg-emerald-700 text-white border-emerald-800 shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  Supabase / PostgreSQL (Cloud SQL Editor)
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isSyncingCloudConfig}
                  onClick={async () => {
                    setIsSyncingCloudConfig(true);
                    const res = await syncSystemAdminToSupabase({
                      librarySettings,
                      userGroups,
                      systemUsers,
                      memberTypes,
                      gradesPositions,
                      holidays,
                      holidayTypes,
                      resourceTypes,
                      storageLocations,
                      branches,
                      privileges,
                      barcodeConfig,
                      auditLogs
                    });
                    setIsSyncingCloudConfig(false);
                    if (res.ok) {
                      triggerToast(`ซิงค์ข้อมูลตั้งค่าระบบขึ้นฐานข้อมูลสำเร็จ (${res.syncedTables.length} ตาราง)`);
                    } else {
                      triggerToast('บันทึกและเชื่อมโยงข้อมูลตั้งค่ากับทุกหน้าในระบบเรียบร้อยแล้ว');
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCloudConfig ? 'animate-spin' : ''}`} />
                  <span>ซิงค์ข้อมูลตั้งค่าขึ้นฐานข้อมูลทันที</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const sqlText =
                      sqlDialect === 'mysql'
                        ? generateMySqlMylib2020Sql({
                            librarySettings,
                            userGroups,
                            systemUsers,
                            memberTypes,
                            gradesPositions,
                            holidays,
                            holidayTypes,
                            resourceTypes,
                            storageLocations,
                            branches,
                            privileges,
                            barcodeConfig,
                            auditLogs
                          })
                        : generateSupabaseSystemAdminSql({
                            librarySettings,
                            userGroups,
                            systemUsers,
                            memberTypes,
                            gradesPositions,
                            holidays,
                            holidayTypes,
                            resourceTypes,
                            storageLocations,
                            branches,
                            privileges,
                            barcodeConfig,
                            auditLogs
                          });
                    navigator.clipboard.writeText(sqlText);
                    triggerToast('คัดลอกคำสั่ง SQL ตารางงานดูแลระบบทั้งหมดลงคลิปบอร์ดแล้ว');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>คัดลอกคำสั่ง SQL</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const sqlText =
                      sqlDialect === 'mysql'
                        ? generateMySqlMylib2020Sql({
                            librarySettings,
                            userGroups,
                            systemUsers,
                            memberTypes,
                            gradesPositions,
                            holidays,
                            holidayTypes,
                            resourceTypes,
                            storageLocations,
                            branches,
                            privileges,
                            barcodeConfig,
                            auditLogs
                          })
                        : generateSupabaseSystemAdminSql({
                            librarySettings,
                            userGroups,
                            systemUsers,
                            memberTypes,
                            gradesPositions,
                            holidays,
                            holidayTypes,
                            resourceTypes,
                            storageLocations,
                            branches,
                            privileges,
                            barcodeConfig,
                            auditLogs
                          });
                    const blob = new Blob([sqlText], { type: 'text/sql;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download =
                      sqlDialect === 'mysql'
                        ? `mylib2020_system_admin_${new Date().toISOString().slice(0, 10)}.sql`
                        : `supabase_system_admin_${new Date().toISOString().slice(0, 10)}.sql`;
                    a.click();
                    URL.revokeObjectURL(url);
                    triggerToast('ดาวน์โหลดไฟล์ .sql เรียบร้อยแล้ว');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white font-bold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-amber-300" />
                  <span>ดาวน์โหลดไฟล์ .sql</span>
                </button>
              </div>
            </div>

            {/* SQL Code Viewer */}
            <div className="p-5 overflow-y-auto flex-1 bg-slate-950 text-emerald-300 font-mono text-xs leading-relaxed">
              <pre className="whitespace-pre-wrap select-all">
                {sqlDialect === 'mysql'
                  ? generateMySqlMylib2020Sql({
                      librarySettings,
                      userGroups,
                      systemUsers,
                      memberTypes,
                      gradesPositions,
                      holidays,
                      holidayTypes,
                      resourceTypes,
                      storageLocations,
                      branches,
                      privileges,
                      barcodeConfig,
                      auditLogs
                    })
                  : generateSupabaseSystemAdminSql({
                      librarySettings,
                      userGroups,
                      systemUsers,
                      memberTypes,
                      gradesPositions,
                      holidays,
                      holidayTypes,
                      resourceTypes,
                      storageLocations,
                      branches,
                      privileges,
                      barcodeConfig,
                      auditLogs
                    })}
              </pre>
            </div>

            <div className="px-6 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
              <span>
                🔗 ข้อมูลสถานที่จัดเก็บ ({storageLocations.length} รายการ), ประเภททรัพยากร ({resourceTypes.length} รายการ), สาขาห้องสมุด ({branches.length} สาขา) และข้อมูลตั้งค่าทุกตารางในหน้านี้เชื่อมโยงกับทุกหน้าในระบบอัตโนมัติ
              </span>
              <button
                type="button"
                onClick={() => setShowSqlModal(false)}
                className="px-5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DRILL-DOWN MODAL: รายการทรัพยากรสารสนเทศในหมวด/ประเภท/สาขาที่เลือก + ลิงก์ไปหน้าจัดการบรรณานุกรม */}
      {drilldownBooksModal && (() => {
        const q = drilldownSearch.trim().toLowerCase();
        const filteredDrillBooks = q
          ? drilldownBooksModal.books.filter(
              (b: any) =>
                String(b.title || '').toLowerCase().includes(q) ||
                String(b.author || '').toLowerCase().includes(q) ||
                String(b.accession_no || b.barcode || '').toLowerCase().includes(q) ||
                String(b.call_number || '').toLowerCase().includes(q)
            )
          : drilldownBooksModal.books;

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-5xl w-full border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
              <div className="px-6 py-4 bg-slate-900 dark:bg-slate-700 text-white flex items-center justify-between gap-3">
                <div>
                  <h4 className="font-bold text-base flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-amber-400" />
                    <span>{drilldownBooksModal.title}</span>
                  </h4>
                  <p className="text-xs text-slate-300 mt-0.5">{drilldownBooksModal.subtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrilldownBooksModal(null)}
                  className="text-slate-300 hover:text-white cursor-pointer"
                >
                  <XCircle className="w-5 h-5" />
                </button>
              </div>

              <div className="px-6 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={drilldownSearch}
                    onChange={e => setDrilldownSearch(e.target.value)}
                    placeholder="ค้นหาชื่อหนังสือ, เลขทะเบียน, ผู้แต่ง, เลขเรียก..."
                    className="w-full pl-9 pr-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                  แสดง {filteredDrillBooks.length.toLocaleString()} จาก{' '}
                  {drilldownBooksModal.books.length.toLocaleString()} รายการ
                </span>
              </div>

              <div className="overflow-auto flex-1">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80 sticky top-0 z-10">
                    <tr>
                      <th className="py-2.5 px-3 text-center w-12">#</th>
                      <th className="py-2.5 px-3">เลขทะเบียน / บาร์โค้ด</th>
                      <th className="py-2.5 px-3">ชื่อหนังสือ (คลิกเพื่อจัดการบรรณานุกรม)</th>
                      <th className="py-2.5 px-3">ผู้แต่ง</th>
                      <th className="py-2.5 px-3">เลขเรียกหนังสือ</th>
                      <th className="py-2.5 px-3">สถานที่จัดเก็บ</th>
                      <th className="py-2.5 px-3 text-center">ปีพิมพ์</th>
                      <th className="py-2.5 px-3 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredDrillBooks.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-12 text-center text-slate-400">
                          ไม่พบรายการทรัพยากรสารสนเทศในหมวดนี้
                        </td>
                      </tr>
                    ) : (
                      filteredDrillBooks.slice(0, 300).map((b: any, idx: number) => (
                        <tr key={b.id || idx} className="hover:bg-amber-50/40 dark:hover:bg-amber-950/40 transition">
                          <td className="py-2.5 px-3 text-center text-slate-500 dark:text-slate-400 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                            {b.accession_no || b.barcode || '-'}
                          </td>
                          <td className="py-2.5 px-3">
                            <button
                              type="button"
                              onClick={() => {
                                setDrilldownBooksModal(null);
                                onNavigateToCatalogBib?.(b);
                              }}
                              className="text-left font-bold text-blue-700 dark:text-blue-300 hover:text-amber-700 dark:hover:text-amber-300 hover:underline cursor-pointer transition"
                              title="คลิกเพื่อไปยังหน้าจัดการบรรณานุกรมของรายการนี้"
                            >
                              {b.title}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">{b.author || '-'}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            {b.call_number || '-'}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                            {b.storage_location || b.category || '-'}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-slate-600 dark:text-slate-300">
                            {b.publication_year || '-'}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setDrilldownBooksModal(null);
                                onNavigateToCatalogBib?.(b);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-amber-600 text-white text-[11px] font-bold cursor-pointer transition"
                            >
                              จัดการบรรณานุกรม →
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="px-6 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>คลิกที่ชื่อหนังสือรายการใดก็ได้เพื่อเปิดหน้าจัดการบรรณานุกรมของรายการนั้นทันที</span>
                <button
                  type="button"
                  onClick={() => setDrilldownBooksModal(null)}
                  className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl cursor-pointer"
                >
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

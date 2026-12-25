import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Book,
  Search,
  Camera,
  FileSpreadsheet,
  BarChart3,
  Settings,
  Sliders,
  ChevronRight,
  ChevronDown,
  BookOpen,
  Sparkles,
  RefreshCw,
  ScanLine,
  Upload,
  Plus,
  FileDown,
  Database,
  Users,
  UserCheck,
  Award,
  GraduationCap,
  Calendar,
  MapPin,
  Building2,
  ShieldCheck,
  Barcode,
  Clock,
  Layers,
  LayoutGrid,
  FileText,
  TrendingUp,
  Folder,
  ArrowLeftRight,
  Flag,
  Bell,
  User,
  LogOut,
  CheckCircle2,
  ListFilter,
  Tag,
  Compass,
  PanelLeftClose,
  PanelLeftOpen,
  Trash2,
  AlertTriangle,
  CreditCard,
  History,
  ArrowLeft,
  Printer,
  UserPlus,
  UserX,
  Edit3,
  RotateCcw,
  Newspaper,
  Globe,
  Monitor,
  ShoppingCart,
  PackageCheck,
  Wallet,
  Calculator,
  Receipt,
  Ban,
  Home,
  MessageSquare,
  QrCode,
  Wrench,
  Palette,
  ClipboardCheck,
  Trophy,
  Boxes,
  FileArchive,
  BookPlus,
  DoorOpen
} from 'lucide-react';
import { SystemAdminSubTab } from './SystemAdminPanel';
import { SystemScreenConfig } from '../types/systemAdminPortal';
import { MenuPermissionKey, mapMainTabToMenuKey } from '../utils/menuPermissions';

export type MainTabType = 'home' | 'catalog' | 'circulation' | 'scanner' | 'marc21' | 'admin' | 'acquisition' | 'system_admin' | 'reports';

export const REPORT_FINANCE_SUB_IDS: string[] = [
  'fin_cashflow',
  'fin_daily_closing',
  'fin_history',
  'pos_notices',
  'pos_overdue_14',
  'pos_receipts',
  'pos_void_waiver'
];

export interface SubMenuItem {
  id: string;
  label: string;
  mainTab: MainTabType;
  actionType:
    | 'home_view'
    | 'catalog_filter'
    | 'catalog_ddc'
    | 'catalog_action'
    | 'circulation_action'
    | 'scanner_mode'
    | 'marc21_action'
    | 'admin_action'
    | 'acquisition_view'
    | 'system_admin_subtab'
    | 'reports_view';
  payload?: string;
  iconName?: string;
  children?: SubMenuItem[];
}

export interface SubMenuGroup {
  id: string;
  label: string;
  items: SubMenuItem[];
}

export interface MainMenuNode {
  id: MainTabType;
  label: string;
  shortBrand: string;
  subtitle: string;
  groups: SubMenuGroup[];
}

export const SET_A_IDS = [
  'adm_manage_bib',
  'adm_edit_bib',
  'adm_edit_marc',
  'adm_bib_history',
  'adm_add_copy',
  'adm_edit_copy',
  'adm_reservations',
  'adm_delete_bib',
  'adm_back'
];

export const MEMBER_DETAIL_SUB_IDS = [
  'mbr_info',
  'mbr_edit',
  'mbr_delete',
  'mbr_account',
  'mbr_lost_items',
  'mbr_history',
  'mbr_private_chat',
  'mbr_back'
];

export const MEMBER_MGMT_SUB_IDS = [
  'mbr_add',
  'mbr_print_card',
  'mbr_import',
  'mbr_bulk_status',
  'mbr_cancel',
  'mbr_list'
];

export const MULTI_LEVEL_MENU_TREE: MainMenuNode[] = [
  {
    id: 'home',
    label: 'หน้าแรก',
    shortBrand: 'หน้าแรกห้องสมุด',
    subtitle: 'พอร์ทัล OPAC & บริการเข้าใช้',
    groups: [
      {
        id: 'home_grp_main',
        label: 'เมนูหลักหน้าแรก (Home Portal)',
        items: [
          {
            id: 'home_overview',
            label: 'หน้าแรก',
            mainTab: 'home',
            actionType: 'home_view',
            payload: 'OVERVIEW',
            iconName: 'home'
          },
          {
            id: 'home_daily_alerts',
            label: 'รายการแจ้งเตือนรายวัน',
            mainTab: 'home',
            actionType: 'home_view',
            payload: 'DAILY_ALERTS',
            iconName: 'bell'
          },
          {
            id: 'home_opac',
            label: 'สืบค้นทรัพยากร (OPAC)',
            mainTab: 'home',
            actionType: 'home_view',
            payload: 'OPAC',
            iconName: 'search'
          },
          {
            id: 'home_attendance',
            label: 'สถิติผู้เข้าใช้บริการห้องสมุด',
            mainTab: 'home',
            actionType: 'home_view',
            payload: 'ATTENDANCE',
            iconName: 'user_check'
          },
          {
            id: 'home_computer',
            label: 'ลงชื่อใช้บริการคอมพิวเตอร์',
            mainTab: 'home',
            actionType: 'home_view',
            payload: 'COMPUTER',
            iconName: 'monitor'
          }
        ]
      }
    ]
  },
  {
    id: 'catalog',
    label: 'หนังสือทั้งหมด',
    shortBrand: 'หนังสือทั้งหมด',
    subtitle: 'ระบบสืบค้นบรรณานุกรม',
    groups: [
      {
        id: 'cat_grp_main',
        label: 'เมนูหลัก (Main Menu)',
        items: [
          {
            id: 'cat_all',
            label: 'รายการหนังสือทั้งหมด',
            mainTab: 'catalog',
            actionType: 'catalog_filter',
            payload: 'ALL',
            iconName: 'grid'
          },
          {
            id: 'cat_ready',
            label: 'หนังสือพร้อมให้บริการ',
            mainTab: 'catalog',
            actionType: 'catalog_filter',
            payload: 'พร้อมให้บริการ',
            iconName: 'file_clock'
          },
          {
            id: 'cat_sort_options',
            label: 'การจัดเรียงลำดับข้อมูล',
            mainTab: 'catalog',
            actionType: 'catalog_filter',
            payload: 'SORT_TITLE',
            iconName: 'analytic',
            children: [
              { id: 'cat_ByTitle', label: 'เรียงตามชื่อเรื่อง (ก-ฮ)', mainTab: 'catalog', actionType: 'catalog_filter', payload: 'SORT_TITLE' },
              { id: 'cat_ByYear', label: 'เรียงตามปีที่พิมพ์ล่าสุด', mainTab: 'catalog', actionType: 'catalog_filter', payload: 'SORT_YEAR' }
            ]
          }
        ]
      },
      {
        id: 'cat_grp_general',
        label: 'หมวดหมู่และคลัง (General)',
        items: [
          {
            id: 'cat_ddc_parent',
            label: 'หมวดหมู่ดิวอี้ (DDC)',
            mainTab: 'catalog',
            actionType: 'catalog_filter',
            payload: 'ALL',
            iconName: 'folder',
            children: [
              { id: 'ddc_000', label: '000 เบ็ดเตล็ด / คอมพิวเตอร์', mainTab: 'catalog', actionType: 'catalog_ddc', payload: '000' },
              { id: 'ddc_100', label: '100 ปรัชญา / จิตวิทยา', mainTab: 'catalog', actionType: 'catalog_ddc', payload: '100' },
              { id: 'ddc_200', label: '200 ศาสนา / อิสลามศึกษา', mainTab: 'catalog', actionType: 'catalog_ddc', payload: '200' },
              { id: 'ddc_300', label: '300 สังคมศาสตร์ / เศรษฐศาสตร์', mainTab: 'catalog', actionType: 'catalog_ddc', payload: '300' },
              { id: 'ddc_400', label: '400 ภาษาศาสตร์', mainTab: 'catalog', actionType: 'catalog_ddc', payload: '400' },
              { id: 'ddc_500', label: '500 วิทยาศาสตร์ / คณิตศาสตร์', mainTab: 'catalog', actionType: 'catalog_ddc', payload: '500' },
              { id: 'ddc_600', label: '600 เทคโนโลยี / สุขภาพ', mainTab: 'catalog', actionType: 'catalog_ddc', payload: '600' },
              { id: 'ddc_700', label: '700 ศิลปะ / นันทนาการ', mainTab: 'catalog', actionType: 'catalog_ddc', payload: '700' },
              { id: 'ddc_800', label: '800 วรรณคดี / วรรณกรรม', mainTab: 'catalog', actionType: 'catalog_ddc', payload: '800' },
              { id: 'ddc_900', label: '900 ประวัติศาสตร์ / ภูมิศาสตร์', mainTab: 'catalog', actionType: 'catalog_ddc', payload: '900' }
            ]
          },
          {
            id: 'ddc_youth',
            label: 'เยาวชนและการ์ตูนความรู้',
            mainTab: 'catalog',
            actionType: 'catalog_ddc',
            payload: 'การ์ตูน',
            iconName: 'groups'
          },
          {
            id: 'ddc_kids',
            label: 'นิทานและหนังสือสำหรับเด็ก',
            mainTab: 'catalog',
            actionType: 'catalog_ddc',
            payload: 'นิทาน',
            iconName: 'flag'
          }
        ]
      },
      {
        id: 'cat_grp_tools',
        label: 'เครื่องมือระบบ (Tools)',
        items: [
          {
            id: 'cat_ai_cover',
            label: 'AI ค้นหาภาพปกจากเน็ต',
            mainTab: 'catalog',
            actionType: 'catalog_action',
            payload: 'ENRICH_COVERS',
            iconName: 'sparkles'
          },
          {
            id: 'cat_sync_sheet',
            label: 'ซิงค์ข้อมูล Google Sheet',
            mainTab: 'catalog',
            actionType: 'catalog_action',
            payload: 'SYNC_SHEET',
            iconName: 'transfer'
          }
        ]
      }
    ]
  },
  {
    id: 'circulation',
    label: 'ยืม-คืนและจัดการสมาชิก',
    shortBrand: 'ยืม-คืน & สมาชิก',
    subtitle: 'ระบบบริการยืม-คืนและทะเบียนสมาชิก',
    groups: [
      {
        id: 'circ_grp_main',
        label: 'บริการสมาชิกและยืม-คืน',
        items: [
          {
            id: 'mbr_search',
            label: 'ค้นหาสมาชิก',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'SEARCH_MEMBER',
            iconName: 'search'
          },
          {
            id: 'mbr_info',
            label: 'ข้อมูลสมาชิก',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'MEMBER_INFO',
            iconName: 'user'
          },
          {
            id: 'mbr_edit',
            label: 'แก้ไขข้อมูลสมาชิก',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'EDIT_MEMBER',
            iconName: 'edit'
          },
          {
            id: 'mbr_delete',
            label: 'ลบรายการ',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'DELETE_MEMBER',
            iconName: 'trash'
          },
          {
            id: 'mbr_account',
            label: 'ค่าปรับ',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'MEMBER_FINES',
            iconName: 'credit_card'
          },
          {
            id: 'mbr_lost_items',
            label: 'รายการแจ้งหาย (Lost item)',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'MEMBER_LOST_ITEMS',
            iconName: 'alert'
          },
          {
            id: 'mbr_history',
            label: 'ประวัติการยืม',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'MEMBER_HISTORY',
            iconName: 'history'
          },
          {
            id: 'mbr_private_chat',
            label: 'ห้องแชทส่วนตัว',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'MEMBER_PRIVATE_CHAT',
            iconName: 'message_square'
          },
          {
            id: 'mbr_back',
            label: 'ย้อนกลับ',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'BACK',
            iconName: 'arrow_left'
          },
          {
            id: 'mbr_add',
            label: 'เพิ่มสมาชิกใหม่',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'ADD_MEMBER',
            iconName: 'user_plus'
          },
          {
            id: 'circ_return',
            label: 'คืนทรัพยากรสารสนเทศ',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'RETURN_BOOK',
            iconName: 'rotate_ccw'
          },
          {
            id: 'mbr_print_card',
            label: 'พิมพ์บัตรสมาชิก',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'PRINT_CARD',
            iconName: 'printer'
          },
          {
            id: 'mbr_import',
            label: 'นำเข้าข้อมูลสมาชิก',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'IMPORT_MEMBER',
            iconName: 'upload'
          },
          {
            id: 'mbr_bulk_status',
            label: 'ปรับสถานะ/ระดับชั้น',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'BULK_STATUS',
            iconName: 'grad'
          },
          {
            id: 'mbr_cancel',
            label: 'ยกเลิกการเป็นสมาชิก',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'CANCEL_MEMBER',
            iconName: 'user_x'
          },
          {
            id: 'mbr_list',
            label: 'รายการสมาชิกทั้งหมด',
            mainTab: 'circulation',
            actionType: 'circulation_action',
            payload: 'ALL_MEMBERS',
            iconName: 'groups'
          }
        ]
      }
    ]
  },
  {
    id: 'scanner',
    label: 'สแกนหน้าปก',
    shortBrand: 'สแกนหน้าปก',
    subtitle: 'AI Vision & Barcode',
    groups: [
      {
        id: 'scan_grp_mode',
        label: 'โหมดการสแกน (Scanner Menu)',
        items: [
          {
            id: 'scan_cover_ai',
            label: 'สแกนหน้าปกด้วย AI Vision',
            mainTab: 'scanner',
            actionType: 'scanner_mode',
            payload: 'cover',
            iconName: 'camera'
          },
          {
            id: 'scan_barcode_isbn',
            label: 'สแกนบาร์โค้ด ISBN / ทะเบียน',
            mainTab: 'scanner',
            actionType: 'scanner_mode',
            payload: 'barcode',
            iconName: 'barcode'
          }
        ]
      },
      {
        id: 'scan_grp_input',
        label: 'การนำเข้าภาพ (Input Source)',
        items: [
          {
            id: 'scan_open_cam',
            label: 'เปิดกล้องสแกนสด (Live)',
            mainTab: 'scanner',
            actionType: 'scanner_mode',
            payload: 'START_CAMERA',
            iconName: 'scan'
          },
          {
            id: 'scan_upload_img',
            label: 'อัปโหลดรูปภาพหน้าปก',
            mainTab: 'scanner',
            actionType: 'scanner_mode',
            payload: 'UPLOAD_IMAGE',
            iconName: 'upload'
          }
        ]
      },
      {
        id: 'scan_grp_links',
        label: 'การทำงานต่อเนื่อง (Actions)',
        items: [
          {
            id: 'scan_to_marc',
            label: 'ส่งข้อมูลไปสร้าง MARC 21 AI',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'MARC21_AI',
            iconName: 'sparkles'
          }
        ]
      }
    ]
  },
  {
    id: 'admin',
    label: 'จัดการหนังสือ',
    shortBrand: 'จัดการหนังสือ',
    subtitle: 'งานทะเบียนคลังหนังสือ',
    groups: [
      {
        id: 'adm_grp_books',
        label: 'เมนูหลัก (Main Menu)',
        items: [
          {
            id: 'adm_search',
            label: 'ค้นหาใหม่',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'SEARCH_BIB',
            iconName: 'search'
          },
          {
            id: 'adm_manage_bib',
            label: 'จัดการบรรณานุกรม',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'MANAGE_BIB',
            iconName: 'book'
          },
          {
            id: 'adm_edit_bib',
            label: 'แก้ไขข้อมูลรายการบรรณานุกรม',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'EDIT_BIB',
            iconName: 'edit'
          },
          {
            id: 'adm_edit_marc',
            label: 'แก้ไขระเบียน MARC',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'EDIT_MARC',
            iconName: 'file_clock'
          },
          {
            id: 'adm_bib_history',
            label: 'History',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'BIB_HISTORY',
            iconName: 'calendar'
          },
          {
            id: 'adm_add_copy',
            label: 'เพิ่มรายการตัวเล่ม',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'ADD_COPY',
            iconName: 'plus'
          },
          {
            id: 'adm_reservations',
            label: 'รายการจอง',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'RESERVATIONS',
            iconName: 'bell'
          },
          {
            id: 'adm_delete_bib',
            label: 'ลบรายการ',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'DELETE_BIB',
            iconName: 'trash'
          },
          {
            id: 'adm_back',
            label: 'ย้อนกลับ',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'BACK',
            iconName: 'transfer'
          },
          {
            id: 'adm_add_bib',
            label: 'เพิ่มรายการบรรณานุกรม',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'ADD_BIB',
            iconName: 'plus'
          },
          {
            id: 'adm_bulk_delete',
            label: 'ลบหลายบรรณานุกรม',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'BULK_DELETE',
            iconName: 'trash'
          },
          {
            id: 'adm_recommended',
            label: 'หนังสือแนะนำ',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'RECOMMENDED_BOOKS',
            iconName: 'award'
          },
          {
            id: 'adm_import_bib',
            label: 'นำเข้าบรรณานุกรม',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'IMPORT_BIB',
            iconName: 'upload'
          },
          {
            id: 'adm_marc21_ai',
            label: 'สร้าง MARC 21 AI',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'MARC21_AI',
            iconName: 'sparkles'
          },
          {
            id: 'adm_cover_scanner',
            label: 'สแกนหน้าปก',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'COVER_SCANNER',
            iconName: 'camera'
          },
          {
            id: 'adm_damaged_status',
            label: 'เปลี่ยนสถานะหนังสือชำรุด',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'DAMAGED_STATUS',
            iconName: 'alert'
          },
          {
            id: 'adm_catalog_health',
            label: 'ตรวจสุขภาพข้อมูลหนังสือ',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'CATALOG_HEALTH',
            iconName: 'shield'
          },
          {
            id: 'adm_all_books',
            label: 'หนังสือทั้งหมด',
            mainTab: 'admin',
            actionType: 'admin_action',
            payload: 'ALL_BOOKS',
            iconName: 'book'
          }
        ]
      }
    ]
  },
  {
    id: 'acquisition',
    label: 'บริหารงานห้องสมุด',
    shortBrand: 'บริหารงานห้องสมุด',
    subtitle: 'จัดหา เทคนิค งานพิมพ์ ส่งเสริมการอ่าน บริการ & สารบรรณ',
    groups: [
      {
        id: 'lm_grp_procurement',
        label: '1. งานจัดหา บริหารงบและแผน',
        items: [
          {
            id: 'acq_suggestions',
            label: 'เสนอซื้อและคัดเลือก',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'SUGGESTIONS',
            iconName: 'book_plus'
          },
          {
            id: 'fin_budgets',
            label: 'งบประมาณ',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'BUDGETS',
            iconName: 'analytic'
          },
          {
            id: 'acq_po',
            label: 'จัดซื้อและใบสั่งซื้อ',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'PO',
            iconName: 'shopping_cart'
          },
          {
            id: 'acq_receipt_invoice',
            label: 'ตรวจรับและหลักฐานการจ่าย',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'RECEIPT_INVOICE',
            iconName: 'package_check'
          },
          {
            id: 'acq_project_management',
            label: 'โครงการ และผลการดำเนินงาน',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'PROJECT_MGMT',
            iconName: 'award'
          },
          {
            id: 'acq_reports',
            label: 'รายงานการจัดหาทรัพยากร',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'REPORTS',
            iconName: 'file_clock'
          }
        ]
      },
      {
        id: 'lm_grp_technical',
        label: '2. งานเทคนิคและซ่อมบำรุง',
        items: [
          {
            id: 'tech_repair_weeding',
            label: 'จัดการหนังสือชำรุด/ซ่อมบำรุง',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'TECH_REPAIR',
            iconName: 'wrench'
          },
          {
            id: 'tech_cover_design',
            label: 'ออกแบบปกและซ่อมแซมสื่อ (Canva)',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'TECH_COVER',
            iconName: 'palette'
          },
          {
            id: 'tech_stocktaking',
            label: 'สำรวจและตรวจนับทรัพยากร',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'TECH_STOCK',
            iconName: 'clipboard_check'
          }
        ]
      },
      {
        id: 'lm_grp_printing',
        label: '3. งานพิมพ์และสนับสนุน',
        items: [
          {
            id: 'prt_spine_barcodes',
            label: 'พิมพ์สันหนังสือและบาร์โค้ด',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            iconName: 'barcode',
            children: [
              { id: 'rpt_bcd_horizontal', label: 'พิมพ์บาร์โค๊ดแนวนอน', mainTab: 'acquisition', actionType: 'acquisition_view', payload: 'rpt_bcd_horizontal' },
              { id: 'rpt_bcd_qr_4col', label: 'พิมพ์ QRcode 4col.', mainTab: 'acquisition', actionType: 'acquisition_view', payload: 'rpt_bcd_qr_4col' },
              { id: 'rpt_bcd_qr_5col', label: 'พิมพ์ QRcode 5col.', mainTab: 'acquisition', actionType: 'acquisition_view', payload: 'rpt_bcd_qr_5col' },
              { id: 'rpt_bcd_vertical', label: 'พิมพ์บาร์โค๊ดแนวตั้ง', mainTab: 'acquisition', actionType: 'acquisition_view', payload: 'rpt_bcd_vertical' },
              { id: 'rpt_bcd_callno', label: 'พิมพ์เลขเรียกหนังสือ', mainTab: 'acquisition', actionType: 'acquisition_view', payload: 'rpt_bcd_callno' },
              { id: 'rpt_bcd_callno_color', label: 'พิมพ์เลขเรียกหนังสือ (แถบสี)', mainTab: 'acquisition', actionType: 'acquisition_view', payload: 'rpt_bcd_callno_color' }
            ]
          },
          {
            id: 'prt_member_cards',
            label: 'พิมพ์บัตรสมาชิก',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'PRT_MEMBER_CARDS',
            iconName: 'credit_card'
          },
          {
            id: 'prt_shelf_guides',
            label: 'พิมพ์ป้ายหมวดหมู่และชั้นวาง',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'PRT_SHELF_GUIDES',
            iconName: 'tag'
          }
        ]
      },
      {
        id: 'lm_grp_promotion',
        label: '4. งานส่งเสริมการอ่าน',
        items: [
          {
            id: 'promo_activities',
            label: 'ปฏิทินและจัดการกิจกรรม',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'PROMO_ACTIVITIES',
            iconName: 'calendar'
          },
          {
            id: 'promo_reading_points',
            label: 'บันทึกแต้มสะสมการอ่าน',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'PROMO_POINTS',
            iconName: 'sparkles'
          },
          {
            id: 'promo_leaderboard',
            label: 'จัดอันดับสะสมแต้มยอดนักอ่าน',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'PROMO_LEADERBOARD',
            iconName: 'trophy'
          },
          {
            id: 'promo_certificates',
            label: 'เกียรติบัตร',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'PROMO_CERTIFICATES',
            iconName: 'award'
          }
        ]
      },
      {
        id: 'lm_grp_services',
        label: '5. งานบริการ',
        items: [
          {
            id: 'svc_opac_cms',
            label: 'จัดการข้อมูลแท็บเมนูบริการหน้าเว็บ',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'SVC_OPAC_CMS',
            iconName: 'globe'
          },
          {
            id: 'svc_room_booking',
            label: 'จองใช้ห้องสมุดและคาบเรียน',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'SVC_ROOM_BOOKING',
            iconName: 'door_open'
          },
          {
            id: 'svc_book_suggestions',
            label: 'เสนอซื้อหนังสือเข้าห้องสมุด',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'SVC_SUGGESTIONS',
            iconName: 'book_plus'
          },
          {
            id: 'svc_pc_logs',
            label: 'จัดการระบบคอมพิวเตอร์และอินเทอร์เน็ต',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'SVC_PC_LOGS',
            iconName: 'monitor'
          },
          {
            id: 'svc_gate_counter',
            label: 'สถิติผู้เข้าใช้บริการ',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'SVC_GATE_COUNTER',
            iconName: 'user_check'
          }
        ]
      },
      {
        id: 'lm_grp_documents',
        label: '6. งานเอกสารและสารบรรณ',
        items: [
          {
            id: 'doc_registry',
            label: 'ทะเบียนหนังสือรับ-ส่ง',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'DOC_REGISTRY',
            iconName: 'file_archive'
          },
          {
            id: 'doc_templates',
            label: 'คลังแบบฟอร์มและเอกสารดาวน์โหลด',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'DOC_TEMPLATES',
            iconName: 'folder'
          },
          {
            id: 'doc_inventory',
            label: 'บัญชีคุมวัสดุและครุภัณฑ์',
            mainTab: 'acquisition',
            actionType: 'acquisition_view',
            payload: 'DOC_INVENTORY',
            iconName: 'boxes'
          }
        ]
      }
    ]
  },
  {
    id: 'system_admin',
    label: 'งานดูแลระบบ',
    shortBrand: 'งานดูแลระบบ',
    subtitle: 'ตั้งค่าระบบและนโยบายห้องสมุด',
    groups: [
      {
        id: 'sys_grp_org',
        label: 'ตั้งค่าองค์กร (Main Menu)',
        items: [
          {
            id: 'sys_library_settings',
            label: 'ตั้งค่าห้องสมุด',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'library_settings',
            iconName: 'settings'
          },
          {
            id: 'sys_library_branches',
            label: 'สาขาห้องสมุด',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'library_branches',
            iconName: 'building'
          },
          {
            id: 'sys_holiday_calendar',
            label: 'การกำหนดปฏิทินวันหยุด',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'holiday_calendar',
            iconName: 'calendar'
          }
        ]
      },
      {
        id: 'sys_grp_users',
        label: 'ผู้ใช้งานและสมาชิก (General)',
        items: [
          {
            id: 'sys_user_groups',
            label: 'กลุ่มผู้ใช้',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'user_groups',
            iconName: 'groups'
          },
          {
            id: 'sys_system_users',
            label: 'ผู้ใช้งานระบบ',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'system_users',
            iconName: 'user'
          },
          {
            id: 'sys_member_types',
            label: 'การกำหนดประเภทสมาชิก',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'member_types',
            iconName: 'award'
          },
          {
            id: 'sys_grades_positions',
            label: 'การกำหนดระดับชั้น/ตำแหน่ง',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'grades_positions',
            iconName: 'grad'
          }
        ]
      },
      {
        id: 'sys_grp_resources',
        label: 'ทรัพยากรและสิทธิการยืม (Policy)',
        items: [
          {
            id: 'sys_resource_types',
            label: 'ประเภททรัพยากรสารสนเทศ',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'resource_types',
            iconName: 'folder'
          },
          {
            id: 'sys_storage_locations',
            label: 'สถานที่จัดเก็บ',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'storage_locations',
            iconName: 'mappin'
          },
          {
            id: 'sys_borrowing_privileges',
            label: 'สิทธิการยืมทรัพยากรสารสนเทศ',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'borrowing_privileges',
            iconName: 'shield'
          }
        ]
      },
      {
        id: 'sys_grp_procurement',
        label: 'การเงินและงานจัดหา (Procurement)',
        items: [
          {
            id: 'sys_procurement_settings',
            label: 'จัดการงานจัดหา/จัดซื้อ',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'procurement_settings',
            iconName: 'shopping_cart',
            children: [
              {
                id: 'sys_proc_receipt_conditions',
                label: 'สภาพทรัพยากรตรวจรับ / ใบส่ง',
                mainTab: 'system_admin',
                actionType: 'system_admin_subtab',
                payload: 'procurement_settings',
                iconName: 'package_check'
              },
              {
                id: 'sys_proc_account_categories',
                label: 'หมวดหมู่บัญชี (รายรับ)',
                mainTab: 'system_admin',
                actionType: 'system_admin_subtab',
                payload: 'procurement_settings',
                iconName: 'receipt'
              },
              {
                id: 'sys_proc_expense_categories',
                label: 'ประเภทค่าใช้จ่าย',
                mainTab: 'system_admin',
                actionType: 'system_admin_subtab',
                payload: 'procurement_settings',
                iconName: 'wallet'
              },
              {
                id: 'sys_proc_budget_categories',
                label: 'ประเภทโครงการ',
                mainTab: 'system_admin',
                actionType: 'system_admin_subtab',
                payload: 'procurement_settings',
                iconName: 'folder'
              },
              {
                id: 'sys_proc_payment_methods',
                label: 'วิธีชำระเงิน (หลักฐานจ่ายเงิน)',
                mainTab: 'system_admin',
                actionType: 'system_admin_subtab',
                payload: 'procurement_settings',
                iconName: 'credit_card'
              }
            ]
          }
        ]
      },
      {
        id: 'sys_grp_security',
        label: 'ระบบและความปลอดภัย (Account)',
        items: [
          {
            id: 'sys_backup_logs',
            label: 'สำรองข้อมูลและประวัติระบบ',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'backup_logs',
            iconName: 'database'
          }
        ]
      }
    ]
  },
  {
    id: 'reports',
    label: 'รายงาน',
    shortBrand: 'ระบบรายงาน',
    subtitle: 'สถิติ สารสนเทศ & การเงิน',
    groups: [
      {
        id: 'rpt_grp_overview',
        label: 'ภาพรวมและหมวดรายงานหลัก',
        items: [
          {
            id: 'rpt_overview',
            label: 'ภาพรวม',
            mainTab: 'reports',
            actionType: 'reports_view',
            payload: 'rpt_overview',
            iconName: 'analytic'
          },
          {
            id: 'rpt_grp_resources',
            label: 'รายงานสรุปข้อมูลเกี่ยวกับทรัพยากรสารสนเทศ',
            mainTab: 'reports',
            actionType: 'reports_view',
            iconName: 'book',
            children: [
              { id: 'rpt_res_summary', label: 'รายงานสรุปข้อมูลเกี่ยวกับทรัพยากรสารสนเทศ', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_summary' },
              { id: 'rpt_res_by_type', label: 'รายงานทรัพยากรทั้งหมดในระบบแยกตามประเภท', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_by_type' },
              { id: 'rpt_res_by_category', label: 'รายงานทรัพยากรทั้งหมดในระบบแยกตามหมวดหมู่', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_by_category' },
              { id: 'rpt_res_by_year', label: 'รายงานทรัพยากรทั้งหมดในระบบแยกตามปีที่จัดพิมพ์หรือเผยแพร่', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_by_year' },
              { id: 'rpt_res_copy_search', label: 'สืบค้นสำเนา', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_copy_search' },
              { id: 'rpt_res_latest_imports', label: 'รายงานทรัพยากรที่นำเข้าล่าสุด', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_latest_imports' },
              { id: 'rpt_res_all_bibs', label: 'รายงานรายการบรรณานุกรมทั้งหมด', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_all_bibs' },
              { id: 'rpt_res_bib_views', label: 'รายงานการเข้าชมรายการบรรณานุกรม', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_bib_views' },
              { id: 'rpt_res_repair_list', label: 'รายงานรายการทรัพยากรซ่อม', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_repair_list' },
              { id: 'rpt_res_status_lost_damaged', label: 'รายงานสถานภาพทรัพยากร (หาย/ชำรุด)', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_status_lost_damaged' },
              { id: 'rpt_res_keywords', label: 'รายงานคำค้น', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_keywords' },
              { id: 'rpt_res_failed_imports', label: 'ทรัพยากรสารสนเทศที่นำเข้าไม่สำเร็จ', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_failed_imports' },
              { id: 'rpt_res_no_cover', label: 'ทรัพยากรสารสนเทศที่ไม่มีภาพปก', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_no_cover' },
              { id: 'rpt_res_system_usage', label: 'รายงานการใช้งานระบบ', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_system_usage' },
              { id: 'rpt_res_computer_usage', label: 'รายงานสถิติการใช้งานคอมพิวเตอร์', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_computer_usage' },
              { id: 'rpt_res_line_email_logs', label: 'รายงานการส่งไลน์/อีเมล์', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_res_line_email_logs' }
            ]
          },
          {
            id: 'rpt_grp_members',
            label: 'รายงานสมาชิกห้องสมุด',
            mainTab: 'reports',
            actionType: 'reports_view',
            iconName: 'groups',
            children: [
              { id: 'rpt_mbr_fine_check', label: 'ตรวจสอบยอดค่าปรับสมาชิก', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_mbr_fine_check' },
              { id: 'rpt_mbr_borrow_return_history', label: 'รายงานประวัติการยืม - คืนของสมาชิก', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_mbr_borrow_return_history' },
              { id: 'rpt_mbr_by_status', label: 'รายงานตามสถานะของสมาชิก', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_mbr_by_status' },
              { id: 'rpt_mbr_top_borrowers_dept', label: 'รายงานการวิเคราะห์รายชื่อผู้ใช้บริการยืมแยกตามหน่วยงานมากที่สุด', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_mbr_top_borrowers_dept' },
              { id: 'rpt_mbr_circ_items', label: 'รายการยืม-คืน', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_mbr_circ_items' },
              { id: 'rpt_mbr_no_photo', label: 'รายงานสมาชิกที่ไม่มีรูปภาพโปรไฟล์', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_mbr_no_photo' }
            ]
          },
          {
            id: 'rpt_grp_borrowing',
            label: 'รายงานการยืม',
            mainTab: 'reports',
            actionType: 'reports_view',
            iconName: 'transfer',
            children: [
              { id: 'rpt_bor_history_all', label: 'ประวัติย้อนหลังการยืม - คืนทรัพยากรสารสนเทศ', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_bor_history_all' },
              { id: 'rpt_bor_never_borrowed', label: 'รายงานทรัพยากรที่ไม่ถูกยืม', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_bor_never_borrowed' },
              { id: 'rpt_bor_checkout_history', label: 'ประวัติย้อนหลังการยืมทรัพยากรสารสนเทศ', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_bor_checkout_history' },
              { id: 'rpt_bor_rec_summary', label: 'รายงานสรุปจำนวนการยืมหนังสือแนะนำ', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_bor_rec_summary' },
              { id: 'rpt_bor_rec_monthly', label: 'รายงานการยืมหนังสือแนะนำประจำแต่ละเดือน', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_bor_rec_monthly' },
              { id: 'rpt_bor_popular_books', label: 'รายงานทรัพยากรห้องสมุดยอดนิยม', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_bor_popular_books' },
              { id: 'rpt_bor_top_readers', label: 'รายงานยอดนักอ่าน', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_bor_top_readers' },
              { id: 'rpt_bor_renewed', label: 'รายงานทรัพยากรที่ถูกยืมต่อ', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_bor_renewed' },
              { id: 'rpt_bor_long_term', label: 'รายงานการยืมระยะยาว', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_bor_long_term' }
            ]
          },
          {
            id: 'rpt_grp_returns',
            label: 'รายงานการคืน',
            mainTab: 'reports',
            actionType: 'reports_view',
            iconName: 'rotate_ccw',
            children: [
              { id: 'rpt_ret_history', label: 'ประวัติย้อนหลังการคืนทรัพยากรสารสนเทศ', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_ret_history' },
              { id: 'rpt_ret_overdue', label: 'รายงานทรัพยากรที่เกินกำหนด', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_ret_overdue' }
            ]
          },
          {
            id: 'rpt_grp_holds',
            label: 'รายงานการจอง',
            mainTab: 'reports',
            actionType: 'reports_view',
            iconName: 'calendar',
            children: [
              { id: 'rpt_hld_current', label: 'รายการจองปัจจุบัน', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_hld_current' },
              { id: 'rpt_hld_history', label: 'ประวัติย้อนหลังการจองทรัพยากรห้องสมุด', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_hld_history' }
            ]
          },
          {
            id: 'rpt_grp_attendance',
            label: 'รายงานผู้เข้าใช้บริการห้องสมุด',
            mainTab: 'reports',
            actionType: 'reports_view',
            iconName: 'user_check',
            children: [
              { id: 'rpt_att_dept_dashboard', label: 'แดชบอร์ดสถิติการเข้าใช้ห้องสมุดแยกตามระดับชั้น/แผนก', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_att_dept_dashboard' },
              { id: 'rpt_att_by_time', label: 'รายงานสถิติการเข้าใช้ห้องสมุดแยกตามเวลา', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_att_by_time' },
              { id: 'rpt_att_count', label: 'รายงานจำนวนผู้เข้าใช้บริการห้องสมุด', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_att_count' },
              { id: 'rpt_att_member_list', label: 'รายงานรายชื่อสมาชิกเข้าใช้บริการห้องสมุด', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_att_member_list' },
              { id: 'rpt_att_member_summary', label: 'รายงานรายชื่อและจำนวนเข้าใช้บริการห้องสมุด', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_att_member_summary' }
            ]
          },
          {
            id: 'rpt_grp_charts',
            label: 'กราฟสถิติการให้บริการ',
            mainTab: 'reports',
            actionType: 'reports_view',
            iconName: 'bar_chart',
            children: [
              { id: 'rpt_cht_service_overview', label: 'กราฟสถิติการให้บริการห้องสมุด', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_cht_service_overview' },
              { id: 'rpt_cht_service_table', label: 'สถิติการให้บริการห้องสมุด', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_cht_service_table' },
              { id: 'rpt_cht_returns_monthly', label: 'กราฟสถิติการให้บริการคืนจำแนกตามเดือน', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_cht_returns_monthly' },
              { id: 'rpt_cht_borrows_monthly', label: 'กราฟสถิติการให้บริการยืมจำแนกตามเดือน', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_cht_borrows_monthly' },
              { id: 'rpt_cht_borrows_dept', label: 'กราฟสถิติการให้บริการยืมจำแนกตามหน่วยงาน', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_cht_borrows_dept' },
              { id: 'rpt_cht_by_type', label: 'กราฟสถิติการให้บริการจำแนกแยกตามประเภท', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_cht_by_type' },
              { id: 'rpt_cht_by_category', label: 'กราฟสถิติการให้บริการจำแนกแยกตามหมวดหมู่', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_cht_by_category' }
            ]
          },
          {
            id: 'rpt_grp_finance',
            label: 'จัดหา/จัดซื้อ/การเงิน',
            mainTab: 'reports',
            actionType: 'reports_view',
            iconName: 'wallet',
            children: [
              {
                id: 'rpt_fin_sub_cashflow',
                label: 'กระแสเงินสดและปิดงบ',
                mainTab: 'reports',
                actionType: 'reports_view',
                iconName: 'wallet',
                children: [
                  { id: 'fin_cashflow', label: 'บันทึกรายรับ-รายจ่าย', mainTab: 'reports', actionType: 'reports_view', payload: 'fin_cashflow', iconName: 'wallet' },
                  { id: 'fin_daily_closing', label: 'ปิดรอบประจำวัน & ส่งออกบัญชี', mainTab: 'reports', actionType: 'reports_view', payload: 'fin_daily_closing', iconName: 'calculator' },
                  { id: 'fin_history', label: 'ประวัติรายการย้อนหลัง', mainTab: 'reports', actionType: 'reports_view', payload: 'fin_history', iconName: 'history' }
                ]
              },
              {
                id: 'rpt_fin_sub_pos',
                label: 'เอกสารการเงิน (POS & Billing)',
                mainTab: 'reports',
                actionType: 'reports_view',
                iconName: 'receipt',
                children: [
                  { id: 'pos_notices', label: 'ใบแจ้งหนี้ / ใบแจ้งค่าปรับ', mainTab: 'reports', actionType: 'reports_view', payload: 'pos_notices', iconName: 'flag' },
                  { id: 'pos_overdue_14', label: 'คัดกรองค้างส่งเกิน 14 วัน', mainTab: 'reports', actionType: 'reports_view', payload: 'pos_overdue_14', iconName: 'file_clock' },
                  { id: 'pos_receipts', label: 'ออกใบเสร็จรับเงิน / e-Receipt', mainTab: 'reports', actionType: 'reports_view', payload: 'pos_receipts', iconName: 'receipt' },
                  { id: 'pos_void_waiver', label: 'ระบบยกเลิกหรือลดหย่อน', mainTab: 'reports', actionType: 'reports_view', payload: 'pos_void_waiver', iconName: 'ban' }
                ]
              },
              {
                id: 'rpt_fin_sub_reports',
                label: 'รายงานการเงิน',
                mainTab: 'reports',
                actionType: 'reports_view',
                iconName: 'file_clock',
                children: [
                  { id: 'rpt_fin_member_fines', label: 'รายงานตรวจสอบยอดค่าปรับสมาชิก', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_fin_member_fines' },
                  { id: 'rpt_fin_accounting_receipts', label: 'รายงานการรับเงินฝ่ายบัญชี', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_fin_accounting_receipts' },
                  { id: 'rpt_fin_treasury_deposit', label: 'รายงานใบนำเงินส่งกองคลัง', mainTab: 'reports', actionType: 'reports_view', payload: 'rpt_fin_treasury_deposit' }
                ]
              }
            ]
          }
        ]
      }
    ]
  }
];

export const PORTAL_SIDEBAR_NODES: Partial<Record<SystemAdminSubTab, MainMenuNode>> = {
  articles_news: {
    id: 'system_admin',
    label: 'จัดการบทความ/ข่าวสาร',
    shortBrand: 'บทความ/ข่าวสาร',
    subtitle: 'เนื้อหา สื่อ แท็ก และเผยแพร่',
    groups: [
      {
        id: 'art_grp_main',
        label: 'จัดการบทความ/ข่าวสาร',
        items: [
          {
            id: 'art_editor',
            label: 'เนื้อหาบทความและสื่อ',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'articles_news',
            iconName: 'edit'
          },
          {
            id: 'art_categories_tags',
            label: 'จัดหมวดหมู่และแท็ก',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'articles_news',
            iconName: 'tag'
          },
          {
            id: 'art_publish_settings',
            label: 'ตั้งค่าการเผยแพร่',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'articles_news',
            iconName: 'calendar'
          },
          {
            id: 'art_list',
            label: 'รายการบทความทั้งหมด',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'articles_news',
            iconName: 'grid'
          }
        ]
      }
    ]
  },
  opac_settings: {
    id: 'system_admin',
    label: 'ตั้งค่าหน้า OPAC',
    shortBrand: 'ตั้งค่าหน้า OPAC',
    subtitle: 'พอร์ทัลสืบค้นออนไลน์',
    groups: [
      {
        id: 'opac_grp_main',
        label: 'ตั้งค่าหน้าเว็บ OPAC',
        items: [
          {
            id: 'opac_general',
            label: 'ข้อมูลหลักและแบนเนอร์',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'opac_settings',
            iconName: 'globe'
          },
          {
            id: 'opac_display',
            label: 'การสืบค้นและโมดูลแสดงผล',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'opac_settings',
            iconName: 'search'
          },
          {
            id: 'opac_member_preview',
            label: 'สิทธิสมาชิกและตัวอย่าง OPAC',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'opac_settings',
            iconName: 'user'
          }
        ]
      }
    ]
  },
  system_screen: {
    id: 'system_admin',
    label: 'หน้าจอระบบ',
    shortBrand: 'หน้าจอระบบ',
    subtitle: 'ธีมสีและรูปแบบการแสดงผล',
    groups: [
      {
        id: 'scr_grp_main',
        label: 'ปรับแต่งหน้าจอระบบ',
        items: [
          {
            id: 'scr_theme',
            label: 'เท็มเพลต สี ฟอนต์ และแบนเนอร์',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'system_screen',
            iconName: 'monitor'
          },
          {
            id: 'scr_widgets',
            label: 'ส่วนหัว ท้ายระบบ และตัวอย่าง',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'system_screen',
            iconName: 'grid'
          }
        ]
      }
    ]
  },
  notifications: {
    id: 'system_admin',
    label: 'จัดการแจ้งเตือน',
    shortBrand: 'จัดการแจ้งเตือน',
    subtitle: 'ต้นแบบ LINE และอีเมล',
    groups: [
      {
        id: 'notif_grp_main',
        label: 'การแจ้งเตือนอัตโนมัติ',
        items: [
          {
            id: 'notif_templates',
            label: 'ต้นแบบข้อความแจ้งเตือน',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'notifications',
            iconName: 'bell'
          },
          {
            id: 'notif_daily_alerts',
            label: 'รูปแบบข้อความแจ้งเตือนรายวัน',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'notifications',
            iconName: 'file_clock'
          },
          {
            id: 'notif_duration',
            label: 'กำหนดระยะเวลาแสดงการแจ้งเตือน',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'notifications',
            iconName: 'file_clock'
          },
          {
            id: 'notif_channels',
            label: 'ตั้งค่าช่องทาง LINE & อีเมล',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'notifications',
            iconName: 'transfer'
          },
          {
            id: 'notif_chat',
            label: 'ตั้งค่าแชตส่วนตัว (Chat)',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'notifications',
            iconName: 'bell'
          },
          {
            id: 'notif_preview_test',
            label: 'ตัวอย่างข้อความและทดสอบส่ง',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'notifications',
            iconName: 'file_clock'
          }
        ]
      }
    ]
  },
  manage_reports: {
    id: 'system_admin',
    label: 'จัดการรายงาน',
    shortBrand: 'จัดการรายงาน',
    subtitle: 'ตั้งค่ากระแสเงินสด ปิดงบ และเอกสารการเงิน',
    groups: [
      {
        id: 'rpt_set_grp_main',
        label: 'ตั้งค่ารายงานและการเงิน',
        items: [
          {
            id: 'rpt_set_cashflow',
            label: 'ตั้งค่ากระแสเงินสดและปิดงบ',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'manage_reports',
            iconName: 'wallet'
          },
          {
            id: 'rpt_set_billing',
            label: 'ตั้งค่าเอกสารการเงิน (POS & Billing)',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'manage_reports',
            iconName: 'receipt'
          },
          {
            id: 'rpt_set_categories',
            label: 'หมวดหมู่บัญชี รายรับ-รายจ่าย & ช่องทางชำระ',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'manage_reports',
            iconName: 'credit_card'
          }
        ]
      }
    ]
  },
  barcode_format: {
    id: 'system_admin',
    label: 'ตั้งค่างานสนับสนุน',
    shortBrand: 'ตั้งค่างานสนับสนุน',
    subtitle: 'ตั้งค่าเลขทะเบียน บาร์โค้ด และงานสนับสนุน',
    groups: [
      {
        id: 'support_set_grp_main',
        label: 'ตั้งค่างานสนับสนุน',
        items: [
          {
            id: 'sys_barcode_format',
            label: 'การกำหนดเลขทะเบียน/บาร์โค้ด',
            mainTab: 'system_admin',
            actionType: 'system_admin_subtab',
            payload: 'barcode_format',
            iconName: 'barcode'
          }
        ]
      }
    ]
  }
};

interface MultiLevelSidebarProps {
  activeTab: MainTabType;
  activeSubItemId: string;
  activeSystemAdminSubTab: SystemAdminSubTab;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectMainTab: (tab: MainTabType) => void;
  onSelectSubItem: (item: SubMenuItem) => void;
  categories?: { id: string; name: string }[];
  selectedCategory?: string;
  onSelectCategory?: (categoryName: string) => void;
  screenConfig?: SystemScreenConfig;
  allowedMenuKeys?: Set<MenuPermissionKey>;
  isProfileActive?: boolean;
}

export const MultiLevelSidebar: React.FC<MultiLevelSidebarProps> = ({
  activeTab,
  activeSubItemId,
  activeSystemAdminSubTab,
  collapsed,
  onToggleCollapse,
  onSelectMainTab,
  onSelectSubItem,
  categories = [],
  selectedCategory = '',
  onSelectCategory,
  screenConfig,
  allowedMenuKeys,
  isProfileActive = false
}) => {
  // Resolve dynamic sidebar & accent colors from System Screen Config
  const resolvedSidebarBg = (() => {
    if (screenConfig?.sidebarBgColor) return screenConfig.sidebarBgColor;
    if (screenConfig?.sidebarTheme === 'slate_charcoal') return '#1e293b';
    if (screenConfig?.sidebarTheme === 'indigo_deep') return '#1e1b4b';
    return '#161a2d';
  })();

  const resolvedAccentColor = (() => {
    if (screenConfig?.accentTheme === 'custom' && screenConfig?.customAccentColor) {
      return screenConfig.customAccentColor;
    }
    if (screenConfig?.accentTheme === 'indigo') return '#4f46e5';
    if (screenConfig?.accentTheme === 'emerald') return '#059669';
    if (screenConfig?.accentTheme === 'slate') return '#0f172a';
    return screenConfig?.customAccentColor || '#d97706';
  })();

  // Collapsible state for multi-level parent items (items with children)
  const [expandedParents, setExpandedParents] = useState<Record<string, boolean>>({
    cat_ddc_parent: false,
    cat_sort_options: false,
    marc_tag_group_bib: true,
    marc_tag_group_subj: false,
    cat_dynamic_storage: false,
    rpt_grp_resources: true,
    rpt_grp_members: false,
    rpt_grp_borrowing: false,
    rpt_grp_returns: false,
    rpt_grp_holds: false,
    rpt_grp_attendance: false,
    rpt_grp_charts: false,
    rpt_grp_barcodes: false,
    rpt_grp_finance: false,
    rpt_fin_sub_cashflow: true,
    rpt_fin_sub_pos: true,
    rpt_fin_sub_reports: true,
    sys_procurement_settings: false
  });
  const [reportSidebarSearch, setReportSidebarSearch] = useState('');

  // Collapsed Two-Level Flyout state (supports both hover & click-to-pin)
  const [flyoutState, setFlyoutState] = useState<{
    itemId: string;
    pinned: boolean;
    left: number;
    top: number;
    anchorBottom?: number;
  } | null>(null);
  const flyoutCloseTimerRef = useRef<number | null>(null);
  const collapsedAsideRef = useRef<HTMLElement | null>(null);
  const flyoutPanelRef = useRef<HTMLDivElement | null>(null);

  const clearFlyoutCloseTimer = useCallback(() => {
    if (flyoutCloseTimerRef.current !== null) {
      window.clearTimeout(flyoutCloseTimerRef.current);
      flyoutCloseTimerRef.current = null;
    }
  }, []);

  const scheduleFlyoutClose = useCallback(() => {
    clearFlyoutCloseTimer();
    flyoutCloseTimerRef.current = window.setTimeout(() => {
      setFlyoutState(prev => (prev && !prev.pinned ? null : prev));
    }, 180);
  }, [clearFlyoutCloseTimer]);

  const computeFlyoutPosition = useCallback((el: HTMLElement, hasMultiItems: boolean) => {
    const rect = el.getBoundingClientRect();
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const left = rect.right + 10;
    if (hasMultiItems && rect.top > vh * 0.52) {
      return {
        left,
        top: Math.max(16, rect.top),
        anchorBottom: Math.max(16, vh - rect.bottom)
      };
    }
    return {
      left,
      top: Math.max(16, Math.min(rect.top, vh - 80))
    };
  }, []);

  useEffect(() => {
    if (!collapsed) {
      clearFlyoutCloseTimer();
      setFlyoutState(null);
    }
  }, [collapsed, activeTab, activeSystemAdminSubTab, clearFlyoutCloseTimer]);

  useEffect(() => {
    if (!collapsed || !flyoutState) return;
    const handlePointerDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (!target) return;
      if (collapsedAsideRef.current?.contains(target)) return;
      if (flyoutPanelRef.current?.contains(target)) return;
      clearFlyoutCloseTimer();
      setFlyoutState(null);
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        clearFlyoutCloseTimer();
        setFlyoutState(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [collapsed, flyoutState, clearFlyoutCloseTimer]);

  useEffect(() => () => clearFlyoutCloseTimer(), [clearFlyoutCloseTimer]);

  useEffect(() => {
    const allNodes: MainMenuNode[] = [
      ...MULTI_LEVEL_MENU_TREE,
      ...(Object.values(PORTAL_SIDEBAR_NODES).filter(Boolean) as MainMenuNode[])
    ];
    for (const node of allNodes) {
      for (const grp of node.groups) {
        for (const item of grp.items) {
          if (item.children?.some(c => c.id === activeSubItemId)) {
            setExpandedParents(prev => (prev[item.id] ? prev : { ...prev, [item.id]: true }));
            return;
          }
          const matchedSubGroup = item.children?.find(c =>
            c.children?.some(gc => gc.id === activeSubItemId)
          );
          if (matchedSubGroup) {
            setExpandedParents(prev =>
              prev[item.id] && prev[matchedSubGroup.id]
                ? prev
                : { ...prev, [item.id]: true, [matchedSubGroup.id]: true }
            );
            return;
          }
        }
      }
    }
  }, [activeSubItemId]);

  const toggleParent = (id: string) => {
    setExpandedParents(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // Strictly get ONLY the current active tab/portal section's menu configuration
  const portalSidebarNode =
    activeTab === 'system_admin' ? PORTAL_SIDEBAR_NODES[activeSystemAdminSubTab] : undefined;
  const currentTabNode =
    portalSidebarNode ||
    MULTI_LEVEL_MENU_TREE.find(node => node.id === activeTab) ||
    MULTI_LEVEL_MENU_TREE[0];
  const isPortalView = activeTab === 'system_admin' && Boolean(portalSidebarNode);

  const renderItemIcon = (iconName?: string, className = 'w-5 h-5') => {
    switch (iconName) {
      case 'home': return <Home className={className} />;
      case 'user_check': return <UserCheck className={className} />;
      case 'bar_chart': return <BarChart3 className={className} />;
      case 'qr': return <QrCode className={className} />;
      case 'grid': return <LayoutGrid className={className} />;
      case 'file_clock': return <FileText className={className} />;
      case 'analytic': return <TrendingUp className={className} />;
      case 'folder': return <Folder className={className} />;
      case 'groups': return <Users className={className} />;
      case 'transfer': return <ArrowLeftRight className={className} />;
      case 'flag': return <Flag className={className} />;
      case 'bell': return <Bell className={className} />;
      case 'user': return <User className={className} />;
      case 'settings': return <Settings className={className} />;
      case 'sparkles': return <Sparkles className={className} />;
      case 'camera': return <Camera className={className} />;
      case 'barcode': return <Barcode className={className} />;
      case 'scan': return <ScanLine className={className} />;
      case 'upload': return <Upload className={className} />;
      case 'mappin': return <MapPin className={className} />;
      case 'plus': return <Plus className={className} />;
      case 'building': return <Building2 className={className} />;
      case 'calendar': return <Calendar className={className} />;
      case 'award': return <Award className={className} />;
      case 'grad': return <GraduationCap className={className} />;
      case 'shield': return <ShieldCheck className={className} />;
      case 'database': return <Database className={className} />;
      case 'search': return <Search className={className} />;
      case 'trash': return <Trash2 className={className} />;
      case 'alert': return <AlertTriangle className={className} />;
      case 'credit_card': return <CreditCard className={className} />;
      case 'history': return <History className={className} />;
      case 'arrow_left': return <ArrowLeft className={className} />;
      case 'printer': return <Printer className={className} />;
      case 'user_plus': return <UserPlus className={className} />;
      case 'user_x': return <UserX className={className} />;
      case 'edit': return <Edit3 className={className} />;
      case 'rotate_ccw': return <RotateCcw className={className} />;
      case 'newspaper': return <Newspaper className={className} />;
      case 'globe': return <Globe className={className} />;
      case 'monitor': return <Monitor className={className} />;
      case 'tag': return <Tag className={className} />;
      case 'shopping_cart': return <ShoppingCart className={className} />;
      case 'package_check': return <PackageCheck className={className} />;
      case 'wallet': return <Wallet className={className} />;
      case 'calculator': return <Calculator className={className} />;
      case 'receipt': return <Receipt className={className} />;
      case 'ban': return <Ban className={className} />;
      case 'message_square': return <MessageSquare className={className} />;
      case 'wrench': return <Wrench className={className} />;
      case 'palette': return <Palette className={className} />;
      case 'clipboard_check': return <ClipboardCheck className={className} />;
      case 'trophy': return <Trophy className={className} />;
      case 'boxes': return <Boxes className={className} />;
      case 'file_archive': return <FileArchive className={className} />;
      case 'book_plus': return <BookPlus className={className} />;
      case 'door_open': return <DoorOpen className={className} />;
      case 'user_check': return <UserCheck className={className} />;
      default: return <BookOpen className={className} />;
    }
  };

  const isSetAActive = SET_A_IDS.includes(activeSubItemId);
  const isMemberDetailActive = MEMBER_DETAIL_SUB_IDS.includes(activeSubItemId);
  const isMemberMgmtActive = MEMBER_MGMT_SUB_IDS.includes(activeSubItemId);

  const isSidebarItemPermitted = (item: SubMenuItem): boolean => {
    if (!allowedMenuKeys) return true;
    const reqKey = mapMainTabToMenuKey(item.mainTab, item.id);
    if (reqKey && !allowedMenuKeys.has(reqKey)) return false;
    return true;
  };

  // Collapsed Icon-Only Dark Sidebar with Two-Level Hover / Click Flyout Navigation
  if (collapsed) {
    const railEntries = currentTabNode.groups.flatMap(g =>
      g.items
        .filter(item => {
          if (!isSidebarItemPermitted(item)) return false;
          if (activeTab === 'admin' && SET_A_IDS.includes(item.id)) {
            return isSetAActive;
          }
          if (activeTab === 'circulation' && MEMBER_DETAIL_SUB_IDS.includes(item.id)) {
            return isMemberDetailActive;
          }
          if (activeTab === 'circulation' && MEMBER_MGMT_SUB_IDS.includes(item.id)) {
            return isMemberMgmtActive;
          }
          return true;
        })
        .map(item => ({ item, groupLabel: g.label }))
    );

    const activeFlyoutEntry = flyoutState
      ? railEntries.find(e => e.item.id === flyoutState.itemId) || null
      : null;
    const isDynamicStorageFlyout =
      flyoutState?.itemId === 'cat_dynamic_storage' && activeTab === 'catalog' && categories.length > 0;

    const openFlyoutForEl = (
      itemId: string,
      el: HTMLElement,
      hasMultiItems: boolean,
      pinned: boolean
    ) => {
      clearFlyoutCloseTimer();
      const pos = computeFlyoutPosition(el, hasMultiItems);
      setFlyoutState({
        itemId,
        pinned,
        ...pos
      });
    };

    const handleSelectFromFlyout = (targetItem: SubMenuItem) => {
      clearFlyoutCloseTimer();
      setFlyoutState(null);
      onSelectSubItem(targetItem);
    };

    return (
      <>
        <aside
          ref={collapsedAsideRef}
          className="w-[74px] shrink-0 text-white flex flex-col justify-between py-5 px-2.5 select-none z-20 min-h-[calc(100vh-4rem)] transition-colors relative"
          style={{ backgroundColor: resolvedSidebarBg }}
        >
          <div className="flex flex-col items-center gap-4">
            {/* Circular Logo + Expand trigger */}
            <button
              type="button"
              onClick={onToggleCollapse}
              title={`ขยายเมนู ${currentTabNode.label}`}
              className="w-11 h-11 rounded-full text-white flex items-center justify-center font-bold text-lg shadow-md transition cursor-pointer hover:opacity-90"
              style={{ backgroundColor: resolvedAccentColor }}
            >
              <PanelLeftOpen className="w-5 h-5" />
            </button>

            <div className="w-8 h-px bg-white/10" />

            {/* Level-1 Icon Rail */}
            <div className="flex flex-col items-center gap-2 w-full">
              {railEntries.map(({ item }) => {
                const hasChildren = Boolean(item.children && item.children.length > 0);
                const isChildActive =
                  hasChildren &&
                  item.children!.some(
                    c => c.id === activeSubItemId || (c.children || []).some(gc => gc.id === activeSubItemId)
                  );
                const isItemActive =
                  !isProfileActive &&
                  (isPortalView
                    ? activeSubItemId === item.id || isChildActive
                    : (activeTab === 'system_admin' && item.payload === activeSystemAdminSubTab) ||
                      activeSubItemId === item.id ||
                      isChildActive);
                const isFlyoutOpenHere = flyoutState?.itemId === item.id;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={e => {
                      openFlyoutForEl(
                        item.id,
                        e.currentTarget,
                        hasChildren,
                        Boolean(flyoutState?.pinned && flyoutState.itemId === item.id)
                      );
                    }}
                    onMouseLeave={() => scheduleFlyoutClose()}
                    onClick={e => {
                      if (hasChildren) {
                        if (flyoutState?.pinned && flyoutState.itemId === item.id) {
                          clearFlyoutCloseTimer();
                          setFlyoutState(null);
                        } else {
                          openFlyoutForEl(item.id, e.currentTarget, true, true);
                        }
                      } else {
                        handleSelectFromFlyout(item);
                      }
                    }}
                    aria-label={item.label}
                    aria-expanded={hasChildren ? isFlyoutOpenHere : undefined}
                    className={`relative w-11 h-11 rounded-xl flex items-center justify-center transition cursor-pointer ${
                      isItemActive
                        ? 'text-white shadow-sm'
                        : isFlyoutOpenHere
                          ? 'bg-white/15 text-white'
                          : 'text-white/80 hover:bg-white/10 hover:text-white'
                    }`}
                    style={isItemActive ? { backgroundColor: resolvedAccentColor } : undefined}
                  >
                    {renderItemIcon(item.iconName, 'w-5 h-5')}
                    {hasChildren && (
                      <span
                        className={`absolute right-1 bottom-1 w-1.5 h-1.5 rounded-full transition-opacity ${
                          isItemActive || isFlyoutOpenHere ? 'bg-white/95' : 'bg-white/45'
                        }`}
                      />
                    )}
                  </button>
                );
              })}

              {/* Dynamic Storage Locations icon on Catalog tab */}
              {activeTab === 'catalog' && categories.length > 0 && (
                <button
                  type="button"
                  onMouseEnter={e => {
                    openFlyoutForEl(
                      'cat_dynamic_storage',
                      e.currentTarget,
                      true,
                      Boolean(flyoutState?.pinned && flyoutState.itemId === 'cat_dynamic_storage')
                    );
                  }}
                  onMouseLeave={() => scheduleFlyoutClose()}
                  onClick={e => {
                    if (flyoutState?.pinned && flyoutState.itemId === 'cat_dynamic_storage') {
                      clearFlyoutCloseTimer();
                      setFlyoutState(null);
                    } else {
                      openFlyoutForEl('cat_dynamic_storage', e.currentTarget, true, true);
                    }
                  }}
                  aria-label={`สถานที่จัดเก็บ (${categories.length})`}
                  aria-expanded={isDynamicStorageFlyout}
                  className={`relative w-11 h-11 rounded-xl flex items-center justify-center transition cursor-pointer ${
                    selectedCategory
                      ? 'text-white shadow-sm'
                      : isDynamicStorageFlyout
                        ? 'bg-white/15 text-white'
                        : 'text-white/80 hover:bg-white/10 hover:text-white'
                  }`}
                  style={selectedCategory ? { backgroundColor: resolvedAccentColor } : undefined}
                >
                  <MapPin className="w-5 h-5" />
                  <span className="absolute right-1 bottom-1 w-1.5 h-1.5 rounded-full bg-white/55" />
                </button>
              )}
            </div>
          </div>
        </aside>

        {/* Level-2 Floating Submenu Panel (Two-Level Navigation) */}
        {flyoutState && (activeFlyoutEntry || isDynamicStorageFlyout) && (
          <div
            ref={flyoutPanelRef}
            onMouseEnter={() => clearFlyoutCloseTimer()}
            onMouseLeave={() => scheduleFlyoutClose()}
            className="fixed z-[60] rounded-xl border border-white/15 shadow-2xl text-white flex flex-col overflow-visible animate-in fade-in duration-150"
            style={{
              backgroundColor: resolvedSidebarBg,
              left: `${flyoutState.left}px`,
              ...(flyoutState.anchorBottom !== undefined
                ? { bottom: `${flyoutState.anchorBottom}px` }
                : { top: `${flyoutState.top}px` }),
              width:
                isDynamicStorageFlyout || (activeFlyoutEntry?.item.children?.length || 0) > 0
                  ? '292px'
                  : 'auto',
              minWidth: '210px',
              maxWidth: '308px',
              maxHeight: 'calc(100vh - 2rem)'
            }}
          >
            {/* Invisible hover bridge between icon rail and Level-2 panel */}
            <div className="absolute -left-3 inset-y-0 w-3" />

            {isDynamicStorageFlyout ? (
              <>
                <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-white"
                      style={{ backgroundColor: resolvedAccentColor }}
                    >
                      <MapPin className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-white truncate">สถานที่จัดเก็บ</div>
                      <div className="text-[10.5px] text-slate-400">{categories.length} รายการ</div>
                    </div>
                  </div>
                </div>
                <div className="p-2 space-y-1 overflow-y-auto max-h-[calc(100vh-7.5rem)]">
                  {categories.map(cat => {
                    const isCatSelected = selectedCategory === cat.name;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          clearFlyoutCloseTimer();
                          setFlyoutState(null);
                          onSelectMainTab('catalog');
                          onSelectCategory?.(cat.name);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-lg text-xs transition flex items-center justify-between cursor-pointer ${
                          isCatSelected
                            ? 'text-white font-semibold shadow-xs'
                            : 'text-slate-200 hover:bg-white/10 hover:text-white'
                        }`}
                        style={isCatSelected ? { backgroundColor: resolvedAccentColor } : undefined}
                      >
                        <span className="truncate">{cat.name}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : activeFlyoutEntry ? (
              (() => {
                const { item, groupLabel } = activeFlyoutEntry;
                const children = item.children || [];
                const hasChildren = children.length > 0;
                const isLeafActive =
                  !isProfileActive &&
                  (isPortalView
                    ? activeSubItemId === item.id
                    : (activeTab === 'system_admin' && item.payload === activeSystemAdminSubTab) ||
                      activeSubItemId === item.id);

                if (!hasChildren) {
                  return (
                    <div className="p-2">
                      <div className="px-2.5 pt-1 pb-1.5 text-[10.5px] font-medium text-slate-400 truncate">
                        {groupLabel}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectFromFlyout(item)}
                        className={`w-full text-left px-3 py-2 rounded-lg text-[13px] font-semibold transition flex items-center gap-2.5 cursor-pointer ${
                          isLeafActive
                            ? 'text-white shadow-xs'
                            : 'text-slate-100 hover:bg-white/10 hover:text-white'
                        }`}
                        style={isLeafActive ? { backgroundColor: resolvedAccentColor } : undefined}
                      >
                        <span className="shrink-0 opacity-90">
                          {renderItemIcon(item.iconName, 'w-4 h-4')}
                        </span>
                        <span className="leading-snug">{item.label}</span>
                      </button>
                    </div>
                  );
                }

                return (
                  <>
                    {/* Level-2 Panel Header */}
                    <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center gap-2.5 shrink-0">
                      <span
                        className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-white"
                        style={{ backgroundColor: resolvedAccentColor }}
                      >
                        {renderItemIcon(item.iconName, 'w-4 h-4')}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-bold text-white leading-snug line-clamp-2">
                          {item.label}
                        </div>
                        <div className="text-[10.5px] text-slate-400 truncate">{groupLabel}</div>
                      </div>
                    </div>

                    {/* Level-2 Submenu Items (supports nested Level-3 sub-groups) */}
                    <div className="p-2 space-y-1.5 overflow-y-auto max-h-[calc(100vh-8rem)]">
                      {children.map(child => {
                        const hasGrandChildren = Boolean(child.children && child.children.length > 0);
                        if (hasGrandChildren) {
                          const isSubGroupOpen = expandedParents[child.id] !== false;
                          const isGrandChildActive = child.children!.some(gc => gc.id === activeSubItemId);

                          return (
                            <div key={child.id} className="space-y-1">
                              <button
                                type="button"
                                onClick={() => toggleParent(child.id)}
                                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[12px] font-semibold transition cursor-pointer ${
                                  isGrandChildActive
                                    ? 'bg-white/15 text-amber-200'
                                    : 'text-slate-200 hover:bg-white/10 hover:text-white'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0 text-left">
                                  {child.iconName && (
                                    <span className="shrink-0 opacity-90">
                                      {renderItemIcon(child.iconName, 'w-3.5 h-3.5')}
                                    </span>
                                  )}
                                  <span className="truncate">{child.label}</span>
                                </span>
                                <span className="text-slate-400 shrink-0 ml-1">
                                  {isSubGroupOpen ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </span>
                              </button>

                              {isSubGroupOpen && (
                                <div className="pl-3 space-y-1 border-l border-white/15 ml-3">
                                  {child.children!.map(gc => {
                                    const isGcActive = activeSubItemId === gc.id;
                                    return (
                                      <button
                                        key={gc.id}
                                        type="button"
                                        onClick={() => handleSelectFromFlyout(gc)}
                                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[12px] transition flex items-start gap-2 cursor-pointer leading-snug ${
                                          isGcActive
                                            ? 'text-white font-semibold shadow-xs'
                                            : 'text-slate-300 hover:bg-white/10 hover:text-white'
                                        }`}
                                        style={isGcActive ? { backgroundColor: resolvedAccentColor } : undefined}
                                      >
                                        {gc.iconName && (
                                          <span className="shrink-0 mt-0.5 opacity-90">
                                            {renderItemIcon(gc.iconName, 'w-3.5 h-3.5')}
                                          </span>
                                        )}
                                        <span className="break-words">{gc.label}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        }

                        const isSubActive = activeSubItemId === child.id;
                        return (
                          <button
                            key={child.id}
                            type="button"
                            onClick={() => handleSelectFromFlyout(child)}
                            className={`w-full text-left px-3 py-2 rounded-lg text-[12.5px] transition flex items-start gap-2 cursor-pointer leading-snug ${
                              isSubActive
                                ? 'text-white font-semibold shadow-xs'
                                : 'text-slate-200 hover:bg-white/10 hover:text-white'
                            }`}
                            style={isSubActive ? { backgroundColor: resolvedAccentColor } : undefined}
                          >
                            {child.iconName && (
                              <span className="shrink-0 mt-0.5 opacity-90">
                                {renderItemIcon(child.iconName, 'w-3.5 h-3.5')}
                              </span>
                            )}
                            <span className="break-words">{child.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                );
              })()
            ) : null}
          </div>
        )}
      </>
    );
  }

  return (
    <aside
      className={`w-full ${activeTab === 'reports' ? 'lg:w-[300px]' : 'lg:w-[270px]'} shrink-0 text-white flex flex-col justify-between select-none z-20 lg:min-h-[calc(100vh-4rem)] transition-colors`}
      style={{ backgroundColor: resolvedSidebarBg }}
    >
      {/* Top Area: Brand Header + Current Tab's Menu Sections */}
      <div className="p-5 space-y-5 overflow-y-auto">
        {/* Top Brand Header */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className="w-11 h-11 rounded-full flex items-center justify-center text-white font-black text-lg tracking-tighter shrink-0 shadow-md"
              style={{ backgroundColor: resolvedAccentColor }}
            >
              IAB
            </div>
            <div className="truncate">
              <span className="text-[19px] font-bold text-white tracking-tight block truncate leading-tight">
                {currentTabNode.shortBrand}
              </span>
              <span className="text-[11px] text-slate-400 block truncate">
                {currentTabNode.subtitle}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleCollapse}
            title="ย่อแถบเมนูด้านซ้าย"
            className="hidden lg:flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>

        {/* Optional Quick Filter when browsing Reports */}
        {activeTab === 'reports' && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={reportSidebarSearch}
              onChange={e => setReportSidebarSearch(e.target.value)}
              placeholder="ค้นหาชื่อรายงาน..."
              className="w-full pl-8 pr-3 py-2 bg-white/10 border border-white/15 rounded-lg text-xs text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-400"
            />
          </div>
        )}

        {/* Menu Sections for ONLY the Active Main Tab */}
        <div className="space-y-6">
          {currentTabNode.groups.map(group => {
            const rq = activeTab === 'reports' ? reportSidebarSearch.trim().toLowerCase() : '';
            const visibleItems = group.items.filter(item => {
              if (!isSidebarItemPermitted(item)) return false;
              if (activeTab === 'admin' && SET_A_IDS.includes(item.id)) {
                return isSetAActive;
              }
              if (activeTab === 'circulation' && MEMBER_DETAIL_SUB_IDS.includes(item.id)) {
                return isMemberDetailActive;
              }
              if (activeTab === 'circulation' && MEMBER_MGMT_SUB_IDS.includes(item.id)) {
                return isMemberMgmtActive;
              }
              if (rq) {
                const matchParent = item.label.toLowerCase().includes(rq);
                const matchChild = (item.children || []).some(
                  c =>
                    c.label.toLowerCase().includes(rq) ||
                    (c.children || []).some(gc => gc.label.toLowerCase().includes(rq))
                );
                return matchParent || matchChild;
              }
              return true;
            });
            if (visibleItems.length === 0) return null;

            return (
              <div key={group.id} className="space-y-2">
                {/* Section Heading matching "Main Menu" / "General" / "Account" */}
                <div className="px-2 text-[14px] font-semibold text-white tracking-wide">
                  {group.label}
                </div>

                {/* Section Menu Items */}
                <div className="space-y-1">
                  {visibleItems.map(item => {
                  const hasChildren = Boolean(item.children && item.children.length > 0);
                  const isChildActive =
                    hasChildren &&
                    item.children!.some(
                      c => c.id === activeSubItemId || (c.children || []).some(gc => gc.id === activeSubItemId)
                    );
                  const isParentOpen = Boolean(
                    expandedParents[item.id] ||
                      (rq &&
                        (item.children || []).some(
                          c =>
                            c.label.toLowerCase().includes(rq) ||
                            (c.children || []).some(gc => gc.label.toLowerCase().includes(rq))
                        ))
                  );
                  const isItemActive = isPortalView
                    ? activeSubItemId === item.id || isChildActive
                    : (activeTab === 'system_admin' && item.payload === activeSystemAdminSubTab) ||
                      activeSubItemId === item.id ||
                      isChildActive;

                  const filteredChildren = rq && hasChildren
                    ? item.children!.filter(
                        c =>
                          c.label.toLowerCase().includes(rq) ||
                          item.label.toLowerCase().includes(rq) ||
                          (c.children || []).some(gc => gc.label.toLowerCase().includes(rq))
                      )
                    : item.children;

                  return (
                    <div key={item.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (hasChildren) {
                            toggleParent(item.id);
                          } else {
                            onSelectSubItem(item);
                          }
                        }}
                        title={item.label}
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-[13.5px] font-medium transition cursor-pointer ${
                          isItemActive
                            ? 'bg-white/15 text-white font-semibold'
                            : 'text-slate-200 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 text-left">
                          <span className="shrink-0 text-white">
                            {renderItemIcon(item.iconName, 'w-[18px] h-[18px]')}
                          </span>
                          <span className="truncate">{item.label}</span>
                        </div>
                        {hasChildren && (
                          <span className="text-slate-400 shrink-0 ml-1">
                            {isParentOpen ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </span>
                        )}
                      </button>

                      {/* Multi-level Collapsible Sub-items (supports 2nd & 3rd level groups) */}
                      {hasChildren && isParentOpen && filteredChildren && (
                        <div className="pl-4 pr-1 py-1 space-y-1.5 border-l border-white/15 ml-4">
                          {filteredChildren.map(child => {
                            const hasGrandChildren = Boolean(child.children && child.children.length > 0);
                            if (hasGrandChildren) {
                              const isGrandChildActive = child.children!.some(gc => gc.id === activeSubItemId);
                              const isSubGroupOpen = Boolean(
                                expandedParents[child.id] ||
                                  (rq &&
                                    (child.label.toLowerCase().includes(rq) ||
                                      child.children!.some(gc => gc.label.toLowerCase().includes(rq))))
                              );
                              const visibleGrandChildren = rq
                                ? child.children!.filter(
                                    gc =>
                                      gc.label.toLowerCase().includes(rq) ||
                                      child.label.toLowerCase().includes(rq) ||
                                      item.label.toLowerCase().includes(rq)
                                  )
                                : child.children!;

                              return (
                                <div key={child.id} className="space-y-1 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => toggleParent(child.id)}
                                    title={child.label}
                                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12px] font-semibold transition cursor-pointer ${
                                      isGrandChildActive
                                        ? 'bg-white/15 text-amber-200'
                                        : 'text-slate-200 hover:bg-white/10 hover:text-white'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2 min-w-0 text-left">
                                      {child.iconName && (
                                        <span className="shrink-0 opacity-90">
                                          {renderItemIcon(child.iconName, 'w-3.5 h-3.5')}
                                        </span>
                                      )}
                                      <span className="truncate">{child.label}</span>
                                    </span>
                                    <span className="text-slate-400 shrink-0 ml-1">
                                      {isSubGroupOpen ? (
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      ) : (
                                        <ChevronRight className="w-3.5 h-3.5" />
                                      )}
                                    </span>
                                  </button>

                                  {isSubGroupOpen && visibleGrandChildren.length > 0 && (
                                    <div className="pl-3 pr-0.5 py-0.5 space-y-1 border-l border-white/15 ml-3">
                                      {visibleGrandChildren.map(gc => {
                                        const isGcActive = activeSubItemId === gc.id;
                                        return (
                                          <button
                                            key={gc.id}
                                            type="button"
                                            onClick={() => onSelectSubItem(gc)}
                                            title={gc.label}
                                            className={`w-full text-left px-2.5 py-1.5 rounded-md text-[11.5px] transition flex items-start justify-between gap-2 cursor-pointer leading-snug ${
                                              isGcActive
                                                ? 'text-white font-semibold shadow-xs'
                                                : 'text-slate-300 hover:bg-white/10 hover:text-white'
                                            }`}
                                            style={isGcActive ? { backgroundColor: resolvedAccentColor } : undefined}
                                          >
                                            <span className="flex items-start gap-2 min-w-0">
                                              {gc.iconName && (
                                                <span className="shrink-0 mt-0.5 opacity-90">
                                                  {renderItemIcon(gc.iconName, 'w-3.5 h-3.5')}
                                                </span>
                                              )}
                                              <span className="break-words">{gc.label}</span>
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              );
                            }

                            const isSubActive = activeSubItemId === child.id;
                            return (
                              <button
                                key={child.id}
                                type="button"
                                onClick={() => onSelectSubItem(child)}
                                title={child.label}
                                className={`w-full text-left px-3 py-2 rounded-md text-xs transition flex items-start justify-between gap-2 cursor-pointer leading-snug ${
                                  isSubActive
                                    ? 'text-white font-semibold shadow-xs'
                                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                                }`}
                                style={isSubActive ? { backgroundColor: resolvedAccentColor } : undefined}
                              >
                                <span className="flex items-start gap-2 min-w-0">
                                  {child.iconName && (
                                    <span className="shrink-0 mt-0.5 opacity-90">
                                      {renderItemIcon(child.iconName, 'w-3.5 h-3.5')}
                                    </span>
                                  )}
                                  <span className="break-words">{child.label}</span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

          {/* Dynamic Storage Locations collapsible item when on 'catalog' tab */}
          {activeTab === 'catalog' && categories.length > 0 && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => toggleParent('cat_dynamic_storage')}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-[14px] font-medium transition cursor-pointer ${
                  selectedCategory
                    ? 'bg-white/15 text-white font-semibold'
                    : 'text-slate-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-4 min-w-0">
                  <MapPin className="w-5 h-5 text-white shrink-0" />
                  <span className="truncate">สถานที่จัดเก็บ ({categories.length})</span>
                </div>
                <span className="text-slate-400 shrink-0 ml-1">
                  {expandedParents['cat_dynamic_storage'] ? (
                    <ChevronDown className="w-4 h-4" />
                  ) : (
                    <ChevronRight className="w-4 h-4" />
                  )}
                </span>
              </button>

              {expandedParents['cat_dynamic_storage'] && (
                <div className="pl-11 pr-2 py-1 space-y-1 border-l border-white/15 ml-5 max-h-48 overflow-y-auto">
                  {categories.map(cat => {
                    const isCatSelected = selectedCategory === cat.name;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          onSelectMainTab('catalog');
                          onSelectCategory?.(cat.name);
                        }}
                        className={`w-full text-left px-3 py-1.5 rounded-md text-xs transition flex items-center justify-between cursor-pointer ${
                          isCatSelected
                            ? 'bg-[#5346e0] text-white font-semibold'
                            : 'text-slate-300 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <span className="truncate">{cat.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};

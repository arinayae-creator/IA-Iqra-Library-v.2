import { loadPortalConfigFromDb, savePortalConfigToDb } from './systemAdminPortal';

// ============================================================================
// 1. Book Suggestions & Selection (เสนอซื้อและคัดเลือก / เสนอซื้อเข้าห้องสมุด)
// ============================================================================
export type BookSuggestionStatus =
  | 'pending'
  | 'reviewing'
  | 'approved'
  | 'ordered'
  | 'received'
  | 'rejected'
  | 'duplicate';

export interface BookSuggestionItem {
  id: string;
  title: string;
  author: string;
  isbn: string;
  publisher: string;
  category: string;
  estimatedPrice: number;
  quantity: number;
  requesterName: string;
  requesterRole: 'student' | 'teacher' | 'staff';
  requesterClassOrDept: string;
  requesterContact: string;
  requesterMemberId?: string;
  requesterBarcode?: string;
  reason: string;
  sourceChannel: 'opac' | 'counter' | 'line';
  status: BookSuggestionStatus;
  duplicateMatchBookId?: string;
  duplicateMatchTitle?: string;
  staffNote?: string;
  linkedPoNumber?: string;
  fiscalYear?: string;
  projectName?: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// 2. Technical & Conservation (งานเทคนิคและซ่อมบำรุง)
// ============================================================================
export type RepairStatus = 'damaged' | 'waiting_repair' | 'in_repair' | 'repaired' | 'weeded';

export interface BookRepairRecord {
  id: string;
  bookId: string;
  barcode: string;
  title: string;
  callNumber: string;
  damageType: string;
  status: RepairStatus;
  repairMethod: string;
  repairCost: number;
  repairedBy: string;
  reportedDate: string;
  completedDate?: string;
  notes?: string;
}

export type CoverPresetSize = 'a4' | 'a5' | 'pocket' | 'square' | 'spine';

export interface CoverDesignProject {
  id: string;
  title: string;
  bookId?: string;
  barcode?: string;
  presetSize: CoverPresetSize;
  widthMm: number;
  heightMm: number;
  canvaTemplateUrl: string;
  canvaDesignUrl: string;
  previewImageUrl?: string;
  notes?: string;
  updatedAt: string;
  createdBy: string;
}

export interface StocktakingScannedItem {
  bookId: string;
  barcode: string;
  title: string;
  callNumber: string;
  scannedAt: string;
  scannedBy: string;
  outOfScope?: boolean;
}

export interface StocktakingSession {
  id: string;
  name: string;
  fiscalYear: string;
  scopeLocation: string; // 'ALL' or storage location name
  status: 'active' | 'completed';
  startedAt: string;
  completedAt?: string;
  createdBy: string;
  scannedItems: StocktakingScannedItem[];
  notes?: string;
}

// ============================================================================
// 3. Printing & Support (งานพิมพ์และสนับสนุน)
// ============================================================================
export type MemberCardThemeId = 'classic_navy' | 'emerald_school' | 'royal_gold' | 'minimal_slate' | 'pastel_sky';

export interface MemberCardPrintSettings {
  themeId: MemberCardThemeId;
  cardWidthCm: number; // Default 5.2 cm
  cardHeightCm: number; // Default 8.0 cm
  foldLayout: 'side_by_side_fold' | 'separate_front_back';
  codeType: 'barcode' | 'qr' | 'both';
  showPhoto: boolean;
  showDepartment: boolean;
  showExpiry: boolean;
  showFoldGuide: boolean;
  customHeaderTitle: string;
  customSubTitle: string;
  backTitle: string;
  overrideBackText?: string;
  accentColor: string;
}

export const DEFAULT_MEMBER_CARD_SETTINGS: MemberCardPrintSettings = {
  themeId: 'classic_navy',
  cardWidthCm: 5.2,
  cardHeightCm: 8.0,
  foldLayout: 'side_by_side_fold',
  codeType: 'both',
  showPhoto: true,
  showDepartment: true,
  showExpiry: true,
  showFoldGuide: true,
  customHeaderTitle: 'บัตรประจำตัวสมาชิกห้องสมุด',
  customSubTitle: 'LIBRARY MEMBER CARD',
  backTitle: 'ระเบียบและข้อควรปฏิบัติในการใช้บัตร',
  accentColor: '#1e3a8a',
};

export type ShelfGuideStyle = 'banner_header' | 'table_tent' | 'shelf_strip';
export type ShelfGuideIconKey =
  | 'book'
  | 'cpu'
  | 'brain'
  | 'moon'
  | 'users'
  | 'languages'
  | 'flask'
  | 'wrench'
  | 'palette'
  | 'feather'
  | 'globe'
  | 'sparkles'
  | 'star';

export interface ShelfGuideItem {
  id: string;
  code: string;
  titleTh: string;
  titleEn: string;
  subtitle?: string;
  color1: string;
  color2?: string;
  hasColor2?: boolean;
  iconKey: ShelfGuideIconKey;
  symbolText?: string; // Custom symbol / emoji / short code
  selected?: boolean;
}

export const DEFAULT_SHELF_GUIDES: ShelfGuideItem[] = [
  { id: 'sg_000', code: '000', titleTh: 'เบ็ดเตล็ดและวิทยาการคอมพิวเตอร์', titleEn: 'Generalities & Computer Science', color1: '#334155', iconKey: 'cpu', selected: true },
  { id: 'sg_100', code: '100', titleTh: 'ปรัชญาและจิตวิทยา', titleEn: 'Philosophy & Psychology', color1: '#7c3aed', iconKey: 'brain', selected: true },
  { id: 'sg_200', code: '200', titleTh: 'ศาสนาและอิสลามศึกษา', titleEn: 'Religion & Islamic Studies', color1: '#059669', iconKey: 'moon', selected: true },
  { id: 'sg_300', code: '300', titleTh: 'สังคมศาสตร์', titleEn: 'Social Sciences', color1: '#d97706', iconKey: 'users', selected: true },
  { id: 'sg_400', code: '400', titleTh: 'ภาษาศาสตร์', titleEn: 'Language', color1: '#0284c7', iconKey: 'languages', selected: true },
  { id: 'sg_500', code: '500', titleTh: 'วิทยาศาสตร์และคณิตศาสตร์', titleEn: 'Natural Sciences & Mathematics', color1: '#16a34a', iconKey: 'flask', selected: true },
  { id: 'sg_600', code: '600', titleTh: 'เทคโนโลยีและวิทยาศาสตร์ประยุกต์', titleEn: 'Technology & Applied Sciences', color1: '#ea580c', iconKey: 'wrench', selected: true },
  { id: 'sg_700', code: '700', titleTh: 'ศิลปกรรมและนันทนาการ', titleEn: 'The Arts & Recreation', color1: '#db2777', iconKey: 'palette', selected: true },
  { id: 'sg_800', code: '800', titleTh: 'วรรณคดีและวรรณกรรม', titleEn: 'Literature', color1: '#dc2626', iconKey: 'feather', selected: true },
  { id: 'sg_900', code: '900', titleTh: 'ประวัติศาสตร์และภูมิศาสตร์', titleEn: 'History & Geography', color1: '#854d0e', iconKey: 'globe', selected: true },
  { id: 'sg_fic', code: 'น / ย', titleTh: 'นวนิยายและวรรณกรรมเยาวชน', titleEn: 'Fiction & Youth Literature', color1: '#0d9488', color2: '#f59e0b', hasColor2: true, iconKey: 'sparkles', selected: false },
  { id: 'sg_ref', code: 'อ / R', titleTh: 'หนังสืออ้างอิงและพจนานุกรม', titleEn: 'Reference & Dictionaries', color1: '#1d4ed8', color2: '#e11d48', hasColor2: true, iconKey: 'star', selected: false },
];

// ============================================================================
// 4. Reading Promotion (งานส่งเสริมการอ่าน)
// ============================================================================
export interface ActivityParticipant {
  id: string;
  mbrid?: number;
  barcode: string;
  memberName: string;
  department: string;
  registeredAt: string;
  attended: boolean;
  pointsAwarded: number;
}

export interface LibraryActivityItem {
  id: string;
  title: string;
  category: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  location: string;
  targetGroup: string;
  maxParticipants: number;
  rewardPoints: number;
  status: 'planned' | 'open' | 'completed' | 'cancelled';
  description: string;
  summaryOutcome: string;
  participants: ActivityParticipant[];
  createdBy: string;
  createdAt: string;
}

export interface ReadingPointEntry {
  id: string;
  mbrid?: number;
  barcode: string;
  memberName: string;
  department: string;
  points: number; // positive = earn, negative = redeem
  sourceType: 'borrow' | 'book_review' | 'activity' | 'bonus' | 'redeem';
  reason: string;
  termLabel: string; // e.g., "ภาคเรียนที่ 2/2569"
  recordedAt: string;
  recordedBy: string;
}

export interface ReadingRewardItem {
  id: string;
  name: string;
  pointsCost: number;
  stock: number;
  category: string;
  description?: string;
  isActive: boolean;
}

export interface ReadingPointsStore {
  entries: ReadingPointEntry[];
  rewards: ReadingRewardItem[];
}

export const DEFAULT_READING_POINTS_STORE: ReadingPointsStore = {
  entries: [],
  rewards: [
    { id: 'rwd_1', name: 'สมุดโน้ตที่ระลึกห้องสมุด', pointsCost: 30, stock: 50, category: 'เครื่องเขียน', description: 'สมุดบันทึกปกแข็งพิมพ์ลายห้องสมุด', isActive: true },
    { id: 'rwd_2', name: 'ชุดปากกาสีไฮไลท์', pointsCost: 50, stock: 30, category: 'เครื่องเขียน', description: 'ปากกาเน้นข้อความ 4 สี', isActive: true },
    { id: 'rwd_3', name: 'คูปองสิทธิ์ยืมหนังสือเพิ่ม 2 เล่ม (1 เดือน)', pointsCost: 80, stock: 100, category: 'สิทธิพิเศษ', description: 'เพิ่มโควต้ายืมหนังสือชั่วคราว', isActive: true },
    { id: 'rwd_4', name: 'กระเป๋าผ้าแคนวาสยอดนักอ่าน', pointsCost: 150, stock: 20, category: 'ของที่ระลึก', description: 'กระเป๋าผ้ารักษ์โลกลายพิเศษ', isActive: true },
  ],
};

export type CertificateThemeId = 'royal_gold' | 'modern_indigo' | 'emerald_classic';

export interface CertificateBatchRecord {
  id: string;
  batchTitle: string;
  eventTitle: string;
  recipientCount: number;
  issuedDate: string;
  createdBy: string;
}

// ============================================================================
// 5. Library Services (งานบริการ)
// ============================================================================
export interface OpacServicePageItem {
  id: string;
  slug: string;
  titleTh: string;
  titleEn: string;
  summary: string;
  content: string;
  iconKey: 'book' | 'clock' | 'shield' | 'monitor' | 'users' | 'file' | 'calendar' | 'info';
  isVisible: boolean;
  sortOrder: number;
  isSystemDefault?: boolean;
  updatedAt: string;
}

export const DEFAULT_OPAC_SERVICE_PAGES: OpacServicePageItem[] = [
  {
    id: 'svc_page_rules',
    slug: 'rules',
    titleTh: 'ระเบียบการใช้ห้องสมุด',
    titleEn: 'Library Regulations',
    summary: 'ข้อปฏิบัติ สิทธิ์การยืม-คืน และเวลาเปิดให้บริการของห้องสมุด',
    content:
      '1. แสดงบัตรสมาชิกหรือแจ้งรหัสสมาชิกทุกครั้งเมื่อยืม-คืนทรัพยากร\n2. รักษาความสงบ ไม่ส่งเสียงดัง และงดนำอาหาร/เครื่องดื่มเข้ามาในพื้นที่อ่านหนังสือ\n3. ส่งคืนหนังสือภายในกำหนดเวลา หากเกินกำหนดจะมีค่าปรับตามระเบียบห้องสมุด\n4. หากหนังสือชำรุดหรือสูญหาย กรุณาแจ้งเจ้าหน้าที่ห้องสมุดทันที',
    iconKey: 'shield',
    isVisible: true,
    sortOrder: 1,
    isSystemDefault: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'svc_page_guide',
    slug: 'borrowing-guide',
    titleTh: 'คู่มือการยืม-คืนและจองหนังสือ',
    titleEn: 'Borrowing & Hold Guide',
    summary: 'ขั้นตอนการสืบค้น จองออนไลน์ และต่ออายุการยืมผ่านระบบ OPAC',
    content:
      'ขั้นตอนการใช้บริการยืม-คืนออนไลน์:\n• สืบค้นหนังสือที่ต้องการผ่านหน้าสืบค้น OPAC\n• เข้าสู่ระบบสมาชิกด้วยรหัสสมาชิก เพื่อตรวจสอบประวัติการยืมและกดต่ออายุออนไลน์\n• กดจองหนังสือที่ถูกยืมอยู่ ระบบจะแจ้งเตือนผ่าน LINE OA และกระดิ่ง OPAC ทันทีเมื่อหนังสือพร้อมรับ',
    iconKey: 'book',
    isVisible: true,
    sortOrder: 2,
    updatedAt: new Date().toISOString(),
  },
];

export interface RoomBookingItem {
  id: string;
  roomName: string;
  bookingDate: string; // YYYY-MM-DD
  periodLabel: string; // e.g., "คาบ 1 (08:30-09:20)"
  startTime: string;
  endTime: string;
  requesterName: string;
  requesterRole: 'teacher' | 'staff' | 'student';
  classOrDepartment: string;
  subjectOrPurpose: string;
  attendeeCount: number;
  lockWholeLibrary: boolean;
  status: 'approved' | 'pending' | 'cancelled';
  notes?: string;
  createdAt: string;
}

export const DEFAULT_LIBRARY_ROOMS = [
  'พื้นที่อ่านหนังสือหลัก (ทั้งห้องสมุด / ล็อคคาบเรียน)',
  'โซนสืบค้นและคอมพิวเตอร์ห้องสมุด',
  'มุมนิทานและกิจกรรมส่งเสริมการอ่าน',
  'ห้องประชุมกลุ่มย่อย / มุมติวหนังสือ',
];

export const DEFAULT_CLASS_PERIODS = [
  { label: 'คาบ 1 (08:30 - 09:20)', start: '08:30', end: '09:20' },
  { label: 'คาบ 2 (09:20 - 10:10)', start: '09:20', end: '10:10' },
  { label: 'คาบ 3 (10:20 - 11:10)', start: '10:20', end: '11:10' },
  { label: 'คาบ 4 (11:10 - 12:00)', start: '11:10', end: '12:00' },
  { label: 'พักกลางวัน (12:00 - 13:00)', start: '12:00', end: '13:00' },
  { label: 'คาบ 5 (13:00 - 13:50)', start: '13:00', end: '13:50' },
  { label: 'คาบ 6 (13:50 - 14:40)', start: '13:50', end: '14:40' },
  { label: 'คาบ 7 (14:40 - 15:30)', start: '14:40', end: '15:30' },
  { label: 'หลังเลิกเรียน (15:30 - 16:30)', start: '15:30', end: '16:30' },
];

export interface PcStationConfigItem {
  id: string;
  code: string; // e.g., "PC-01"
  name: string;
  zone: string;
  status: 'available' | 'maintenance';
  specs?: string;
}

export const DEFAULT_PC_STATIONS: PcStationConfigItem[] = [
  { id: 'PC-01', code: 'PC-01', name: 'เครื่องที่ 1 (โซนสืบค้น OPAC)', zone: 'โซนหน้าเคาน์เตอร์', status: 'available' },
  { id: 'PC-02', code: 'PC-02', name: 'เครื่องที่ 2 (โซนสืบค้น OPAC)', zone: 'โซนหน้าเคาน์เตอร์', status: 'available' },
  { id: 'PC-03', code: 'PC-03', name: 'เครื่องที่ 3 (อินเทอร์เน็ต/รายงาน)', zone: 'โซนคอมพิวเตอร์', status: 'available' },
  { id: 'PC-04', code: 'PC-04', name: 'เครื่องที่ 4 (อินเทอร์เน็ต/รายงาน)', zone: 'โซนคอมพิวเตอร์', status: 'available' },
  { id: 'PC-05', code: 'PC-05', name: 'เครื่องที่ 5 (อินเทอร์เน็ต/รายงาน)', zone: 'โซนคอมพิวเตอร์', status: 'available' },
  { id: 'PC-06', code: 'PC-06', name: 'เครื่องที่ 6 (อินเทอร์เน็ต/รายงาน)', zone: 'โซนคอมพิวเตอร์', status: 'available' },
];

// ============================================================================
// 6. Documents & Administration (งานเอกสารและสารบรรณ)
// ============================================================================
export interface OfficialDocumentRecord {
  id: string;
  direction: 'incoming' | 'outgoing';
  regNumber: string; // เลขทะเบียนรับ/ส่ง เช่น 001/2569
  docNumber: string; // เลขที่หนังสือราชการ เช่น ศธ 04001/123
  docDate: string;
  registeredDate: string;
  fromOrg: string;
  toOrg: string;
  subject: string;
  actionTaken: string;
  urgency: 'normal' | 'urgent' | 'very_urgent';
  status: 'received' | 'in_progress' | 'completed' | 'archived';
  fileName?: string;
  fileDataUrl?: string;
  recordedBy: string;
}

export interface LibraryFormTemplate {
  id: string;
  code: string;
  title: string;
  category: 'จัดหา/เสนอซื้อ' | 'บริการ/สถานที่' | 'บริจาคหนังสือ' | 'สมาชิก/ค่าปรับ' | 'สารบรรณทั่วไป';
  description: string;
  printableBody: string;
  fileName?: string;
  fileDataUrl?: string;
  updatedAt: string;
  updatedBy: string;
}

export const DEFAULT_FORM_TEMPLATES: LibraryFormTemplate[] = [
  {
    id: 'frm_suggest_book',
    code: 'LIB-F01',
    title: 'ใบขอเสนอซื้อหนังสือและสื่อการเรียนรู้เข้าห้องสมุด',
    category: 'จัดหา/เสนอซื้อ',
    description: 'แบบฟอร์มสำหรับครูและนักเรียนเสนอรายชื่อหนังสือที่ต้องการให้ห้องสมุดจัดซื้อ',
    printableBody:
      'แบบฟอร์มเสนอซื้อหนังสือเข้าห้องสมุด\nชื่อ-สกุลผู้เสนอ: ............................................ ชั้น/กลุ่มสาระ: ............................\nชื่อหนังสือ: ..........................................................................................................\nผู้แต่ง / สำนักพิมพ์: ........................................ ISBN: .........................................\nราคาโดยประมาณ: .................. บาท  จำนวน: ........ เล่ม\nเหตุผลประกอบการเสนอซื้อ: ....................................................................................',
    updatedAt: new Date().toISOString(),
    updatedBy: 'ระบบมาตรฐานห้องสมุด',
  },
  {
    id: 'frm_room_booking',
    code: 'LIB-F02',
    title: 'ใบขออนุญาตใช้พื้นที่ห้องสมุดและจองคาบเรียน',
    category: 'บริการ/สถานที่',
    description: 'แบบฟอร์มสำหรับครูผู้สอนขอใช้พื้นที่จัดกิจกรรมการเรียนรู้ในห้องสมุด',
    printableBody:
      'ใบขออนุญาตใช้พื้นที่ห้องสมุดและจองคาบเรียน\nชื่อครูผู้สอน: ............................................... กลุ่มสาระการเรียนรู้: ......................\nวันที่ขอใช้: ............................ คาบเรียน/เวลา: ....................................................\nระดับชั้น / จำนวนนักเรียน: ....................................... คน\nรายวิชา / กิจกรรมที่จัด: .........................................................................................',
    updatedAt: new Date().toISOString(),
    updatedBy: 'ระบบมาตรฐานห้องสมุด',
  },
  {
    id: 'frm_book_donation',
    code: 'LIB-F03',
    title: 'แบบฟอร์มรับบริจาคหนังสือและทรัพยากรสารสนเทศ',
    category: 'บริจาคหนังสือ',
    description: 'หนังสือตอบรับและรายการหนังสือที่ได้รับบริจาคเข้าห้องสมุด',
    printableBody:
      'แบบฟอร์มรับบริจาคหนังสือเข้าห้องสมุด\nวันที่รับบริจาค: ............................ ชื่อผู้บริจาค: ..................................................\nหน่วยงาน / เบอร์โทรติดต่อ: ...................................................................................\nจำนวนหนังสือที่บริจาคทั้งหมด: .................... เล่ม  มูลค่าโดยประมาณ: ................ บาท\nหมายเหตุ: ............................................................................................................',
    updatedAt: new Date().toISOString(),
    updatedBy: 'ระบบมาตรฐานห้องสมุด',
  },
];

export interface OfficeSupplyItem {
  id: string;
  code: string;
  name: string;
  unit: string;
  category: string;
  currentStock: number;
  minStock: number;
  unitPrice: number;
  updatedAt: string;
}

export interface SupplyTransaction {
  id: string;
  supplyId: string;
  supplyName: string;
  type: 'in' | 'out';
  quantity: number;
  unit: string;
  date: string;
  person: string;
  note?: string;
}

export interface EquipmentAssetItem {
  id: string;
  assetCode: string;
  name: string;
  category: string;
  brandModel: string;
  acquiredDate: string;
  price: number;
  location: string;
  condition: 'good' | 'needs_repair' | 'broken' | 'disposed';
  custodian: string;
  notes?: string;
}

export interface SuppliesEquipmentStore {
  supplies: OfficeSupplyItem[];
  transactions: SupplyTransaction[];
  equipment: EquipmentAssetItem[];
}

export const DEFAULT_SUPPLIES_EQUIPMENT_STORE: SuppliesEquipmentStore = {
  supplies: [
    { id: 'sup_1', code: 'MAT-001', name: 'สติ๊กเกอร์บาร์โค้ดสันหนังสือ (ม้วน/แผ่น)', unit: 'แพ็ค', category: 'งานเทคนิค/สันหนังสือ', currentStock: 12, minStock: 5, unitPrice: 120, updatedAt: new Date().toISOString() },
    { id: 'sup_2', code: 'MAT-002', name: 'เทปใสเคลือบสันหนังสือ (หน้ากว้าง 2 นิ้ว)', unit: 'ม้วน', category: 'งานซ่อมหนังสือ', currentStock: 18, minStock: 6, unitPrice: 45, updatedAt: new Date().toISOString() },
    { id: 'sup_3', code: 'MAT-003', name: 'หมึกพิมพ์เครื่องพิมพ์สี / เลเซอร์', unit: 'ตลับ', category: 'งานพิมพ์เอกสาร', currentStock: 4, minStock: 2, unitPrice: 850, updatedAt: new Date().toISOString() },
    { id: 'sup_4', code: 'MAT-004', name: 'ฟิล์มเคลือบบัตรสมาชิก A4 / ขนาดบัตร', unit: 'กล่อง', category: 'งานบัตรสมาชิก', currentStock: 6, minStock: 3, unitPrice: 180, updatedAt: new Date().toISOString() },
  ],
  transactions: [],
  equipment: [
    { id: 'eq_1', assetCode: 'LIB-EQ-2568-001', name: 'เครื่องสแกนบาร์โค้ดตั้งโต๊ะ 2D', category: 'อุปกรณ์ยืม-คืน', brandModel: 'Honeywell / USB', acquiredDate: '2025-05-15', price: 3200, location: 'เคาน์เตอร์บริการยืม-คืน', condition: 'good', custodian: 'บรรณารักษ์ห้องสมุด' },
    { id: 'eq_2', assetCode: 'LIB-EQ-2568-002', name: 'เครื่องพิมพ์ใบเสร็จความร้อน 80mm', category: 'อุปกรณ์ยืม-คืน', brandModel: 'Thermal POS 80mm', acquiredDate: '2025-05-15', price: 2500, location: 'เคาน์เตอร์บริการยืม-คืน', condition: 'good', custodian: 'บรรณารักษ์ห้องสมุด' },
  ],
};

// ============================================================================
// Persistence Helpers (Supabase system_admin_configs + localStorage cache)
// ============================================================================
export const LM_CONFIG_KEYS = {
  BOOK_SUGGESTIONS: 'lib_book_suggestions',
  TECH_REPAIR: 'lib_tech_repair_records',
  TECH_COVERS: 'lib_tech_cover_designs',
  TECH_STOCKTAKING: 'lib_tech_stocktaking_sessions',
  PRINT_MEMBER_CARDS: 'lib_print_member_card_settings',
  PRINT_SHELF_GUIDES: 'lib_print_shelf_guides',
  PROMO_ACTIVITIES: 'lib_promo_activities',
  PROMO_POINTS: 'lib_promo_reading_points',
  PROMO_CERTIFICATES: 'lib_promo_certificate_logs',
  SVC_OPAC_CMS: 'lib_svc_opac_pages',
  SVC_ROOM_BOOKINGS: 'lib_svc_room_bookings',
  SVC_PC_STATIONS: 'lib_svc_pc_stations',
  DOC_REGISTRY: 'lib_doc_official_registry',
  DOC_TEMPLATES: 'lib_doc_form_templates',
  DOC_INVENTORY: 'lib_doc_supplies_equipment',
} as const;

export function loadLmData<T>(key: string, fallback: T): Promise<T> {
  return loadPortalConfigFromDb<T>(key, `iab_${key}`, fallback);
}

export function saveLmData<T>(key: string, value: T, eventName?: string): Promise<boolean> {
  return savePortalConfigToDb<T>(key, `iab_${key}`, value, eventName || `iab_${key}_updated`);
}

// ============================================================================
// Complete PostgreSQL / Supabase SQL Migration Script
// ============================================================================
export const LIBRARY_MANAGEMENT_SQL = `-- ============================================================================
-- สคริปต์สร้างตารางฐานข้อมูลสำหรับระบบ "บริหารงานห้องสมุด" (Supabase / PostgreSQL)
-- ครอบคลุมทั้ง 6 กลุ่มงาน: จัดหา/เสนอซื้อ, เทคนิค/ซ่อมบำรุง, งานพิมพ์,
-- ส่งเสริมการอ่าน, งานบริการ/OPAC CMS และงานเอกสาร/สารบรรณ/วัสดุครุภัณฑ์
-- ============================================================================

-- 1. ตารางรายการเสนอซื้อหนังสือเข้าห้องสมุด (ใช้ร่วมกันระหว่างงานจัดหาและงานบริการ/OPAC)
CREATE TABLE IF NOT EXISTS public.lib_book_suggestions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT DEFAULT '',
  isbn TEXT DEFAULT '',
  publisher TEXT DEFAULT '',
  category TEXT DEFAULT '',
  estimated_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL DEFAULT 1,
  requester_name TEXT NOT NULL,
  requester_role TEXT NOT NULL DEFAULT 'student', -- student | teacher | staff
  requester_class_dept TEXT DEFAULT '',
  requester_contact TEXT DEFAULT '',
  requester_member_id TEXT DEFAULT '',
  requester_barcode TEXT DEFAULT '',
  reason TEXT DEFAULT '',
  source_channel TEXT NOT NULL DEFAULT 'opac', -- opac | counter | line
  status TEXT NOT NULL DEFAULT 'pending', -- pending | reviewing | approved | ordered | received | rejected | duplicate
  duplicate_match_book_id TEXT,
  duplicate_match_title TEXT,
  staff_note TEXT DEFAULT '',
  linked_po_number TEXT,
  fiscal_year TEXT DEFAULT '',
  project_name TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lib_book_suggestions_status ON public.lib_book_suggestions(status);
CREATE INDEX IF NOT EXISTS idx_lib_book_suggestions_isbn ON public.lib_book_suggestions(isbn);

-- 2.1 ตารางประวัติการซ่อมบำรุงและจำหน่ายหนังสือชำรุด
CREATE TABLE IF NOT EXISTS public.lib_book_repair_logs (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL,
  barcode TEXT NOT NULL,
  title TEXT NOT NULL,
  call_number TEXT DEFAULT '',
  damage_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'damaged', -- damaged | waiting_repair | in_repair | repaired | weeded
  repair_method TEXT DEFAULT '',
  repair_cost NUMERIC(10,2) NOT NULL DEFAULT 0,
  repaired_by TEXT DEFAULT '',
  reported_date DATE NOT NULL DEFAULT CURRENT_DATE,
  completed_date DATE,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lib_book_repair_book ON public.lib_book_repair_logs(book_id);

-- 2.2 ตารางงานออกแบบปกหนังสือและซ่อมแซมสื่อ (Canva)
CREATE TABLE IF NOT EXISTS public.lib_cover_design_projects (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  book_id TEXT,
  barcode TEXT,
  preset_size TEXT NOT NULL DEFAULT 'a5', -- a4 | a5 | pocket | square | spine
  width_mm NUMERIC(6,1) NOT NULL DEFAULT 148,
  height_mm NUMERIC(6,1) NOT NULL DEFAULT 210,
  canva_template_url TEXT DEFAULT '',
  canva_design_url TEXT DEFAULT '',
  preview_image_url TEXT,
  notes TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.3 ตารางรอบสำรวจและตรวจนับทรัพยากรประจำปี (Inventory / Stocktaking)
CREATE TABLE IF NOT EXISTS public.lib_stocktaking_sessions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  fiscal_year TEXT NOT NULL,
  scope_location TEXT NOT NULL DEFAULT 'ALL',
  status TEXT NOT NULL DEFAULT 'active', -- active | completed
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_by TEXT DEFAULT '',
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.lib_stocktaking_scans (
  id BIGSERIAL PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES public.lib_stocktaking_sessions(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL,
  barcode TEXT NOT NULL,
  title TEXT NOT NULL,
  call_number TEXT DEFAULT '',
  out_of_scope BOOLEAN NOT NULL DEFAULT FALSE,
  scanned_by TEXT DEFAULT '',
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, barcode)
);

-- 3. ตารางตั้งค่าป้ายหมวดหมู่และชั้นวาง (Shelf Guides)
CREATE TABLE IF NOT EXISTS public.lib_shelf_guides (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  title_th TEXT NOT NULL,
  title_en TEXT DEFAULT '',
  subtitle TEXT DEFAULT '',
  color1 TEXT NOT NULL DEFAULT '#1e3a8a',
  color2 TEXT,
  has_color2 BOOLEAN NOT NULL DEFAULT FALSE,
  icon_key TEXT NOT NULL DEFAULT 'book',
  symbol_text TEXT DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4.1 ตารางปฏิทินกิจกรรมส่งเสริมการอ่านและผู้เข้าร่วม
CREATE TABLE IF NOT EXISTS public.lib_reading_activities (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT DEFAULT 'ส่งเสริมการอ่าน',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  start_time TEXT DEFAULT '09:00',
  end_time TEXT DEFAULT '12:00',
  location TEXT DEFAULT 'ห้องสมุด',
  target_group TEXT DEFAULT 'นักเรียนทุกระดับชั้น',
  max_participants INTEGER NOT NULL DEFAULT 50,
  reward_points INTEGER NOT NULL DEFAULT 10,
  status TEXT NOT NULL DEFAULT 'open', -- planned | open | completed | cancelled
  description TEXT DEFAULT '',
  summary_outcome TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.lib_activity_participants (
  id TEXT PRIMARY KEY,
  activity_id TEXT NOT NULL REFERENCES public.lib_reading_activities(id) ON DELETE CASCADE,
  mbrid INTEGER,
  barcode TEXT NOT NULL,
  member_name TEXT NOT NULL,
  department TEXT DEFAULT '',
  attended BOOLEAN NOT NULL DEFAULT FALSE,
  points_awarded INTEGER NOT NULL DEFAULT 0,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lib_activity_part_act ON public.lib_activity_participants(activity_id);

-- 4.2 ตารางแต้มสะสมการอ่าน และรายการของรางวัล
CREATE TABLE IF NOT EXISTS public.lib_reading_points_ledger (
  id TEXT PRIMARY KEY,
  mbrid INTEGER,
  barcode TEXT NOT NULL,
  member_name TEXT NOT NULL,
  department TEXT DEFAULT '',
  points INTEGER NOT NULL, -- บวก = ได้แต้ม, ลบ = แลกของรางวัล
  source_type TEXT NOT NULL DEFAULT 'borrow', -- borrow | book_review | activity | bonus | redeem
  reason TEXT NOT NULL,
  term_label TEXT DEFAULT '',
  recorded_by TEXT DEFAULT '',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lib_points_barcode ON public.lib_reading_points_ledger(barcode);

CREATE TABLE IF NOT EXISTS public.lib_reading_rewards (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  points_cost INTEGER NOT NULL DEFAULT 10,
  stock INTEGER NOT NULL DEFAULT 0,
  category TEXT DEFAULT 'ของรางวัล',
  description TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4.3 ตารางประวัติการออกเกียรติบัตร
CREATE TABLE IF NOT EXISTS public.lib_certificate_logs (
  id TEXT PRIMARY KEY,
  batch_title TEXT NOT NULL,
  event_title TEXT NOT NULL,
  recipient_count INTEGER NOT NULL DEFAULT 1,
  issued_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5.1 ตารางจัดการแท็บเมนูบริการหน้าเว็บ OPAC (OPAC Content / CMS)
CREATE TABLE IF NOT EXISTS public.lib_opac_service_pages (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  title_th TEXT NOT NULL,
  title_en TEXT DEFAULT '',
  summary TEXT DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  icon_key TEXT NOT NULL DEFAULT 'file',
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 10,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5.2 ตารางจองใช้ห้องสมุดและคาบเรียน (Room & Class Booking)
CREATE TABLE IF NOT EXISTS public.lib_room_bookings (
  id TEXT PRIMARY KEY,
  room_name TEXT NOT NULL,
  booking_date DATE NOT NULL,
  period_label TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  requester_name TEXT NOT NULL,
  requester_role TEXT NOT NULL DEFAULT 'teacher',
  class_or_dept TEXT DEFAULT '',
  subject_or_purpose TEXT NOT NULL,
  attendee_count INTEGER NOT NULL DEFAULT 30,
  lock_whole_library BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'approved', -- approved | pending | cancelled
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lib_room_bookings_date ON public.lib_room_bookings(booking_date);

-- 5.3 ตารางทะเบียนเครื่องคอมพิวเตอร์ลูกข่ายห้องสมุด
CREATE TABLE IF NOT EXISTS public.lib_pc_stations (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  zone TEXT DEFAULT 'โซนคอมพิวเตอร์',
  status TEXT NOT NULL DEFAULT 'available', -- available | maintenance
  specs TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6.1 ตารางทะเบียนหนังสือรับ-ส่ง (สารบรรณห้องสมุด)
CREATE TABLE IF NOT EXISTS public.lib_official_documents (
  id TEXT PRIMARY KEY,
  direction TEXT NOT NULL DEFAULT 'incoming', -- incoming | outgoing
  reg_number TEXT NOT NULL,
  doc_number TEXT DEFAULT '',
  doc_date DATE NOT NULL DEFAULT CURRENT_DATE,
  registered_date DATE NOT NULL DEFAULT CURRENT_DATE,
  from_org TEXT DEFAULT '',
  to_org TEXT DEFAULT '',
  subject TEXT NOT NULL,
  action_taken TEXT DEFAULT '',
  urgency TEXT NOT NULL DEFAULT 'normal', -- normal | urgent | very_urgent
  status TEXT NOT NULL DEFAULT 'received', -- received | in_progress | completed | archived
  file_name TEXT,
  file_url TEXT,
  recorded_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lib_official_docs_dir ON public.lib_official_documents(direction, registered_date DESC);

-- 6.2 ตารางคลังแบบฟอร์มและเอกสารดาวน์โหลด
CREATE TABLE IF NOT EXISTS public.lib_form_templates (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'สารบรรณทั่วไป',
  description TEXT DEFAULT '',
  printable_body TEXT DEFAULT '',
  file_name TEXT,
  file_url TEXT,
  updated_by TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6.3 ตารางบัญชีคุมวัสดุสำนักงานและทะเบียนครุภัณฑ์ห้องสมุด
CREATE TABLE IF NOT EXISTS public.lib_office_supplies (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'ชิ้น',
  category TEXT DEFAULT 'วัสดุสำนักงาน',
  current_stock INTEGER NOT NULL DEFAULT 0,
  min_stock INTEGER NOT NULL DEFAULT 5,
  unit_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.lib_supply_transactions (
  id TEXT PRIMARY KEY,
  supply_id TEXT NOT NULL REFERENCES public.lib_office_supplies(id) ON DELETE CASCADE,
  supply_name TEXT NOT NULL,
  tx_type TEXT NOT NULL, -- in | out
  quantity INTEGER NOT NULL,
  unit TEXT NOT NULL DEFAULT 'ชิ้น',
  tx_date DATE NOT NULL DEFAULT CURRENT_DATE,
  person TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.lib_equipment_assets (
  id TEXT PRIMARY KEY,
  asset_code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category TEXT DEFAULT 'ครุภัณฑ์ห้องสมุด',
  brand_model TEXT DEFAULT '',
  acquired_date DATE,
  price NUMERIC(12,2) NOT NULL DEFAULT 0,
  location TEXT DEFAULT 'ห้องสมุด',
  condition TEXT NOT NULL DEFAULT 'good', -- good | needs_repair | broken | disposed
  custodian TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- เปิดใช้ RLS สำหรับตารางทั้งหมดด้านบน
DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'lib_book_suggestions',
    'lib_book_repair_logs',
    'lib_cover_design_projects',
    'lib_stocktaking_sessions',
    'lib_stocktaking_scans',
    'lib_shelf_guides',
    'lib_reading_activities',
    'lib_activity_participants',
    'lib_reading_points_ledger',
    'lib_reading_rewards',
    'lib_certificate_logs',
    'lib_opac_service_pages',
    'lib_room_bookings',
    'lib_pc_stations',
    'lib_official_documents',
    'lib_form_templates',
    'lib_office_supplies',
    'lib_supply_transactions',
    'lib_equipment_assets'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = 'allow_all_' || tbl
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL USING (TRUE) WITH CHECK (TRUE);',
        'allow_all_' || tbl, tbl
      );
    END IF;
  END LOOP;
END $$;`;

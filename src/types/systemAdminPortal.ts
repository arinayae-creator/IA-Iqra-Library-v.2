import { supabase } from '../../supabaseClient';

export type PortalArticleCategory =
  | 'ข่าวประชาสัมพันธ์'
  | 'บทความวิชาการ'
  | 'แนะนำหนังสือใหม่'
  | 'กิจกรรมห้องสมุด'
  | 'ประกาศสำคัญ'
  | string;

export interface LinkedBookRef {
  id: string;
  title: string;
  author?: string;
  accession_no?: string;
  call_number?: string;
  cover_image?: string;
}

export interface ArticleAttachment {
  id: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  dataUrl: string;
  uploadedAt: string;
}

export type ArticlePublishStatus = 'draft' | 'published' | 'scheduled' | 'archived';

export interface ArticleNewsItem {
  id: string;
  title: string;
  category: PortalArticleCategory;
  tags?: string[];
  summary: string;
  content: string;
  coverImageUrl: string;
  galleryImages?: string[];
  mediaUrl?: string;
  attachments?: ArticleAttachment[];
  linkedBooks?: LinkedBookRef[];
  author: string;
  publishedAt: string;
  publishStatus?: ArticlePublishStatus;
  scheduledAt?: string;
  expiresAt?: string;
  isPublished: boolean;
  isPinned: boolean;
  featuredOnOpac?: boolean;
  views: number;
  lastViewedAt?: string;
}

export interface ArticleTaxonomyConfig {
  categories: string[];
  tags: string[];
}

export interface OpacSettingsConfig {
  opacTitle: string;
  opacSubtitle: string;
  opacWelcomeBanner: string;
  opacUrl: string;
  homeSearchBannerBgUrl?: string;
  opacSearchBannerBgUrl?: string;
  catalogingSearchBannerBgUrl?: string;
  defaultSearchScope: 'all' | 'title' | 'author' | 'subject' | 'isbn' | 'call_number';
  resultsPerPage: number;
  showSearchBar: boolean;
  showRecommendedBooks: boolean;
  showNewArrivals: boolean;
  newArrivalsDays: number;
  showPopularBooks: boolean;
  showNewsSection: boolean;
  showBookCovers: boolean;
  showAvailabilityBadge: boolean;
  allowMemberLoginOnOpac: boolean;
  allowOnlineReservation: boolean;
  allowOnlineRenewal: boolean;
  maxReservationDays: number;
  opacFooterNote: string;
}

export type SystemLayoutTemplate =
  | 'classic_portal'
  | 'modern_card'
  | 'minimal_editorial'
  | 'academic_blue';

export type SystemLandingTabOption =
  | 'home'
  | 'catalog'
  | 'circulation'
  | 'members'
  | 'admin'
  | 'cover_scanner'
  | 'marc21'
  | 'acquisition'
  | 'system_admin'
  | 'articles_news'
  | 'opac_settings'
  | 'system_screen'
  | 'notifications'
  | 'procurement_settings'
  | 'reports';

export type SystemFontFamily =
  | 'Kanit'
  | 'Sarabun'
  | 'Prompt'
  | 'Noto Sans Thai'
  | 'IBM Plex Sans Thai';

export interface SystemScreenConfig {
  layoutTemplate: SystemLayoutTemplate;
  accentTheme: 'amber' | 'indigo' | 'emerald' | 'slate' | 'custom';
  customAccentColor: string;
  sidebarTheme: 'dark_navy' | 'slate_charcoal' | 'indigo_deep' | 'custom';
  sidebarBgColor: string;
  utilityBarBgColor: string;
  bannerOverlayColor: string;
  headerBgColor: string;
  pageBgColor: string;
  surfaceBgColor: string;
  textPrimaryColor: string;
  fontFamily: SystemFontFamily;
  baseFontSize: number;
  headingScale: 'compact' | 'normal' | 'large';
  bannerTitle: string;
  bannerSubtitle: string;
  bannerBadgeText: string;
  bannerImageUrl: string;
  bannerLogoUrl: string;
  bannerHeightMode: 'compact' | 'standard' | 'tall';
  displayDensity: 'comfortable' | 'compact';
  defaultLandingTab: SystemLandingTabOption;
  showHeaderLogo: boolean;
  showHeaderTitle: boolean;
  showMarc21PreviewBadge: boolean;
  showSupabaseSyncButton: boolean;
  showRoleSwitcher: boolean;
  enableAiCoverScanner: boolean;
  dateDisplayFormat: 'buddhist_th' | 'christian_en';
  showFooter: boolean;
  footerText: string;
}

export type NotificationChannelType = 'line' | 'email' | 'web_push' | 'chat';

export interface NotificationTemplate {
  id: string;
  eventKey:
    | 'return_reminder'
    | 'overdue_notice'
    | 'checkout_receipt'
    | 'return_confirmation'
    | 'reservation_ready'
    | 'membership_expiry'
    | 'fine_notice'
    | 'custom';
  title: string;
  description: string;
  enabled: boolean;
  channels: NotificationChannelType[];
  triggerTimingLabel: string;
  daysOffset: number; // negative = before due date, 0 = immediate, positive = after due date
  sendTime: string; // HH:mm
  lineMessage: string;
  emailSubject: string;
  emailBody: string;
}

export interface NotificationSettingsConfig {
  lineEnabled: boolean;
  lineProvider: 'messaging_api' | 'line_notify';
  lineChannelAccessToken: string;
  lineChannelSecret?: string;
  lineLiffId?: string;
  lineRichMenuId?: string;
  lineWelcomeTitle?: string;
  lineWelcomeSubtitle?: string;
  lineSenderName: string;
  lineTestRecipientId: string;
  emailEnabled: boolean;
  emailSenderName: string;
  emailSenderAddress: string;
  smtpHost: string;
  smtpPort: number;
  smtpUseTls: boolean;
  smtpUsername: string;
  autoSendDailyTime: string;
  chatEnabled?: boolean;
  chatWelcomeMessage?: string;
  chatAutoReplyEnabled?: boolean;
  chatAwayMessage?: string;
  chatNotifyAdminOnMessage?: boolean;
  chatNotifyMemberOnReply?: boolean;
  chatSoundEnabled?: boolean;
  defaultDisplayDurationDays?: number;
  displayDurationDaysByType?: Record<string, number>;
  databaseRetentionDays?: number;
  templates: NotificationTemplate[];
}

export interface NotificationDisplayDurationMeta {
  typeKey: string;
  group: 'member' | 'admin';
  label: string;
  description: string;
  defaultDays: number;
}

export const NOTIFICATION_DISPLAY_DURATION_ITEMS: NotificationDisplayDurationMeta[] = [
  {
    typeKey: 'due_soon',
    group: 'member',
    label: 'แจ้งเตือนหนังสือใกล้ครบกำหนดส่ง',
    description: 'แจ้งเตือนสมาชิกก่อนถึงวันกำหนดคืนหนังสือบนกระดิ่ง OPAC',
    defaultDays: 14,
  },
  {
    typeKey: 'overdue',
    group: 'member',
    label: 'แจ้งเตือนหนังสือเกินกำหนดส่ง',
    description: 'แจ้งเตือนสมาชิกเมื่อยืมหนังสือเกินกำหนดส่งคืน (1–14 วัน)',
    defaultDays: 14,
  },
  {
    typeKey: 'overdue_14',
    group: 'member',
    label: 'แจ้งเตือนหนังสือเกินกำหนดส่ง เกิน 14 วัน',
    description: 'แจ้งเตือนเร่งด่วนสำหรับหนังสือค้างส่งเกิน 14 วัน',
    defaultDays: 14,
  },
  {
    typeKey: 'checkout',
    group: 'member',
    label: 'แจ้งเตือนการยืมหนังสือออก',
    description: 'ประวัติข้อความยืนยันการยืมหนังสือสำเร็จ',
    defaultDays: 14,
  },
  {
    typeKey: 'renewed',
    group: 'member',
    label: 'แจ้งเตือนการต่ออายุหนังสือ',
    description: 'ข้อความยืนยันเมื่อสมาชิกยืมต่อหนังสือสำเร็จ',
    defaultDays: 14,
  },
  {
    typeKey: 'renewal_limit_3',
    group: 'member',
    label: 'แจ้งเตือนการต่ออายุครบ 3 ครั้ง',
    description: 'แจ้งเตือนเมื่อหนังสือต่ออายุครบสิทธิ์สูงสุดแล้ว',
    defaultDays: 14,
  },
  {
    typeKey: 'return',
    group: 'member',
    label: 'แจ้งเตือนการคืนหนังสือเรียบร้อย',
    description: 'ข้อความยืนยันเมื่อห้องสมุดรับคืนหนังสือแล้ว',
    defaultDays: 14,
  },
  {
    typeKey: 'reserve',
    group: 'member',
    label: 'แจ้งเตือนการจองหนังสือ',
    description: 'ข้อความยืนยันการทำรายการจองหนังสือของสมาชิก',
    defaultDays: 14,
  },
  {
    typeKey: 'cancel_reserve',
    group: 'member',
    label: 'แจ้งเตือนยกเลิกการจองหนังสือ',
    description: 'ข้อความแจ้งเมื่อมีการยกเลิกรายการจองหนังสือ',
    defaultDays: 14,
  },
  {
    typeKey: 'pickup_ready',
    group: 'member',
    label: 'แจ้งเตือนมารับหนังสือจอง',
    description: 'แจ้งเตือนเมื่อหนังสือที่จองไว้พร้อมให้มารับที่เคาน์เตอร์',
    defaultDays: 14,
  },
  {
    typeKey: 'membership_expiry',
    group: 'member',
    label: 'แจ้งเตือนบัตรสมาชิกใกล้หมดอายุ',
    description: 'แจ้งเตือนล่วงหน้าก่อนวันหมดอายุบัตรสมาชิก',
    defaultDays: 14,
  },
  {
    typeKey: 'fine_notice',
    group: 'member',
    label: 'แจ้งเตือนยอดค้างชำระค่าปรับ',
    description: 'แจ้งเตือนเมื่อสมาชิกมียอดค่าปรับหรือค่าชดใช้ค้างชำระ',
    defaultDays: 14,
  },
  {
    typeKey: 'admin_broadcast',
    group: 'member',
    label: 'ประกาศแจ้งเตือนจากห้องสมุด',
    description: 'ประกาศข่าวสารหรือข้อความที่เจ้าหน้าที่ส่งไปยังกระดิ่ง OPAC',
    defaultDays: 14,
  },
  {
    typeKey: 'admin_self_reserve',
    group: 'admin',
    label: 'สมาชิกจองหนังสือด้วยตนเอง (หลังบ้าน)',
    description: 'แจ้งเตือนเจ้าหน้าที่เมื่อสมาชิกทำรายการจองผ่านหน้า OPAC',
    defaultDays: 14,
  },
  {
    typeKey: 'admin_overdue_14plus',
    group: 'admin',
    label: 'สมาชิกยืมเกินกำหนด 14 วัน (หลังบ้าน)',
    description: 'แจ้งเตือนเจ้าหน้าที่ติดตามหนังสือค้างส่งเกิน 14 วัน',
    defaultDays: 14,
  },
];

export const DEFAULT_NOTIFICATION_DISPLAY_DURATIONS: Record<string, number> = Object.fromEntries(
  NOTIFICATION_DISPLAY_DURATION_ITEMS.map((item) => [item.typeKey, item.defaultDays])
);

export const DEFAULT_ARTICLE_TAXONOMY: ArticleTaxonomyConfig = {
  categories: [
    'ข่าวประชาสัมพันธ์',
    'บทความวิชาการ',
    'แนะนำหนังสือใหม่',
    'กิจกรรมห้องสมุด',
    'ประกาศสำคัญ'
  ],
  tags: ['OPAC', 'หนังสือใหม่', 'ภาคเรียนที่ 1/2569', 'ความรู้ทั่วไป', 'บริการยืม-คืน', 'อิสลามศึกษา', 'วิทยาศาสตร์']
};

export const DEFAULT_ARTICLES_NEWS: ArticleNewsItem[] = [];

const LEGACY_SAMPLE_ARTICLE_SIGNATURES = new Map<string, string>([
  ['art_1', 'ประกาศเปิดให้บริการห้องสมุดอัจฉริยะ ภาคเรียนที่ 1/2569'],
  ['art_2', 'แนะนำหนังสือใหม่ประจำเดือน: หมวดวิทยาศาสตร์และเทคโนโลยีสารสนเทศ'],
  ['art_3', 'แนวทางการสืบค้นข้อมูลบรรณานุกรมด้วยเลขหมู่ระบบทศนิยมดิวอี้ (DDC)']
]);

export function filterLegacySampleArticles(list: ArticleNewsItem[]): ArticleNewsItem[] {
  if (!Array.isArray(list)) return [];
  return list.filter(item => {
    if (!item) return false;
    const legacyTitle = LEGACY_SAMPLE_ARTICLE_SIGNATURES.get(item.id);
    return !(legacyTitle && item.title === legacyTitle);
  });
}

export const DEFAULT_OPAC_SETTINGS: OpacSettingsConfig = {
  opacTitle: 'ระบบสืบค้นทรัพยากรสารสนเทศออนไลน์ (OPAC)',
  opacSubtitle: 'สถาบันการศึกษาอิบนุอับบาส · ค้นหาหนังสือ บทความ และตรวจสอบสถานะบนชั้นแบบเรียลไทม์',
  opacWelcomeBanner: 'ยินดีต้อนรับสู่ห้องสมุดอัจฉริยะ สืบค้นหนังสือ จองล่วงหน้า และตรวจประวัติการยืมได้ทันที',
  opacUrl: 'http://192.168.2.19/mylib/opac/index.php',
  homeSearchBannerBgUrl: '',
  opacSearchBannerBgUrl: '',
  catalogingSearchBannerBgUrl: '',
  defaultSearchScope: 'all',
  resultsPerPage: 20,
  showSearchBar: true,
  showRecommendedBooks: true,
  showNewArrivals: true,
  newArrivalsDays: 30,
  showPopularBooks: true,
  showNewsSection: true,
  showBookCovers: true,
  showAvailabilityBadge: true,
  allowMemberLoginOnOpac: true,
  allowOnlineReservation: true,
  allowOnlineRenewal: true,
  maxReservationDays: 7,
  opacFooterNote: 'ติดต่อสอบถามงานบริการยืม-คืน โทร. 02-529-1919 หรือ library@iabs.ac.th'
};

export const DEFAULT_SYSTEM_SCREEN_CONFIG: SystemScreenConfig = {
  layoutTemplate: 'classic_portal',
  accentTheme: 'amber',
  customAccentColor: '#d97706',
  sidebarTheme: 'dark_navy',
  sidebarBgColor: '#161a2d',
  utilityBarBgColor: '#2b52a7',
  bannerOverlayColor: '#121629',
  headerBgColor: '#ffffff',
  pageBgColor: '#f8fafc',
  surfaceBgColor: '#ffffff',
  textPrimaryColor: '#1e293b',
  fontFamily: 'Prompt',
  baseFontSize: 14,
  headingScale: 'normal',
  bannerTitle: 'IAB IQRA LIBRARY',
  bannerSubtitle: 'ระบบสืบค้นหนังสืออัจฉริยะจากหน้าปก · สถาบันการศึกษาอิบนุอับบาส',
  bannerBadgeText: 'MARC 21 · OPAC · AI Cataloging',
  bannerImageUrl: '',
  bannerLogoUrl: '',
  bannerHeightMode: 'standard',
  displayDensity: 'comfortable',
  defaultLandingTab: 'home',
  showHeaderLogo: true,
  showHeaderTitle: true,
  showMarc21PreviewBadge: true,
  showSupabaseSyncButton: true,
  showRoleSwitcher: true,
  enableAiCoverScanner: true,
  dateDisplayFormat: 'buddhist_th',
  showFooter: true,
  footerText: '© 2569 ห้องสมุดสถาบันการศึกษาอิบนุอับบาส · ระบบบริหารจัดการห้องสมุดอัตโนมัติ'
};

export const DEFAULT_NOTIFICATION_TEMPLATES: NotificationTemplate[] = [
  {
    id: 'tpl_return_reminder',
    eventKey: 'return_reminder',
    title: 'แจ้งเตือนก่อนครบกำหนดคืนหนังสือ',
    description: 'ส่งข้อความแจ้งเตือนสมาชิกล่วงหน้าก่อนถึงวันกำหนดคืนหนังสือ เพื่อป้องกันการค้างส่งและค่าปรับ',
    enabled: true,
    channels: ['line', 'email', 'web_push'],
    triggerTimingLabel: 'ก่อนถึงกำหนดคืน 1 วัน',
    daysOffset: -1,
    sendTime: '08:30',
    lineMessage:
      'แจ้งเตือนกำหนดคืนหนังสือห้องสมุด\nเรียนคุณ {member_name} (รหัส {member_barcode})\nหนังสือ "{book_title}" (บาร์โค้ด {book_barcode})\nจะครบกำหนดส่งคืนในวันที่ {due_date}\nกรุณานำส่งคืนที่ {library_name} เพื่อหลีกเลี่ยงค่าปรับครับ/ค่ะ',
    emailSubject: '[แจ้งเตือน] หนังสือ "{book_title}" ใกล้ครบกำหนดส่งคืน ({due_date})',
    emailBody:
      'เรียนคุณ {member_name} (รหัสสมาชิก {member_barcode})\n\nระบบห้องสมุดขอแจ้งเตือนว่าทรัพยากรสารสนเทศที่ท่านยืมไปใกล้ครบกำหนดส่งคืน โดยมีรายละเอียดดังนี้:\n- ชื่อเรื่อง: {book_title}\n- รหัสบาร์โค้ด: {book_barcode}\n- วันที่ยืม: {checkout_date}\n- วันครบกำหนดส่งคืน: {due_date}\n\nกรุณานำหนังสือมาส่งคืนหรือดำเนินการยืมต่อก่อนวันครบกำหนดที่ {library_name}\nตรวจสอบรายการยืมออนไลน์: {opac_url}\n\nขอแสดงความนับถือ\n{library_name}'
  },
  {
    id: 'tpl_overdue_notice',
    eventKey: 'overdue_notice',
    title: 'แจ้งเตือนหนังสือเกินกำหนดคืน (Overdue)',
    description: 'แจ้งเตือนสมาชิกเมื่อเลยกำหนดส่งคืนหนังสือ พร้อมแจ้งจำนวนวันเกินกำหนดและยอดค่าปรับสะสม',
    enabled: true,
    channels: ['line', 'email', 'web_push'],
    triggerTimingLabel: 'หลังเลยกำหนดคืน 1 วัน',
    daysOffset: 1,
    sendTime: '09:00',
    lineMessage:
      'แจ้งเตือนหนังสือเกินกำหนดคืน\nเรียนคุณ {member_name} ({member_barcode})\nหนังสือ "{book_title}" (บาร์โค้ด {book_barcode})\nเลยกำหนดคืนแล้ว {overdue_days} วัน (กำหนดเดิม {due_date})\nค่าปรับสะสมปัจจุบัน: {fine_amount} บาท\nกรุณารีบนำส่งคืนที่ {library_name}',
    emailSubject: '[เกินกำหนดคืน] กรุณานำส่งคืนหนังสือ "{book_title}" (เกินกำหนด {overdue_days} วัน)',
    emailBody:
      'เรียนคุณ {member_name} (รหัสสมาชิก {member_barcode})\n\nหนังสือ "{book_title}" (รหัสบาร์โค้ด {book_barcode}) ที่กำหนดส่งคืนวันที่ {due_date} ได้เกินกำหนดส่งคืนแล้วจำนวน {overdue_days} วัน\nยอดค่าปรับสะสมณ ปัจจุบัน: {fine_amount} บาท\n\nกรุณานำทรัพยากรมาส่งคืนและติดต่อชำระค่าปรับได้ที่เคาน์เตอร์บริการ {library_name}\n\nขอแสดงความนับถือ\n{library_name}'
  },
  {
    id: 'tpl_checkout_receipt',
    eventKey: 'checkout_receipt',
    title: 'ยืนยันการยืมทรัพยากรสารสนเทศสำเร็จ',
    description: 'ส่งใบสรุปรายการยืมและวันกำหนดส่งคืนทันทีเมื่อทำรายการยืมเสร็จสิ้น',
    enabled: true,
    channels: ['line', 'web_push'],
    triggerTimingLabel: 'ทันทีหลังทำรายการยืม',
    daysOffset: 0,
    sendTime: '08:00',
    lineMessage:
      'ยืนยันการยืมหนังสือสำเร็จ\nคุณ {member_name} ({member_barcode})\nยืมเรื่อง: "{book_title}" ({book_barcode})\nวันที่ยืม: {checkout_date}\nกำหนดส่งคืน: {due_date}\nขอบคุณที่ใช้บริการ {library_name}',
    emailSubject: 'ยืนยันการยืมหนังสือ: {book_title} (กำหนดคืน {due_date})',
    emailBody:
      'เรียนคุณ {member_name}\n\nท่านได้ทำรายการยืมหนังสือ "{book_title}" (บาร์โค้ด {book_barcode}) เรียบร้อยแล้วเมื่อวันที่ {checkout_date}\nวันครบกำหนดส่งคืน: {due_date}\n\nขอบคุณที่ใช้บริการ {library_name}'
  },
  {
    id: 'tpl_return_confirmation',
    eventKey: 'return_confirmation',
    title: 'ยืนยันการรับคืนหนังสือเรียบร้อย',
    description: 'ส่งข้อความยืนยันเมื่อบรรณารักษ์สแกนรับคืนทรัพยากรเข้าสู่ระบบ',
    enabled: true,
    channels: ['line', 'web_push'],
    triggerTimingLabel: 'ทันทีหลังสแกนรับคืน',
    daysOffset: 0,
    sendTime: '08:00',
    lineMessage:
      'รับคืนหนังสือเรียบร้อยแล้ว\nคุณ {member_name} ({member_barcode})\nเรื่อง: "{book_title}" ({book_barcode})\nวันที่คืน: {return_date}\nค่าปรับรายการนี้: {fine_amount} บาท\nขอบคุณที่ใช้บริการ {library_name}',
    emailSubject: 'ยืนยันการรับคืนหนังสือ: {book_title}',
    emailBody:
      'เรียนคุณ {member_name}\n\nห้องสมุดได้รับคืนหนังสือ "{book_title}" (บาร์โค้ด {book_barcode}) เรียบร้อยแล้วเมื่อวันที่ {return_date}\nยอดค่าปรับ: {fine_amount} บาท\n\nขอแสดงความนับถือ\n{library_name}'
  },
  {
    id: 'tpl_reservation_ready',
    eventKey: 'reservation_ready',
    title: 'แจ้งหนังสือที่จองพร้อมให้บริการแล้ว',
    description: 'แจ้งเตือนสมาชิกที่จองหนังสือไว้ให้มารับทรัพยากรภายในจำนวนวันที่กำหนด',
    enabled: true,
    channels: ['line', 'email', 'web_push'],
    triggerTimingLabel: 'ทันทีเมื่อหนังสือจองถูกนำคืน',
    daysOffset: 0,
    sendTime: '08:30',
    lineMessage:
      'หนังสือที่คุณจองพร้อมให้บริการแล้ว\nเรียนคุณ {member_name} ({member_barcode})\nเรื่อง: "{book_title}"\nกรุณามารับหนังสือที่เคาน์เตอร์ยืม-คืน {library_name} ภายในวันที่ {due_date}',
    emailSubject: '[พร้อมรับบริการ] หนังสือที่ท่านจอง "{book_title}" พร้อมให้บริการแล้ว',
    emailBody:
      'เรียนคุณ {member_name}\n\nหนังสือ "{book_title}" ที่ท่านได้ทำรายการจองไว้พร้อมให้บริการแล้ว กรุณาติดต่อรับหนังสือภายในวันที่ {due_date} ที่ {library_name}\n\nขอแสดงความนับถือ\n{library_name}'
  },
  {
    id: 'tpl_membership_expiry',
    eventKey: 'membership_expiry',
    title: 'แจ้งเตือนบัตรสมาชิกใกล้หมดอายุ',
    description: 'แจ้งเตือนสมาชิกล่วงหน้าก่อนวันหมดอายุบัตรเพื่อติดต่อต่ออายุสมาชิก',
    enabled: false,
    channels: ['email', 'web_push'],
    triggerTimingLabel: 'ก่อนบัตรหมดอายุ 7 วัน',
    daysOffset: -7,
    sendTime: '09:00',
    lineMessage:
      'แจ้งเตือนต่ออายุบัตรสมาชิก\nเรียนคุณ {member_name} ({member_barcode})\nบัตรสมาชิกของท่านจะหมดอายุในวันที่ {due_date}\nกรุณาติดต่อต่ออายุบัตรที่งานทะเบียนสมาชิก {library_name}',
    emailSubject: 'แจ้งเตือนการต่ออายุบัตรสมาชิกห้องสมุด (หมดอายุ {due_date})',
    emailBody:
      'เรียนคุณ {member_name} (รหัสสมาชิก {member_barcode})\n\nบัตรสมาชิกห้องสมุดของท่านกำลังจะหมดอายุในวันที่ {due_date} กรุณาติดต่อต่ออายุบัตรสมาชิกเพื่อให้สามารถยืม-คืนและใช้งาน OPAC ได้อย่างต่อเนื่อง\n\nขอแสดงความนับถือ\n{library_name}'
  },
  {
    id: 'tpl_fine_notice',
    eventKey: 'fine_notice',
    title: 'แจ้งเตือนยอดค้างชำระค่าปรับ / ชดใช้หนังสือชำรุด-สูญหาย',
    description: 'แจ้งสรุปยอดค่าปรับค้างชำระหรือค่าชดใช้หนังสือชำรุด/สูญหายให้สมาชิกทราบ',
    enabled: true,
    channels: ['line', 'email', 'web_push'],
    triggerTimingLabel: 'ส่งตามรอบหรือเมื่อมีการแจ้งชำรุด/หาย',
    daysOffset: 0,
    sendTime: '10:00',
    lineMessage:
      'แจ้งยอดค้างชำระค่าบริการห้องสมุด\nเรียนคุณ {member_name} ({member_barcode})\nรายการ: "{book_title}" ({book_barcode})\nยอดค้างชำระสุทธิ: {fine_amount} บาท\nกรุณาติดต่อชำระได้ที่เคาน์เตอร์ {library_name}',
    emailSubject: '[แจ้งยอดค้างชำระ] รายการค่าปรับ/ชดใช้ทรัพยากรห้องสมุด ({fine_amount} บาท)',
    emailBody:
      'เรียนคุณ {member_name} (รหัสสมาชิก {member_barcode})\n\nห้องสมุดขอแจ้งรายการค้างชำระค่าปรับ / ค่าชดใช้ทรัพยากรสำหรับรายการ "{book_title}" (บาร์โค้ด {book_barcode}) เป็นจำนวนเงิน {fine_amount} บาท\nกรุณาติดต่อชำระได้ที่เคาน์เตอร์บริการ {library_name}\n\nขอแสดงความนับถือ\n{library_name}'
  }
];

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettingsConfig = {
  lineEnabled: true,
  lineProvider: 'messaging_api',
  lineChannelAccessToken: '',
  lineChannelSecret: '',
  lineLiffId: '',
  lineRichMenuId: '',
  lineWelcomeTitle: 'ยินดีต้อนรับสู่ห้องสมุด',
  lineWelcomeSubtitle:
    'ผูกบัญชีสมาชิกด้วยรหัสสมาชิก เพื่อรับแจ้งเตือนกำหนดคืนหนังสือ ค่าปรับ และสถานะการจองได้ทันทีผ่าน LINE',
  lineSenderName: 'IAB Library Bot',
  lineTestRecipientId: '',
  emailEnabled: true,
  emailSenderName: 'ห้องสมุดสถาบันการศึกษาอิบนุอับบาส',
  emailSenderAddress: 'library@iabs.ac.th',
  smtpHost: 'smtp.gmail.com',
  smtpPort: 587,
  smtpUseTls: true,
  smtpUsername: 'library@iabs.ac.th',
  autoSendDailyTime: '08:30',
  chatEnabled: true,
  chatWelcomeMessage: 'สวัสดีครับ/ค่ะ ยินดีต้อนรับสู่บริการแชตสอบถามบรรณารักษ์ ห้องสมุดสถาบันการศึกษาอิบนุอับบาส พิมพ์คำถามไว้ได้เลยครับ/ค่ะ',
  chatAutoReplyEnabled: false,
  chatAwayMessage: 'ขณะนี้เจ้าหน้าที่ห้องสมุดได้รับข้อความของท่านแล้ว จะรีบติดต่อกลับในเวลาทำการ (จันทร์-ศุกร์ 08:00 - 17:00 น.) ครับ/ค่ะ',
  chatNotifyAdminOnMessage: true,
  chatNotifyMemberOnReply: true,
  chatSoundEnabled: true,
  defaultDisplayDurationDays: 14,
  displayDurationDaysByType: { ...DEFAULT_NOTIFICATION_DISPLAY_DURATIONS },
  databaseRetentionDays: 90,
  templates: DEFAULT_NOTIFICATION_TEMPLATES
};

export const NOTIFICATION_VARIABLES = [
  { token: '{member_name}', label: 'ชื่อ-สกุลสมาชิก', sample: 'เด็กหญิง ซุลฮา ยูโซะ' },
  { token: '{member_barcode}', label: 'รหัสสมาชิก', sample: '691377' },
  { token: '{book_title}', label: 'ชื่อเรื่องหนังสือ', sample: 'ประวัติศาสตร์อิสลามร่วมสมัย' },
  { token: '{book_barcode}', label: 'บาร์โค้ดหนังสือ', sample: '00001425' },
  { token: '{checkout_date}', label: 'วันที่ยืม', sample: '14 พ.ย. 2569' },
  { token: '{due_date}', label: 'วันกำหนดคืน', sample: '21 พ.ย. 2569' },
  { token: '{return_date}', label: 'วันที่คืนจริง', sample: '21 พ.ย. 2569' },
  { token: '{overdue_days}', label: 'วันเกินกำหนด', sample: '2' },
  { token: '{fine_amount}', label: 'ยอดค่าปรับ (บาท)', sample: '10.00' },
  { token: '{library_name}', label: 'ชื่อห้องสมุด', sample: 'IAB IQRA LIBRARY' },
  { token: '{opac_url}', label: 'ลิงก์หน้า OPAC', sample: 'https://library.iabs.ac.th/opac' }
] as const;

export function interpolateNotificationTemplate(templateText: string, libraryName?: string, opacUrl?: string): string {
  let result = String(templateText || '');
  for (const v of NOTIFICATION_VARIABLES) {
    let val: string = v.sample;
    if (v.token === '{library_name}' && libraryName) val = libraryName;
    if (v.token === '{opac_url}' && opacUrl) val = opacUrl;
    result = result.split(v.token).join(val);
  }
  return result;
}

const PORTAL_CONFIG_CACHE_TTL_MS = 300_000;
const portalConfigCache = new Map<string, { ts: number; value: any }>();
const portalConfigInFlight = new Map<string, Promise<any>>();

// In-memory admin Bearer token (never persisted to localStorage)
let portalAdminAuthToken: string | null = null;

export function setPortalAdminAuthToken(token: string | null | undefined): void {
  portalAdminAuthToken = token && token.trim() ? token.trim() : null;
}

export function getPortalAdminAuthToken(): string | null {
  return portalAdminAuthToken;
}

export function invalidatePortalConfigCache(configKey?: string): void {
  if (configKey) {
    portalConfigCache.delete(configKey);
    portalConfigInFlight.delete(configKey);
  } else {
    portalConfigCache.clear();
    portalConfigInFlight.clear();
  }
}

const lastPortalConfigSaveErrors = new Map<string, string>();

export function getLastPortalConfigSaveError(configKey: string): string | null {
  return lastPortalConfigSaveErrors.get(configKey) || null;
}

export async function loadPortalConfigFromDb<T>(
  configKey: string,
  localKey: string,
  fallback: T,
  options?: { forceRefresh?: boolean }
): Promise<T> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const now = Date.now();
  const cached = portalConfigCache.get(configKey);
  if (!forceRefresh && cached && now - cached.ts < PORTAL_CONFIG_CACHE_TTL_MS) {
    return cached.value as T;
  }
  const existingTask = !forceRefresh ? portalConfigInFlight.get(configKey) : undefined;
  if (existingTask) {
    return existingTask as Promise<T>;
  }

  let localVal: T | null = null;
  try {
    const raw = localStorage.getItem(localKey);
    if (raw) localVal = JSON.parse(raw) as T;
  } catch {}

  const task = (async (): Promise<T> => {
    let dbLoadFailed = false;
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 4500) : null;
      try {
        const headers: Record<string, string> = {};
        if (portalAdminAuthToken) {
          headers.Authorization = `Bearer ${portalAdminAuthToken}`;
        }
        const dbRes = await fetch(`/api/db/config/${encodeURIComponent(configKey)}`, {
          headers,
          cache: 'no-store',
          ...(controller ? { signal: controller.signal } : {})
        });
        if (dbRes.ok) {
          const dbJson = await dbRes.json();
          if (dbJson?.success) {
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('iab-portal-config-db-online', { detail: { configKey } }));
            }
            if (dbJson?.value !== null && dbJson?.value !== undefined) {
              const val = dbJson.value as T;
              try {
                localStorage.setItem(localKey, JSON.stringify(val));
              } catch {}
              portalConfigCache.set(configKey, { ts: Date.now(), value: val });
              return val;
            }
          }
        } else {
          dbLoadFailed = true;
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      dbLoadFailed = true;
    }

    try {
      if (supabase) {
        const { data, error } = await supabase
          .from('system_admin_configs')
          .select('config_value')
          .eq('config_key', configKey)
          .maybeSingle();
        if (!error) {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('iab-portal-config-db-online', { detail: { configKey } }));
          }
          if (data?.config_value !== undefined && data?.config_value !== null) {
            const val = data.config_value as T;
            try {
              localStorage.setItem(localKey, JSON.stringify(val));
            } catch {}
            portalConfigCache.set(configKey, { ts: Date.now(), value: val });
            return val;
          }
          // Row genuinely does not exist in DB yet -> use fallback cleanly without warning
          portalConfigCache.set(configKey, { ts: Date.now(), value: fallback });
          return fallback;
        }
        dbLoadFailed = true;
      }
    } catch {
      dbLoadFailed = true;
    }

    if (dbLoadFailed && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('iab-portal-config-cache-fallback', {
          detail: { configKey, localKey, hasLocalCache: localVal !== null }
        })
      );
    }

    const resolved = localVal !== null ? localVal : fallback;
    portalConfigCache.set(configKey, { ts: Date.now(), value: resolved });
    return resolved;
  })().finally(() => {
    portalConfigInFlight.delete(configKey);
  });

  portalConfigInFlight.set(configKey, task);
  return task;
}

export async function savePortalConfigToDb<T>(configKey: string, localKey: string, value: T, eventName?: string): Promise<boolean> {
  portalConfigCache.set(configKey, { ts: Date.now(), value });
  try {
    localStorage.setItem(localKey, JSON.stringify(value));
    if (eventName) {
      window.dispatchEvent(new CustomEvent(eventName, { detail: value }));
    }
  } catch {}

  let mysqlOk = false;
  let supabaseOk = false;
  let apiErrorReason = '';
  let supaErrorReason = '';

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (portalAdminAuthToken) {
    headers.Authorization = `Bearer ${portalAdminAuthToken}`;
  }

  const [mysqlResult, supaResult] = await Promise.allSettled([
    fetch(`/api/mysql/config/${encodeURIComponent(configKey)}`, {
      method: 'PUT',
      headers,
      credentials: 'include',
      body: JSON.stringify({ value })
    }).then(async (res) => {
      if (!res.ok) {
        if (res.status === 413) {
          apiErrorReason = 'ขนาดข้อมูลเกินขีดจำกัดของเซิร์ฟเวอร์ (4.5 MB) กรุณาลดขนาดไฟล์แนบ/รูปภาพ';
        } else if (res.status === 401 || res.status === 403) {
          apiErrorReason = 'เซสชันผู้ดูแลระบบหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง';
        } else {
          const errJson = await res.json().catch(() => null);
          apiErrorReason = errJson?.error || `เซิร์ฟเวอร์ตอบกลับสถานะ ${res.status}`;
        }
        return false;
      }
      const json = await res.json();
      const ok = Boolean(json?.synced || json?.supabaseSynced || json?.success);
      if (!ok) {
        apiErrorReason = json?.error || 'เซิร์ฟเวอร์ไม่สามารถยืนยันการบันทึกข้อมูลได้';
      }
      return ok;
    }),
    (async () => {
      if (!supabase) return false;
      const { error } = await supabase.from('system_admin_configs').upsert(
        [{ config_key: configKey, config_value: value, updated_at: new Date().toISOString() }],
        { onConflict: 'config_key' }
      );
      if (error) {
        supaErrorReason = error.message || 'ไม่สามารถบันทึกลง Supabase ได้';
        return false;
      }
      return true;
    })()
  ]);

  if (mysqlResult.status === 'fulfilled') {
    mysqlOk = mysqlResult.value;
  } else {
    apiErrorReason = apiErrorReason || (mysqlResult.reason?.message || 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
  }

  if (supaResult.status === 'fulfilled') {
    supabaseOk = supaResult.value;
  } else {
    supaErrorReason = supaErrorReason || (supaResult.reason?.message || 'ไม่สามารถเชื่อมต่อ Supabase ได้');
  }

  const savedOk = mysqlOk || supabaseOk;
  if (savedOk) {
    lastPortalConfigSaveErrors.delete(configKey);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('iab-portal-config-db-online', { detail: { configKey } }));
    }
  } else {
    const finalReason = apiErrorReason || supaErrorReason || 'ไม่สามารถบันทึกข้อมูลลงฐานข้อมูลได้';
    lastPortalConfigSaveErrors.set(configKey, finalReason);
    console.error(`[savePortalConfigToDb:${configKey}] Failed to persist to database:`, finalReason);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('iab-portal-config-save-error', {
          detail: { configKey, message: finalReason }
        })
      );
    }
  }

  return savedOk;
}

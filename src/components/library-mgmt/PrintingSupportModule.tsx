import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarcodeFormat, EncodeHintType, QRCodeWriter } from '@zxing/library';
import {
  BookOpen,
  Brain,
  Check,
  CheckSquare,
  Cpu,
  CreditCard,
  Feather,
  FlaskConical,
  Globe,
  Languages,
  Layers,
  Loader2,
  Moon,
  Palette,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Star,
  Tag,
  Trash2,
  Users,
  Wrench,
} from 'lucide-react';
import { BarcodePrintStudio, BarcodeReportType } from '../BarcodePrintStudio';
import {
  DEFAULT_MEMBER_CARD_SETTINGS,
  DEFAULT_SHELF_GUIDES,
  LM_CONFIG_KEYS,
  MemberCardPrintSettings,
  MemberCardThemeId,
  ShelfGuideIconKey,
  ShelfGuideItem,
  ShelfGuideStyle,
  loadLmData,
  saveLmData,
} from '../../types/libraryManagement';
import { getPortalAdminAuthToken } from '../../types/systemAdminPortal';

interface PrintingSupportModuleProps {
  activeSubItemId: string;
  books: any[];
  storageLocations?: any[];
  librarySettings?: {
    libraryNameTh?: string;
    libraryNameEn?: string;
    institutionName?: string;
    phone?: string;
    logoUrl?: string;
    memberCardBackText?: string;
  };
  resolvedAccent?: string;
  onNotify?: (msg: string, variant?: 'success' | 'warning' | 'error') => void;
}

interface MemberRecord {
  mbrid: number;
  barcode_nmbr: string;
  first_name?: string;
  last_name?: string;
  full_name?: string;
  department?: string;
  grade?: string;
  classification?: string;
  classification_name?: string;
  photo_url?: string;
  expire_dt?: string;
  status?: string;
}

const DEFAULT_SYSTEM_BACK_TEXT =
  '1. แสดงบัตรทุกครั้งเมื่อยืม/คืนทรัพยากรห้องสมุด\n2. กรณีบัตรสูญหายต้องเสียค่าธรรมเนียมทำบัตรใหม่\n3. บัตรนี้ใช้ได้เฉพาะเจ้าของบัตรเท่านั้น';

// ============================================================================
// Pure SVG Code 128B & QR Code Builders (for React preview + HTML iframe print)
// ============================================================================
const CODE128B_PATTERNS = [
  '11011001100','11001101100','11001100110','10010011000','10010001100','10001001100','10011001000','10011000100',
  '10001100100','11001001000','11001000100','11000100100','10110011100','10011011100','10011001110','10111001100',
  '10011101100','10011100110','11001110010','11001011100','11001001110','11011100100','11001110100','11101101110',
  '11101001100','11100101100','11100100110','11101100100','11100110100','11100110010','11011011000','11011000110',
  '11000110110','10100011000','10001011000','10001000110','10110001000','10001101000','10001100010','11010001000',
  '11000101000','11000100010','10110111000','10110001110','10001101110','10111011000','10111000110','10001110110',
  '11101110110','11010001110','11000101110','11011101000','11011100010','11011101110','11101011000','11101000110',
  '11100010110','11101101000','11101100010','11100011010','11101111010','11001000010','11110001010','10100110000',
  '10100001100','10010110000','10010000110','10000101100','10000100110','10110010000','10110000100','10011010000',
  '10011000010','10000110100','10000110010','11000010010','11001010000','11110111010','11000010100','10001111010',
  '10100111100','10010111100','10010011110','10111100100','10011110100','10011110010','11110100100','11110010100',
  '11110010010','11011011110','11011110110','11110110110','10101111000','10100011110','10001011110','10111101000',
  '10111100010','11110101000','11110100010','10111011110','10111101110','11101011110','11110101110','11010000100',
  '11010010000','11010011100','1100011101011',
];

function encodeCode128B(raw: string): string {
  const clean = (raw || '000000').replace(/[^\x20-\x7E]/g, '0') || '000000';
  const startCode = 104;
  let checksum = startCode;
  let bits = CODE128B_PATTERNS[startCode];
  for (let i = 0; i < clean.length; i++) {
    const code = Math.max(0, Math.min(94, clean.charCodeAt(i) - 32));
    checksum += code * (i + 1);
    bits += CODE128B_PATTERNS[code];
  }
  bits += CODE128B_PATTERNS[checksum % 103];
  bits += CODE128B_PATTERNS[106];
  return bits;
}

function buildCode128SvgMarkup(value: string, height = 34): string {
  const bits = encodeCode128B(value);
  const barWidth = 1.35;
  const quiet = 6;
  const totalWidth = bits.length * barWidth + quiet * 2;
  const rects: string[] = [];
  let i = 0;
  while (i < bits.length) {
    if (bits[i] === '1') {
      const start = i;
      while (i < bits.length && bits[i] === '1') i++;
      rects.push(
        `<rect x="${(quiet + start * barWidth).toFixed(2)}" y="0" width="${((i - start) * barWidth).toFixed(2)}" height="${height}" fill="#0f172a"/>`
      );
    } else {
      i++;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth.toFixed(1)} ${height}" width="100%" height="${height}" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges"><rect width="${totalWidth.toFixed(1)}" height="${height}" fill="#ffffff"/>${rects.join('')}</svg>`;
}

function buildQrSvgMarkup(value: string, size = 64): string {
  try {
    const writer = new QRCodeWriter();
    const hints = new Map();
    hints.set(EncodeHintType.MARGIN, 1);
    const matrix = writer.encode(value || '000000', BarcodeFormat.QR_CODE, 0, 0, hints);
    const w = matrix.getWidth();
    const h = matrix.getHeight();
    const cells: string[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (matrix.get(x, y)) {
          cells.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="#0f172a"/>`);
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="${w}" height="${h}" fill="#ffffff"/>${cells.join('')}</svg>`;
  } catch {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}"><rect width="24" height="24" fill="#f1f5f9"/></svg>`;
  }
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function printHtmlViaIframe(htmlDoc: string) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(htmlDoc);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 2000);
    }
  }, 350);
}

// ============================================================================
// Member Card Themes
// ============================================================================
const CARD_THEMES: Record<
  MemberCardThemeId,
  {
    label: string;
    headerBg: string;
    headerText: string;
    surfaceBg: string;
    borderColor: string;
    accentColor: string;
    badgeBg: string;
    badgeText: string;
    footerBg: string;
  }
> = {
  classic_navy: {
    label: 'น้ำเงินคลาสสิก',
    headerBg: 'linear-gradient(135deg, #1e3a8a 0%, #1d4ed8 100%)',
    headerText: '#ffffff',
    surfaceBg: '#ffffff',
    borderColor: '#cbd5e1',
    accentColor: '#1e3a8a',
    badgeBg: '#eff6ff',
    badgeText: '#1e40af',
    footerBg: '#f8fafc',
  },
  emerald_school: {
    label: 'เขียวมรกตวิชาการ',
    headerBg: 'linear-gradient(135deg, #065f46 0%, #059669 100%)',
    headerText: '#ffffff',
    surfaceBg: '#ffffff',
    borderColor: '#a7f3d0',
    accentColor: '#047857',
    badgeBg: '#ecfdf5',
    badgeText: '#065f46',
    footerBg: '#f0fdf4',
  },
  royal_gold: {
    label: 'กรมท่า-ทองหรูหรา',
    headerBg: 'linear-gradient(135deg, #1e293b 0%, #334155 100%)',
    headerText: '#fef3c7',
    surfaceBg: '#fffdf7',
    borderColor: '#fcd34d',
    accentColor: '#b45309',
    badgeBg: '#fef3c7',
    badgeText: '#92400e',
    footerBg: '#fffbeb',
  },
  minimal_slate: {
    label: 'มินิมอลเรียบหรู',
    headerBg: '#0f172a',
    headerText: '#ffffff',
    surfaceBg: '#ffffff',
    borderColor: '#cbd5e1',
    accentColor: '#334155',
    badgeBg: '#f1f5f9',
    badgeText: '#1e293b',
    footerBg: '#f8fafc',
  },
  pastel_sky: {
    label: 'ฟ้าพาสเทลสดใส',
    headerBg: 'linear-gradient(135deg, #0284c7 0%, #38bdf8 100%)',
    headerText: '#ffffff',
    surfaceBg: '#ffffff',
    borderColor: '#bae6fd',
    accentColor: '#0369a1',
    badgeBg: '#f0f9ff',
    badgeText: '#0369a1',
    footerBg: '#f0f9ff',
  },
};

// ============================================================================
// Shelf Guide Icons & Print SVG Paths
// ============================================================================
const SHELF_ICON_OPTIONS: Array<{
  key: ShelfGuideIconKey;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  svgPath: string;
}> = [
  { key: 'book', label: 'หนังสือ', Icon: BookOpen, svgPath: 'M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z' },
  { key: 'cpu', label: 'คอมพิวเตอร์', Icon: Cpu, svgPath: 'M4 4h16v16H4z M9 9h6v6H9z M9 1v3 M15 1v3 M9 20v3 M15 20v3 M20 9h3 M20 14h3 M1 9h3 M1 14h3' },
  { key: 'brain', label: 'ปรัชญา/สมอง', Icon: Brain, svgPath: 'M12 4.5a2.5 2.5 0 0 0-4.96-.46 2.5 2.5 0 0 0-1.98 3 2.5 2.5 0 0 0-1.32 4.24 3 3 0 0 0 .34 5.58 2.5 2.5 0 0 0 2.96 3.08A2.5 2.5 0 0 0 12 19.5a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-1.98-3A2.5 2.5 0 0 0 12 4.5' },
  { key: 'moon', label: 'ศาสนา/จันทร์เสี้ยว', Icon: Moon, svgPath: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z' },
  { key: 'users', label: 'สังคม/ผู้คน', Icon: Users, svgPath: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75' },
  { key: 'languages', label: 'ภาษาศาสตร์', Icon: Languages, svgPath: 'M5 8l6 6 M4 14l6-6 2-3 M2 5h12 M7 2h1 M22 22l-5-10-5 10 M14 18h6' },
  { key: 'flask', label: 'วิทยาศาสตร์', Icon: FlaskConical, svgPath: 'M10 2v7.527a2 2 0 0 1-.211.896L4.72 20.55a1 1 0 0 0 .9 1.45h12.76a1 1 0 0 0 .9-1.45l-5.069-10.127A2 2 0 0 1 14 9.527V2 M8.5 2h7 M7 16h10' },
  { key: 'wrench', label: 'เทคโนโลยี', Icon: Wrench, svgPath: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z' },
  { key: 'palette', label: 'ศิลปกรรม', Icon: Palette, svgPath: 'M12 2a10 10 0 1 0 0 20 2 2 0 0 0 2-2v-.5a2 2 0 0 1 2-2h1.5a4.5 4.5 0 0 0 0-9H17a5 5 0 0 0-5-6.5z' },
  { key: 'feather', label: 'วรรณคดี', Icon: Feather, svgPath: 'M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z M16 8L2 22 M17.5 15H9' },
  { key: 'globe', label: 'ประวัติศาสตร์/โลก', Icon: Globe, svgPath: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M2 12h20 M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z' },
  { key: 'sparkles', label: 'นวนิยาย/เยาวชน', Icon: Sparkles, svgPath: 'M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z' },
  { key: 'star', label: 'อ้างอิง/พิเศษ', Icon: Star, svgPath: 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z' },
];

const SHELF_SIZE_PRESETS = [
  { id: 'a4_full', label: 'เต็มแผ่น A4 แนวนอน (29.7 × 21 ซม.)', widthCm: 27.5, heightCm: 19.0 },
  { id: 'a4_half', label: 'ครึ่งแผ่น A4 ป้ายหัวชั้น (27.5 × 9.5 ซม.)', widthCm: 27.5, heightCm: 9.5 },
  { id: 'shelf_strip', label: 'แถบติดขอบชั้นวาง (20 × 5.5 ซม.)', widthCm: 20.0, heightCm: 5.5 },
  { id: 'a5_card', label: 'ป้ายขนาด A5 (21 × 14.8 ซม.)', widthCm: 21.0, heightCm: 14.8 },
];

function getShelfIconSvg(iconKey: ShelfGuideIconKey, color = '#ffffff', size = 28): string {
  const opt = SHELF_ICON_OPTIONS.find(o => o.key === iconKey) || SHELF_ICON_OPTIONS[0];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${opt.svgPath}"/></svg>`;
}

function formatThaiDateShort(raw?: string): string {
  if (!raw) return '-';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  const thMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  return `${d.getDate()} ${thMonths[d.getMonth()]} ${d.getFullYear() + 543}`;
}

export const PrintingSupportModule: React.FC<PrintingSupportModuleProps> = ({
  activeSubItemId,
  books,
  storageLocations = [],
  librarySettings,
  resolvedAccent = '#2563eb',
  onNotify,
}) => {
  // 1) Barcode & Spine Printing (delegates directly to BarcodePrintStudio)
  if (activeSubItemId.startsWith('rpt_bcd_') || activeSubItemId === 'prt_spine_barcodes') {
    const reportId = (
      activeSubItemId.startsWith('rpt_bcd_') ? activeSubItemId : 'rpt_bcd_horizontal'
    ) as BarcodeReportType;
    return (
      <BarcodePrintStudio
        reportId={reportId}
        books={books}
        storageLocations={storageLocations}
        librarySettings={librarySettings || {}}
        resolvedAccent={resolvedAccent}
      />
    );
  }

  if (activeSubItemId === 'prt_shelf_guides') {
    return (
      <ShelfGuidesStudio
        storageLocations={storageLocations}
        librarySettings={librarySettings}
        onNotify={onNotify}
      />
    );
  }

  return <MemberCardStudio librarySettings={librarySettings} onNotify={onNotify} />;
};

// ============================================================================
// Sub-Module A: Member Card Studio (5.2 x 8.0 cm Foldable Front-Back)
// ============================================================================
const MemberCardStudio: React.FC<{
  librarySettings?: PrintingSupportModuleProps['librarySettings'];
  onNotify?: PrintingSupportModuleProps['onNotify'];
}> = ({ librarySettings, onNotify }) => {
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [isLoadingMembers, setIsLoadingMembers] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [settings, setSettings] = useState<MemberCardPrintSettings>(DEFAULT_MEMBER_CARD_SETTINGS);
  const [isSaving, setIsSaving] = useState(false);

  const systemBackText = (librarySettings?.memberCardBackText || '').trim() || DEFAULT_SYSTEM_BACK_TEXT;
  const effectiveBackText = (settings.overrideBackText || '').trim() || systemBackText;
  const libraryTitle = librarySettings?.libraryNameTh || 'ห้องสมุดโรงเรียน (IAB IQRA LIBRARY)';
  const institutionTitle = librarySettings?.institutionName || '';

  const loadMembers = useCallback(async () => {
    setIsLoadingMembers(true);
    try {
      const token = getPortalAdminAuthToken();
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const resp = await fetch('/api/members?limit=500', { headers, credentials: 'include' });
      const data = await resp.json().catch(() => null);
      const rows: MemberRecord[] = Array.isArray(data)
        ? data
        : Array.isArray(data?.members)
          ? data.members
          : Array.isArray(data?.data)
            ? data.data
            : [];
      setMembers(rows);
      if (rows.length > 0 && selectedIds.size === 0) {
        setSelectedIds(new Set([rows[0].mbrid]));
      }
    } catch {
      setMembers([]);
    } finally {
      setIsLoadingMembers(false);
    }
  }, []);

  useEffect(() => {
    void loadMembers();
    loadLmData<MemberCardPrintSettings>(LM_CONFIG_KEYS.PRINT_MEMBER_CARDS, DEFAULT_MEMBER_CARD_SETTINGS)
      .then(saved => {
        if (saved) setSettings({ ...DEFAULT_MEMBER_CARD_SETTINGS, ...saved });
      })
      .catch(() => {});
  }, [loadMembers]);

  const handleSaveSettings = async (next: MemberCardPrintSettings) => {
    setSettings(next);
    setIsSaving(true);
    const ok = await saveLmData(LM_CONFIG_KEYS.PRINT_MEMBER_CARDS, next);
    setIsSaving(false);
    if (ok) onNotify?.('บันทึกรูปแบบบัตรสมาชิกเรียบร้อยแล้ว', 'success');
  };

  const departments = useMemo(() => {
    const set = new Set<string>();
    members.forEach(m => {
      const d = (m.department || m.grade || '').trim();
      if (d) set.add(d);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [members]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter(m => {
      if (deptFilter !== 'ALL' && (m.department || m.grade || '') !== deptFilter) return false;
      if (!q) return true;
      const fullName = `${m.full_name || ''} ${m.first_name || ''} ${m.last_name || ''}`.toLowerCase();
      return (
        fullName.includes(q) ||
        String(m.barcode_nmbr || '').toLowerCase().includes(q) ||
        String(m.department || m.grade || '').toLowerCase().includes(q)
      );
    });
  }, [members, searchQuery, deptFilter]);

  const selectedMembers = useMemo(
    () => members.filter(m => selectedIds.has(m.mbrid)),
    [members, selectedIds]
  );

  const previewMember: MemberRecord = selectedMembers[0] || members[0] || {
    mbrid: 1,
    barcode_nmbr: '6501064',
    full_name: 'ตัวอย่าง สมาชิกห้องสมุด',
    department: 'ชั้นมัธยมศึกษาปีที่ 3/1',
    classification_name: 'นักเรียน',
    expire_dt: '2027-03-31',
  };

  const theme = CARD_THEMES[settings.themeId] || CARD_THEMES.classic_navy;

  const toggleSelect = (mbrid: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(mbrid)) next.delete(mbrid);
      else next.add(mbrid);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    const allSelected = filteredMembers.length > 0 && filteredMembers.every(m => selectedIds.has(m.mbrid));
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allSelected) {
        filteredMembers.forEach(m => next.delete(m.mbrid));
      } else {
        filteredMembers.forEach(m => next.add(m.mbrid));
      }
      return next;
    });
  };

  const getMemberName = (m: MemberRecord) =>
    (m.full_name || `${m.first_name || ''} ${m.last_name || ''}`).trim() || `สมาชิก #${m.mbrid}`;

  const getInitials = (name: string) => {
    const parts = name.replace(/^(เด็กชาย|เด็กหญิง|นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '').trim().split(/\s+/);
    return (parts[0]?.[0] || 'ส') + (parts[1]?.[0] || '');
  };

  const handlePrintCards = () => {
    const targetList = selectedMembers.length > 0 ? selectedMembers : [previewMember];
    const w = settings.cardWidthCm || 5.2;
    const h = settings.cardHeightCm || 8.0;
    const backLinesHtml = effectiveBackText
      .split(/\r?\n/)
      .filter(l => l.trim().length > 0)
      .map(l => `<div class="rule-line">${escapeHtml(l)}</div>`)
      .join('');

    const cardsHtml = targetList
      .map(m => {
        const fullName = getMemberName(m);
        const barcodeVal = String(m.barcode_nmbr || m.mbrid);
        const deptText = m.department || m.grade || '-';
        const typeText = m.classification_name || m.classification || 'สมาชิกห้องสมุด';
        const expiryText = m.expire_dt ? formatThaiDateShort(m.expire_dt) : 'ตลอดสภาพนักเรียน';
        const barcodeSvg = buildCode128SvgMarkup(barcodeVal, 28);
        const qrSvg = buildQrSvgMarkup(barcodeVal, 48);

        const photoBlock = settings.showPhoto
          ? m.photo_url
            ? `<div class="avatar"><img src="${escapeHtml(m.photo_url)}" alt=""/></div>`
            : `<div class="avatar avatar-fallback">${escapeHtml(getInitials(fullName))}</div>`
          : '';

        const frontFace = `
          <div class="card-face card-front" style="width:${w}cm;height:${h}cm;background:${theme.surfaceBg};border-color:${theme.borderColor};">
            <div class="card-header" style="background:${theme.headerBg};color:${theme.headerText};">
              <div class="lib-name">${escapeHtml(libraryTitle)}</div>
              <div class="card-title">${escapeHtml(settings.customHeaderTitle)}</div>
            </div>
            <div class="card-body">
              ${photoBlock}
              <div class="member-name">${escapeHtml(fullName)}</div>
              <div class="member-badge" style="background:${theme.badgeBg};color:${theme.badgeText};">${escapeHtml(typeText)}</div>
              ${settings.showDepartment ? `<div class="meta-row">ชั้น/แผนก: <strong>${escapeHtml(deptText)}</strong></div>` : ''}
              <div class="meta-row">รหัสสมาชิก: <strong class="mono">${escapeHtml(barcodeVal)}</strong></div>
              ${settings.showExpiry ? `<div class="meta-row">หมดอายุ: <strong>${escapeHtml(expiryText)}</strong></div>` : ''}
            </div>
            <div class="card-footer" style="background:${theme.footerBg};border-top:1px solid ${theme.borderColor};">
              ${settings.codeType === 'barcode' || settings.codeType === 'both' ? `<div class="barcode-box">${barcodeSvg}<div class="barcode-num">${escapeHtml(barcodeVal)}</div></div>` : ''}
              ${settings.codeType === 'qr' ? `<div class="qr-only">${qrSvg}<div class="barcode-num">${escapeHtml(barcodeVal)}</div></div>` : ''}
            </div>
          </div>`;

        const backFace = `
          <div class="card-face card-back" style="width:${w}cm;height:${h}cm;background:${theme.surfaceBg};border-color:${theme.borderColor};">
            <div class="back-header" style="background:${theme.headerBg};color:${theme.headerText};">
              <div class="card-title">${escapeHtml(settings.backTitle)}</div>
              ${institutionTitle ? `<div class="lib-sub">${escapeHtml(institutionTitle)}</div>` : ''}
            </div>
            <div class="back-body">
              <div class="rules-box">${backLinesHtml}</div>
              ${
                settings.codeType === 'qr' || settings.codeType === 'both'
                  ? `<div class="back-qr-wrap">${qrSvg}<div class="qr-caption">สแกนรหัสสมาชิก: ${escapeHtml(barcodeVal)}</div></div>`
                  : ''
              }
            </div>
            <div class="back-footer" style="background:${theme.footerBg};border-top:1px solid ${theme.borderColor};">
              <div>${escapeHtml(libraryTitle)}</div>
              ${librarySettings?.phone ? `<div>โทร. ${escapeHtml(librarySettings.phone)}</div>` : ''}
            </div>
          </div>`;

        if (settings.foldLayout === 'side_by_side_fold') {
          return `
            <div class="fold-unit">
              ${frontFace}
              <div class="fold-seam ${settings.showFoldGuide ? 'fold-seam-dashed' : ''}"></div>
              ${backFace}
            </div>`;
        }
        return `<div class="separate-unit">${frontFace}${backFace}</div>`;
      })
      .join('');

    const html = `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8" />
<title>พิมพ์บัตรสมาชิกห้องสมุด (${targetList.length} ใบ)</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
<style>
  @page { size: A4 portrait; margin: 8mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body { margin: 0; font-family: 'Sarabun', sans-serif; color: #0f172a; background: #fff; }
  .sheet { display: flex; flex-wrap: wrap; gap: 6mm 5mm; align-items: flex-start; justify-content: flex-start; }
  .fold-unit { display: inline-flex; flex-direction: row; align-items: stretch; page-break-inside: avoid; break-inside: avoid; border: 0.35mm solid #94a3b8; border-radius: 2mm; overflow: hidden; }
  .separate-unit { display: inline-flex; gap: 4mm; page-break-inside: avoid; break-inside: avoid; }
  .separate-unit .card-face { border: 0.35mm solid #94a3b8; border-radius: 2mm; overflow: hidden; }
  .fold-seam { width: 0; }
  .fold-seam-dashed { border-left: 0.35mm dashed #64748b; }
  .card-face { display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; position: relative; }
  .card-header, .back-header { padding: 2.2mm 2.5mm; text-align: center; }
  .lib-name { font-size: 7pt; font-weight: 700; line-height: 1.25; opacity: 0.95; }
  .lib-sub { font-size: 6pt; opacity: 0.85; margin-top: 0.5mm; }
  .card-title { font-size: 7.5pt; font-weight: 700; letter-spacing: 0.02em; margin-top: 0.5mm; }
  .card-body { flex: 1; padding: 2.2mm 2.5mm; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 1mm; }
  .avatar { width: 17mm; height: 21mm; border-radius: 1.5mm; overflow: hidden; border: 0.3mm solid #cbd5e1; margin-bottom: 1mm; background: #f1f5f9; }
  .avatar img { width: 100%; height: 100%; object-fit: cover; }
  .avatar-fallback { display: flex; align-items: center; justify-content: center; font-size: 13pt; font-weight: 700; color: #334155; }
  .member-name { font-size: 8.5pt; font-weight: 700; line-height: 1.25; color: #0f172a; }
  .member-badge { font-size: 6.5pt; font-weight: 600; padding: 0.5mm 2.2mm; border-radius: 1mm; }
  .meta-row { font-size: 6.8pt; color: #334155; line-height: 1.3; }
  .mono { font-variant-numeric: tabular-nums; }
  .card-footer { padding: 1.6mm 2mm; text-align: center; }
  .barcode-box svg { max-height: 8.5mm; width: 100%; display: block; }
  .barcode-num { font-size: 6.8pt; font-weight: 700; letter-spacing: 0.08em; margin-top: 0.4mm; }
  .qr-only { display: flex; flex-direction: column; align-items: center; }
  .back-body { flex: 1; padding: 2.5mm; display: flex; flex-direction: column; justify-content: space-between; gap: 2mm; }
  .rules-box { font-size: 6.5pt; line-height: 1.45; color: #1e293b; text-align: left; }
  .rule-line { margin-bottom: 1mm; }
  .back-qr-wrap { display: flex; flex-direction: column; align-items: center; padding-top: 1mm; border-top: 0.2mm dashed #cbd5e1; }
  .qr-caption { font-size: 6pt; color: #475569; margin-top: 0.6mm; font-weight: 600; }
  .back-footer { padding: 1.4mm 2mm; text-align: center; font-size: 5.8pt; color: #475569; line-height: 1.3; }
</style>
</head>
<body>
  <div class="sheet">${cardsHtml}</div>
</body>
</html>`;

    printHtmlViaIframe(html);
  };

  const previewBarcodeSvg = useMemo(
    () => buildCode128SvgMarkup(String(previewMember.barcode_nmbr || previewMember.mbrid), 30),
    [previewMember]
  );
  const previewQrSvg = useMemo(
    () => buildQrSvgMarkup(String(previewMember.barcode_nmbr || previewMember.mbrid), 68),
    [previewMember]
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div>
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
            <CreditCard className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            พิมพ์บัตรประจำตัวสมาชิกห้องสมุด
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ออกแบบบัตรสมาชิกแบบพับหน้า-หลัง ขนาดมาตรฐาน {settings.cardWidthCm} × {settings.cardHeightCm} ซม. พร้อมบาร์โค้ด/QR Code และดึงข้อความหลังบัตรจากงานดูแลระบบอัตโนมัติ
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleSaveSettings(DEFAULT_MEMBER_CARD_SETTINGS)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            ค่าเริ่มต้น (5.2 × 8 ซม.)
          </button>
          <button
            type="button"
            onClick={handlePrintCards}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
          >
            <Printer className="w-4 h-4" />
            สั่งพิมพ์บัตร ({selectedMembers.length > 0 ? selectedMembers.length : 1} ใบ)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Settings & Live Front-Back Preview */}
        <div className="xl:col-span-7 space-y-5">
          {/* Live Card Preview */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">ตัวอย่างบัตรสมาชิก (ด้านหน้า + ด้านหลังสำหรับพับครึ่ง)</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  ขนาดพับแล้ว {settings.cardWidthCm} × {settings.cardHeightCm} ซม. · กางเต็มใบ {(settings.cardWidthCm * 2).toFixed(1)} × {settings.cardHeightCm} ซม.
                </p>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                ตัวอย่าง: {getMemberName(previewMember)}
              </span>
            </div>

            <div className="overflow-x-auto pb-2">
              <div className="inline-flex items-stretch mx-auto bg-slate-100 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="flex flex-row items-stretch rounded-lg overflow-hidden shadow-sm border border-slate-300">
                  {/* Front */}
                  <div
                    className="flex flex-col justify-between text-slate-900 overflow-hidden"
                    style={{
                      width: '205px',
                      height: '315px',
                      background: theme.surfaceBg,
                    }}
                  >
                    <div className="px-2.5 py-2 text-center" style={{ background: theme.headerBg, color: theme.headerText }}>
                      <div className="text-[10px] font-bold leading-tight truncate">{libraryTitle}</div>
                      <div className="text-[11px] font-bold mt-0.5">{settings.customHeaderTitle}</div>
                    </div>
                    <div className="flex-1 px-3 py-2.5 flex flex-col items-center text-center gap-1">
                      {settings.showPhoto && (
                        <div className="w-16 h-20 rounded-md border border-slate-300 bg-slate-100 flex items-center justify-center overflow-hidden mb-1">
                          {previewMember.photo_url ? (
                            <img src={previewMember.photo_url} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-base font-bold text-slate-600">{getInitials(getMemberName(previewMember))}</span>
                          )}
                        </div>
                      )}
                      <div className="text-xs font-bold leading-snug text-slate-900 line-clamp-2">
                        {getMemberName(previewMember)}
                      </div>
                      <div
                        className="text-[10px] font-semibold px-2 py-0.5 rounded"
                        style={{ background: theme.badgeBg, color: theme.badgeText }}
                      >
                        {previewMember.classification_name || previewMember.classification || 'สมาชิกห้องสมุด'}
                      </div>
                      {settings.showDepartment && (
                        <div className="text-[10px] text-slate-600">
                          ชั้น/แผนก: <span className="font-semibold text-slate-800">{previewMember.department || previewMember.grade || '-'}</span>
                        </div>
                      )}
                      <div className="text-[10px] text-slate-600 tabular-nums">
                        รหัส: <span className="font-bold text-slate-900">{previewMember.barcode_nmbr || previewMember.mbrid}</span>
                      </div>
                      {settings.showExpiry && (
                        <div className="text-[10px] text-slate-500">
                          หมดอายุ: {previewMember.expire_dt ? formatThaiDateShort(previewMember.expire_dt) : 'ตลอดสภาพ'}
                        </div>
                      )}
                    </div>
                    <div
                      className="px-2 py-1.5 text-center border-t"
                      style={{ background: theme.footerBg, borderColor: theme.borderColor }}
                    >
                      {(settings.codeType === 'barcode' || settings.codeType === 'both') && (
                        <div>
                          <div className="h-7 overflow-hidden" dangerouslySetInnerHTML={{ __html: previewBarcodeSvg }} />
                          <div className="text-[9px] font-bold tracking-widest text-slate-800 tabular-nums">
                            {previewMember.barcode_nmbr || previewMember.mbrid}
                          </div>
                        </div>
                      )}
                      {settings.codeType === 'qr' && (
                        <div className="flex flex-col items-center">
                          <div dangerouslySetInnerHTML={{ __html: previewQrSvg }} />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Fold Guide Seam */}
                  <div
                    className={`w-0 ${
                      settings.foldLayout === 'side_by_side_fold'
                        ? settings.showFoldGuide
                          ? 'border-l-2 border-dashed border-slate-400'
                          : 'border-l border-slate-200'
                        : 'w-4 bg-slate-200'
                    }`}
                  />

                  {/* Back */}
                  <div
                    className="flex flex-col justify-between text-slate-900 overflow-hidden"
                    style={{
                      width: '205px',
                      height: '315px',
                      background: theme.surfaceBg,
                    }}
                  >
                    <div className="px-2.5 py-2 text-center" style={{ background: theme.headerBg, color: theme.headerText }}>
                      <div className="text-[11px] font-bold">{settings.backTitle}</div>
                      {institutionTitle && <div className="text-[9px] opacity-85 truncate">{institutionTitle}</div>}
                    </div>
                    <div className="flex-1 px-3 py-2.5 flex flex-col justify-between gap-2">
                      <div className="text-[10px] text-slate-700 leading-relaxed whitespace-pre-line text-left">
                        {effectiveBackText}
                      </div>
                      {(settings.codeType === 'qr' || settings.codeType === 'both') && (
                        <div className="flex flex-col items-center pt-1.5 border-t border-dashed border-slate-200">
                          <div dangerouslySetInnerHTML={{ __html: previewQrSvg }} />
                          <span className="text-[9px] font-semibold text-slate-500 mt-0.5 tabular-nums">
                            QR: {previewMember.barcode_nmbr || previewMember.mbrid}
                          </span>
                        </div>
                      )}
                    </div>
                    <div
                      className="px-2 py-1.5 text-center border-t text-[9px] text-slate-500"
                      style={{ background: theme.footerBg, borderColor: theme.borderColor }}
                    >
                      <div className="font-semibold truncate">{libraryTitle}</div>
                      {librarySettings?.phone && <div>โทร. {librarySettings.phone}</div>}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Card Customization Form */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">ตั้งค่าขนาด ธีม และข้อความหลังบัตร</h3>
              {isSaving && (
                <span className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> กำลังบันทึก...
                </span>
              )}
            </div>

            {/* Theme Picker */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">ธีมสีบัตรสมาชิก</label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {(Object.keys(CARD_THEMES) as MemberCardThemeId[]).map(tid => {
                  const t = CARD_THEMES[tid];
                  const active = settings.themeId === tid;
                  return (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => handleSaveSettings({ ...settings, themeId: tid })}
                      className={`p-2 rounded-lg border text-left transition-all ${
                        active
                          ? 'border-blue-600 ring-2 ring-blue-500/20 bg-blue-50/40 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <div className="h-5 rounded mb-1.5" style={{ background: t.headerBg }} />
                      <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">{t.label}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dimensions & Layout */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">กว้างต่อหน้า (ซม.)</label>
                <input
                  type="number"
                  step="0.1"
                  min={4}
                  max={10}
                  value={settings.cardWidthCm}
                  onChange={e => handleSaveSettings({ ...settings, cardWidthCm: Number(e.target.value) || 5.2 })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">สูง (ซม.)</label>
                <input
                  type="number"
                  step="0.1"
                  min={6}
                  max={14}
                  value={settings.cardHeightCm}
                  onChange={e => handleSaveSettings({ ...settings, cardHeightCm: Number(e.target.value) || 8.0 })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">รูปแบบการจัดวาง</label>
                <select
                  value={settings.foldLayout}
                  onChange={e => handleSaveSettings({ ...settings, foldLayout: e.target.value as any })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  <option value="side_by_side_fold">พับครึ่งหน้า-หลังติดกัน</option>
                  <option value="separate_front_back">แยกแผ่นหน้า-หลัง</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">รหัสสแกน</label>
                <select
                  value={settings.codeType}
                  onChange={e => handleSaveSettings({ ...settings, codeType: e.target.value as any })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  <option value="both">บาร์โค้ดหน้า + QR หลัง</option>
                  <option value="barcode">บาร์โค้ด (Code 128) เท่านั้น</option>
                  <option value="qr">QR Code เท่านั้น</option>
                </select>
              </div>
            </div>

            {/* Titles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">หัวข้อด้านหน้าบัตร</label>
                <input
                  type="text"
                  value={settings.customHeaderTitle}
                  onChange={e => setSettings({ ...settings, customHeaderTitle: e.target.value })}
                  onBlur={() => handleSaveSettings(settings)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">หัวข้อด้านหลังบัตร</label>
                <input
                  type="text"
                  value={settings.backTitle}
                  onChange={e => setSettings({ ...settings, backTitle: e.target.value })}
                  onBlur={() => handleSaveSettings(settings)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            {/* Toggles */}
            <div className="flex flex-wrap gap-4 pt-1">
              {[
                { key: 'showPhoto', label: 'แสดงรูปถ่ายสมาชิก' },
                { key: 'showDepartment', label: 'แสดงชั้น/แผนก' },
                { key: 'showExpiry', label: 'แสดงวันหมดอายุบัตร' },
                { key: 'showFoldGuide', label: 'แสดงเส้นประรอยพับกลาง' },
              ].map(opt => (
                <label key={opt.key} className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean((settings as any)[opt.key])}
                    onChange={e => handleSaveSettings({ ...settings, [opt.key]: e.target.checked })}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  {opt.label}
                </label>
              ))}
            </div>

            {/* Back text linked to System Admin */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  ข้อความด้านหลังบัตร (เชื่อมอัตโนมัติจาก งานดูแลระบบ → ตั้งค่าข้อมูลห้องสมุด)
                </label>
                {settings.overrideBackText && (
                  <button
                    type="button"
                    onClick={() => handleSaveSettings({ ...settings, overrideBackText: '' })}
                    className="text-xs text-blue-600 hover:underline"
                  >
                    กลับไปใช้ข้อความจากระบบกลาง
                  </button>
                )}
              </div>
              <textarea
                rows={3}
                value={settings.overrideBackText !== undefined && settings.overrideBackText !== '' ? settings.overrideBackText : systemBackText}
                onChange={e => setSettings({ ...settings, overrideBackText: e.target.value })}
                onBlur={() => handleSaveSettings(settings)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 leading-relaxed"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {settings.overrideBackText
                  ? 'กำลังใช้ข้อความปรับแต่งเฉพาะงานพิมพ์นี้'
                  : 'กำลังดึงข้อความจาก System Admin (memberCardBackText) แบบเรียลไทม์'}
              </p>
            </div>
          </div>
        </div>

        {/* Right: Member Picker */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col max-h-[820px]">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">เลือกรายชื่อสมาชิกที่ต้องการพิมพ์</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                เลือกแล้ว {selectedIds.size} จาก {members.length} คน
              </p>
            </div>
            <button
              type="button"
              onClick={loadMembers}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              title="รีเฟรชรายชื่อสมาชิก"
            >
              <RefreshCw className={`w-4 h-4 ${isLoadingMembers ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 mb-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="ค้นหาชื่อ, รหัสสมาชิก, ชั้นเรียน..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <select
              value={deptFilter}
              onChange={e => setDeptFilter(e.target.value)}
              className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white max-w-[160px]"
            >
              <option value="ALL">ทุกชั้น/แผนก</option>
              {departments.map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between py-2 px-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg mb-2 text-xs">
            <button
              type="button"
              onClick={toggleSelectAllFiltered}
              className="inline-flex items-center gap-1.5 font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              เลือก/ยกเลิกทั้งหมดที่แสดง ({filteredMembers.length})
            </button>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-slate-500 hover:text-red-600"
              >
                ล้างที่เลือก
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-lg">
            {isLoadingMembers ? (
              <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> กำลังโหลดรายชื่อสมาชิก...
              </div>
            ) : filteredMembers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">ไม่พบรายชื่อสมาชิกตามเงื่อนไขที่ค้นหา</div>
            ) : (
              filteredMembers.slice(0, 200).map(m => {
                const checked = selectedIds.has(m.mbrid);
                return (
                  <button
                    key={m.mbrid}
                    type="button"
                    onClick={() => toggleSelect(m.mbrid)}
                    className={`w-full px-3 py-2.5 flex items-center gap-3 text-left transition-colors ${
                      checked ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    {checked ? (
                      <CheckSquare className="w-4 h-4 text-blue-600 shrink-0" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {getMemberName(m)}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                        {m.barcode_nmbr || m.mbrid} · {m.department || m.grade || '-'}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// Sub-Module B: Shelf Guides & Category Signage Designer
// ============================================================================
const ShelfGuidesStudio: React.FC<{
  storageLocations?: any[];
  librarySettings?: PrintingSupportModuleProps['librarySettings'];
  onNotify?: PrintingSupportModuleProps['onNotify'];
}> = ({ storageLocations = [], librarySettings, onNotify }) => {
  const [guides, setGuides] = useState<ShelfGuideItem[]>(DEFAULT_SHELF_GUIDES);
  const [signStyle, setSignStyle] = useState<ShelfGuideStyle>('banner_header');
  const [sizePresetId, setSizePresetId] = useState<string>('a4_half');
  const [customWidthCm, setCustomWidthCm] = useState<number>(27.5);
  const [customHeightCm, setCustomHeightCm] = useState<number>(9.5);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ShelfGuideItem>({
    id: '',
    code: '',
    titleTh: '',
    titleEn: '',
    subtitle: '',
    color1: '#1e3a8a',
    color2: '#f59e0b',
    hasColor2: false,
    iconKey: 'book',
    symbolText: '',
    selected: true,
  });

  useEffect(() => {
    loadLmData<ShelfGuideItem[]>(LM_CONFIG_KEYS.PRINT_SHELF_GUIDES, DEFAULT_SHELF_GUIDES)
      .then(saved => {
        if (Array.isArray(saved) && saved.length > 0) setGuides(saved);
      })
      .catch(() => {});
  }, []);

  const persistGuides = async (next: ShelfGuideItem[], message?: string) => {
    setGuides(next);
    const ok = await saveLmData(LM_CONFIG_KEYS.PRINT_SHELF_GUIDES, next);
    if (ok && message) onNotify?.(message, 'success');
  };

  const applyPreset = (presetId: string) => {
    setSizePresetId(presetId);
    const found = SHELF_SIZE_PRESETS.find(p => p.id === presetId);
    if (found) {
      setCustomWidthCm(found.widthCm);
      setCustomHeightCm(found.heightCm);
    }
  };

  const handleImportColorsFromStorage = () => {
    if (!Array.isArray(storageLocations) || storageLocations.length === 0) {
      onNotify?.('ไม่พบข้อมูลสีสถานที่จัดเก็บในงานดูแลระบบ', 'warning');
      return;
    }
    const next = guides.map(g => {
      const codePrefix = g.code.replace(/[^0-9]/g, '').slice(0, 3);
      if (!codePrefix) return g;
      const match = storageLocations.find(loc =>
        String(loc?.name || loc?.label || '').includes(codePrefix)
      );
      if (match?.color) {
        return { ...g, color1: match.color };
      }
      return g;
    });
    void persistGuides(next, 'ซิงก์สีหมวดหมู่จากงานดูแลระบบเรียบร้อยแล้ว');
  };

  const openEdit = (item: ShelfGuideItem) => {
    setEditingId(item.id);
    setDraft({ ...item, color2: item.color2 || '#f59e0b', hasColor2: Boolean(item.hasColor2) });
  };

  const openNew = () => {
    setEditingId('NEW');
    setDraft({
      id: `sg_${Date.now()}`,
      code: 'มุมใหม่',
      titleTh: '',
      titleEn: '',
      subtitle: '',
      color1: '#0f766e',
      color2: '#f59e0b',
      hasColor2: false,
      iconKey: 'book',
      symbolText: '',
      selected: true,
    });
  };

  const saveDraft = () => {
    if (!draft.code.trim() || !draft.titleTh.trim()) {
      onNotify?.('กรุณาระบุรหัสหมวดหมู่และชื่อป้ายภาษาไทย', 'warning');
      return;
    }
    const clean: ShelfGuideItem = {
      ...draft,
      code: draft.code.trim(),
      titleTh: draft.titleTh.trim(),
      titleEn: draft.titleEn.trim(),
      subtitle: (draft.subtitle || '').trim(),
      symbolText: (draft.symbolText || '').trim(),
    };
    const next =
      editingId === 'NEW'
        ? [...guides, clean]
        : guides.map(g => (g.id === editingId ? clean : g));
    setEditingId(null);
    void persistGuides(next, editingId === 'NEW' ? 'เพิ่มป้ายหมวดหมู่ใหม่แล้ว' : 'อัปเดตป้ายหมวดหมู่เรียบร้อยแล้ว');
  };

  const deleteGuide = (id: string) => {
    void persistGuides(guides.filter(g => g.id !== id), 'ลบป้ายหมวดหมู่แล้ว');
  };

  const toggleSelectGuide = (id: string) => {
    const next = guides.map(g => (g.id === id ? { ...g, selected: !g.selected } : g));
    void persistGuides(next);
  };

  const selectedGuides = useMemo(() => guides.filter(g => g.selected), [guides]);

  const handlePrintGuides = () => {
    const list = selectedGuides.length > 0 ? selectedGuides : guides.slice(0, 1);
    const libName = librarySettings?.libraryNameTh || 'IAB IQRA LIBRARY';
    const isLandscape = customWidthCm > 19;

    const itemsHtml = list
      .map(g => {
        const bgStripe = g.hasColor2 && g.color2
          ? `linear-gradient(135deg, ${g.color1} 0%, ${g.color1} 52%, ${g.color2} 52%, ${g.color2} 100%)`
          : g.color1;
        const iconHtml = g.symbolText
          ? `<span class="sym-text">${escapeHtml(g.symbolText)}</span>`
          : getShelfIconSvg(g.iconKey, '#ffffff', signStyle === 'shelf_strip' ? 22 : 38);

        if (signStyle === 'shelf_strip') {
          return `
            <div class="sign-card strip-style" style="width:${customWidthCm}cm;height:${customHeightCm}cm;border-color:${g.color1};">
              <div class="strip-band" style="background:${bgStripe};">
                <div class="strip-icon">${iconHtml}</div>
                <div class="strip-code">${escapeHtml(g.code)}</div>
              </div>
              <div class="strip-content">
                <div class="strip-th" style="color:${g.color1};">${escapeHtml(g.titleTh)}</div>
                ${g.titleEn ? `<div class="strip-en">${escapeHtml(g.titleEn)}</div>` : ''}
              </div>
            </div>`;
        }

        if (signStyle === 'table_tent') {
          return `
            <div class="sign-card tent-style" style="width:${customWidthCm}cm;height:${customHeightCm}cm;border-color:${g.color1};">
              <div class="tent-top-bar" style="background:${bgStripe};">
                <span>${escapeHtml(libName)}</span>
                <span>หมวดหมู่หนังสือ</span>
              </div>
              <div class="tent-body">
                <div class="tent-badge" style="background:${bgStripe};">
                  <div>${iconHtml}</div>
                  <div class="tent-code">${escapeHtml(g.code)}</div>
                </div>
                <div class="tent-text">
                  <div class="tent-th" style="color:${g.color1};">${escapeHtml(g.titleTh)}</div>
                  ${g.titleEn ? `<div class="tent-en">${escapeHtml(g.titleEn)}</div>` : ''}
                  ${g.subtitle ? `<div class="tent-sub">${escapeHtml(g.subtitle)}</div>` : ''}
                </div>
              </div>
            </div>`;
        }

        return `
          <div class="sign-card banner-style" style="width:${customWidthCm}cm;height:${customHeightCm}cm;border-color:${g.color1};">
            <div class="banner-left" style="background:${bgStripe};">
              <div class="banner-icon">${iconHtml}</div>
              <div class="banner-code">${escapeHtml(g.code)}</div>
            </div>
            <div class="banner-right">
              <div class="banner-lib">${escapeHtml(libName)}</div>
              <div class="banner-th" style="color:${g.color1};">${escapeHtml(g.titleTh)}</div>
              ${g.titleEn ? `<div class="banner-en">${escapeHtml(g.titleEn)}</div>` : ''}
              ${g.subtitle ? `<div class="banner-sub">${escapeHtml(g.subtitle)}</div>` : ''}
              <div class="banner-accent-line" style="background:${bgStripe};"></div>
            </div>
          </div>`;
      })
      .join('');

    const html = `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8" />
<title>พิมพ์ป้ายหมวดหมู่และชั้นวาง (${list.length} ป้าย)</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
  @page { size: A4 ${isLandscape ? 'landscape' : 'portrait'}; margin: 8mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body { margin: 0; font-family: 'Sarabun', sans-serif; color: #0f172a; background: #fff; }
  .wrap { display: flex; flex-direction: column; gap: 6mm; align-items: center; }
  .sign-card { border: 0.6mm solid #1e3a8a; border-radius: 3mm; overflow: hidden; page-break-inside: avoid; break-inside: avoid; background: #fff; }
  .sym-text { font-size: 24pt; font-weight: 800; color: #fff; line-height: 1; }
  /* Banner Style */
  .banner-style { display: flex; flex-direction: row; }
  .banner-left { width: 30%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2mm; color: #fff; padding: 4mm; text-align: center; }
  .banner-code { font-size: 32pt; font-weight: 800; line-height: 1; }
  .banner-right { flex: 1; padding: 5mm 7mm; display: flex; flex-direction: column; justify-content: center; gap: 1.5mm; }
  .banner-lib { font-size: 10pt; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.06em; }
  .banner-th { font-size: 24pt; font-weight: 800; line-height: 1.15; }
  .banner-en { font-size: 13pt; font-weight: 600; color: #475569; }
  .banner-sub { font-size: 10pt; color: #64748b; }
  .banner-accent-line { height: 2mm; width: 45%; border-radius: 1mm; margin-top: 2mm; }
  /* Strip Style */
  .strip-style { display: flex; flex-direction: row; align-items: stretch; }
  .strip-band { width: 32%; display: flex; align-items: center; justify-content: center; gap: 2.5mm; color: #fff; padding: 2mm 3mm; }
  .strip-code { font-size: 18pt; font-weight: 800; }
  .strip-content { flex: 1; padding: 2mm 4mm; display: flex; flex-direction: column; justify-content: center; }
  .strip-th { font-size: 14pt; font-weight: 800; line-height: 1.2; }
  .strip-en { font-size: 9pt; color: #475569; }
  /* Tent Style */
  .tent-style { display: flex; flex-direction: column; }
  .tent-top-bar { padding: 2mm 5mm; color: #fff; display: flex; justify-content: space-between; font-size: 9pt; font-weight: 700; }
  .tent-body { flex: 1; padding: 4mm 6mm; display: flex; align-items: center; gap: 5mm; }
  .tent-badge { min-width: 28%; padding: 4mm; border-radius: 3mm; color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1.5mm; }
  .tent-code { font-size: 28pt; font-weight: 800; line-height: 1; }
  .tent-th { font-size: 22pt; font-weight: 800; line-height: 1.2; }
  .tent-en { font-size: 12pt; color: #475569; font-weight: 600; margin-top: 1mm; }
  .tent-sub { font-size: 10pt; color: #64748b; margin-top: 1mm; }
</style>
</head>
<body>
  <div class="wrap">${itemsHtml}</div>
</body>
</html>`;

    printHtmlViaIframe(html);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div>
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
            <Tag className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            พิมพ์ป้ายหมวดหมู่และชั้นวาง (Shelf Guides)
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ออกแบบและสั่งพิมพ์ป้ายเลขหมู่ดิวอี้ 000–900 ป้ายมุมหนังสือ รองรับแถบสี 1 สี / 2 สี พร้อมปรับสัญลักษณ์ไอคอนและขนาดป้ายได้อิสระ
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleImportColorsFromStorage}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Palette className="w-3.5 h-3.5" />
            ซิงก์สีจากระบบจัดเก็บ
          </button>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
          >
            <Plus className="w-3.5 h-3.5" />
            เพิ่มป้ายหมวดหมู่
          </button>
          <button
            type="button"
            onClick={handlePrintGuides}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            <Printer className="w-4 h-4" />
            สั่งพิมพ์ป้าย ({selectedGuides.length > 0 ? selectedGuides.length : 1} ป้าย)
          </button>
        </div>
      </div>

      {/* Layout & Size Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-1 md:grid-cols-4 gap-4">
        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">รูปแบบป้าย (Sign Style)</label>
          <select
            value={signStyle}
            onChange={e => setSignStyle(e.target.value as ShelfGuideStyle)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
          >
            <option value="banner_header">ป้ายหัวชั้นวาง (Banner Header)</option>
            <option value="table_tent">ป้ายตั้งบนชั้น/โต๊ะ (Table Tent)</option>
            <option value="shelf_strip">แถบติดสันขอบชั้นวาง (Shelf Strip)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">ขนาดมาตรฐาน</label>
          <select
            value={sizePresetId}
            onChange={e => applyPreset(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
          >
            {SHELF_SIZE_PRESETS.map(p => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">กว้าง (ซม.)</label>
          <input
            type="number"
            step="0.5"
            min={8}
            max={29.7}
            value={customWidthCm}
            onChange={e => setCustomWidthCm(Number(e.target.value) || 27.5)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">สูง (ซม.)</label>
          <input
            type="number"
            step="0.5"
            min={3}
            max={21}
            value={customHeightCm}
            onChange={e => setCustomHeightCm(Number(e.target.value) || 9.5)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
          />
        </div>
      </div>

      {/* Edit / Create Inline Panel */}
      {editingId && (
        <div className="bg-white dark:bg-slate-900 border-2 border-emerald-500/40 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {editingId === 'NEW' ? 'สร้างป้ายหมวดหมู่ใหม่' : `แก้ไขป้าย: ${draft.code}`}
            </h3>
            <button
              type="button"
              onClick={() => setEditingId(null)}
              className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              ยกเลิก
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">รหัสหมวดหมู่ *</label>
              <input
                type="text"
                value={draft.code}
                onChange={e => setDraft({ ...draft, code: e.target.value })}
                placeholder="เช่น 000, 200, น/ย"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ชื่อหมวดหมู่ภาษาไทย *</label>
              <input
                type="text"
                value={draft.titleTh}
                onChange={e => setDraft({ ...draft, titleTh: e.target.value })}
                placeholder="เช่น ศาสนาและอิสลามศึกษา"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ชื่อภาษาอังกฤษ</label>
              <input
                type="text"
                value={draft.titleEn}
                onChange={e => setDraft({ ...draft, titleEn: e.target.value })}
                placeholder="Religion"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">แถบสีหลัก (สีที่ 1)</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={draft.color1}
                  onChange={e => setDraft({ ...draft, color1: e.target.value })}
                  className="h-9 w-12 rounded cursor-pointer border border-slate-200"
                />
                <input
                  type="text"
                  value={draft.color1}
                  onChange={e => setDraft({ ...draft, color1: e.target.value })}
                  className="flex-1 px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono"
                />
              </div>
            </div>
            <div>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 mb-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(draft.hasColor2)}
                  onChange={e => setDraft({ ...draft, hasColor2: e.target.checked })}
                  className="rounded border-slate-300 text-emerald-600"
                />
                เปิดใช้แถบสีที่ 2 (2 สี)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  disabled={!draft.hasColor2}
                  value={draft.color2 || '#f59e0b'}
                  onChange={e => setDraft({ ...draft, color2: e.target.value })}
                  className="h-9 w-12 rounded cursor-pointer border border-slate-200 disabled:opacity-40"
                />
                <input
                  type="text"
                  disabled={!draft.hasColor2}
                  value={draft.color2 || '#f59e0b'}
                  onChange={e => setDraft({ ...draft, color2: e.target.value })}
                  className="flex-1 px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono disabled:opacity-40"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">สัญลักษณ์/ไอคอนบนแถบสี</label>
              <select
                value={draft.iconKey}
                onChange={e => setDraft({ ...draft, iconKey: e.target.value as ShelfGuideIconKey })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                {SHELF_ICON_OPTIONS.map(opt => (
                  <option key={opt.key} value={opt.key}>{opt.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">หรือกำหนดสัญลักษณ์อักษรเอง</label>
              <input
                type="text"
                maxLength={4}
                value={draft.symbolText || ''}
                onChange={e => setDraft({ ...draft, symbolText: e.target.value })}
                placeholder="เช่น ★, อ, ☪ (เว้นว่างใช้ไอคอน)"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingId(null)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={saveDraft}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <Check className="w-3.5 h-3.5" /> บันทึกป้ายหมวดหมู่
            </button>
          </div>
        </div>
      )}

      {/* Grid of Shelf Guide Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {guides.map(g => {
          const iconObj = SHELF_ICON_OPTIONS.find(o => o.key === g.iconKey) || SHELF_ICON_OPTIONS[0];
          const IconComp = iconObj.Icon;
          const stripeBg =
            g.hasColor2 && g.color2
              ? `linear-gradient(135deg, ${g.color1} 0%, ${g.color1} 52%, ${g.color2} 52%, ${g.color2} 100%)`
              : g.color1;
          return (
            <div
              key={g.id}
              className={`bg-white dark:bg-slate-900 rounded-xl border transition-all overflow-hidden ${
                g.selected
                  ? 'border-emerald-500 ring-1 ring-emerald-500/20'
                  : 'border-slate-200 dark:border-slate-800 opacity-80'
              }`}
            >
              {/* Visual Preview */}
              <div className="flex items-stretch min-h-[104px] border-b border-slate-100 dark:border-slate-800">
                <div
                  className="w-28 shrink-0 flex flex-col items-center justify-center text-white p-3 text-center gap-1"
                  style={{ background: stripeBg }}
                >
                  {g.symbolText ? (
                    <span className="text-2xl font-extrabold leading-none">{g.symbolText}</span>
                  ) : (
                    <IconComp className="w-6 h-6" />
                  )}
                  <span className="text-xl font-extrabold tracking-tight leading-none">{g.code}</span>
                </div>
                <div className="flex-1 p-3.5 flex flex-col justify-center">
                  <div className="text-sm font-bold leading-snug" style={{ color: g.color1 }}>
                    {g.titleTh}
                  </div>
                  {g.titleEn && (
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{g.titleEn}</div>
                  )}
                  <div className="mt-2 h-1.5 w-24 rounded-full" style={{ background: stripeBg }} />
                </div>
              </div>

              {/* Action Bar */}
              <div className="px-3.5 py-2 flex items-center justify-between bg-slate-50/70 dark:bg-slate-950/40 text-xs">
                <button
                  type="button"
                  onClick={() => toggleSelectGuide(g.id)}
                  className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300"
                >
                  {g.selected ? (
                    <CheckSquare className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-400" />
                  )}
                  {g.selected ? 'เลือกสำหรับพิมพ์' : 'ยังไม่เลือกพิมพ์'}
                </button>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-400">
                    {g.hasColor2 ? '2 สี' : '1 สี'}
                  </span>
                  <button
                    type="button"
                    onClick={() => openEdit(g)}
                    className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
                  >
                    ปรับแต่ง
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteGuide(g.id)}
                    className="p-1 text-slate-400 hover:text-red-600"
                    title="ลบป้ายนี้"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

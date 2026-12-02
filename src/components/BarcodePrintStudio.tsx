import React, { useEffect, useMemo, useState } from 'react';
import { BarcodeFormat, EncodeHintType, QRCodeWriter } from '@zxing/library';
import {
  Barcode,
  Check,
  ChevronDown,
  ChevronUp,
  EyeOff,
  Filter,
  Grid2x2,
  Printer,
  QrCode,
  RotateCcw,
  SlidersHorizontal
} from 'lucide-react';
import {
  DEFAULT_BRANCHES,
  DEFAULT_STORAGE_LOCATIONS,
  STORAGE_LOCATION_RENAME_MAP
} from './SystemAdminPanel';
import { formatAccessionNo } from './Marc21Generator';

export type BarcodeReportType =
  | 'rpt_bcd_horizontal'
  | 'rpt_bcd_qr_4col'
  | 'rpt_bcd_qr_5col'
  | 'rpt_bcd_vertical'
  | 'rpt_bcd_callno'
  | 'rpt_bcd_callno_color';

export interface BarcodeDisplayOptions {
  showLibraryName: boolean;
  showBarcodeText: boolean;
  showTitle: boolean;
  showCallNumber: boolean;
  showStorageLocation: boolean;
}

type SelectionMode = 'manual' | 'range' | 'custom_list';

interface BarcodePrintStudioProps {
  reportId: BarcodeReportType;
  books: any[];
  storageLocations?: any[];
  librarySettings: {
    libraryNameTh?: string;
    institutionName?: string;
    phone?: string;
  };
  resolvedAccent: string;
  searchQuery?: string;
}

// ---------------------------------------------------------------------------
// Scannable Code 128B SVG Generator
// ---------------------------------------------------------------------------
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
  '11010010000','11010011100','1100011101011'
];

function encodeCode128B(raw: string): string {
  const clean = (raw || 'B0000000001').replace(/[^\x20-\x7E]/g, '0') || 'B0000000001';
  const startCode = 104;
  let checksum = startCode;
  let bits = CODE128B_PATTERNS[startCode];
  for (let i = 0; i < clean.length; i++) {
    const code = Math.max(0, Math.min(94, clean.charCodeAt(i) - 32));
    checksum += code * (i + 1);
    bits += CODE128B_PATTERNS[code];
  }
  const checkIdx = checksum % 103;
  bits += CODE128B_PATTERNS[checkIdx];
  bits += CODE128B_PATTERNS[106];
  return bits;
}

const Code128BarcodeSvg: React.FC<{ value: string; vertical?: boolean; height?: number }> = ({
  value,
  vertical = false,
  height = 42
}) => {
  const bits = useMemo(() => encodeCode128B(value), [value]);
  const barWidth = 1.4;
  const quietZone = 8;
  const totalWidth = bits.length * barWidth + quietZone * 2;
  const rects: Array<{ x: number; w: number }> = [];
  let i = 0;
  while (i < bits.length) {
    if (bits[i] === '1') {
      const start = i;
      while (i < bits.length && bits[i] === '1') i++;
      rects.push({ x: quietZone + start * barWidth, w: (i - start) * barWidth });
    } else {
      i++;
    }
  }

  if (vertical) {
    return (
      <svg
        viewBox={`0 0 ${height} ${totalWidth}`}
        className="w-11 h-28 mx-auto"
        shapeRendering="crispEdges"
        aria-label={`Barcode ${value}`}
      >
        <rect width={height} height={totalWidth} fill="#ffffff" />
        {rects.map((r, idx) => (
          <rect key={idx} x={0} y={r.x} width={height} height={r.w} fill="#000000" />
        ))}
      </svg>
    );
  }

  return (
    <svg
      viewBox={`0 0 ${totalWidth} ${height}`}
      className="w-full h-11 mx-auto"
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      aria-label={`Barcode ${value}`}
    >
      <rect width={totalWidth} height={height} fill="#ffffff" />
      {rects.map((r, idx) => (
        <rect key={idx} x={r.x} y={0} width={r.w} height={height} fill="#000000" />
      ))}
    </svg>
  );
};

// High-contrast, low-density QR Code (encodes barcode ID directly for fast scanning)
const CrispQrCodeSvg: React.FC<{ value: string; sizePx: number }> = ({ value, sizePx }) => {
  const matrixData = useMemo(() => {
    try {
      const writer = new QRCodeWriter();
      const hints = new Map<EncodeHintType, any>();
      hints.set(EncodeHintType.MARGIN, 1);
      const cleanPayload = String(value || 'B0000000001').trim();
      const mat = writer.encode(cleanPayload, BarcodeFormat.QR_CODE, 0, 0, hints);
      const w = mat.getWidth();
      const h = mat.getHeight();
      const cells: Array<{ x: number; y: number }> = [];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (mat.get(x, y)) cells.push({ x, y });
        }
      }
      return { w, h, cells };
    } catch {
      return null;
    }
  }, [value]);

  if (!matrixData) {
    return <QrCode className="w-20 h-20 text-black mx-auto" />;
  }

  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox={`0 0 ${matrixData.w} ${matrixData.h}`}
      className="mx-auto block bg-white shrink-0"
      shapeRendering="crispEdges"
      aria-label={`QR Code ${value}`}
    >
      <rect width={matrixData.w} height={matrixData.h} fill="#ffffff" />
      {matrixData.cells.map((c, idx) => (
        <rect key={idx} x={c.x} y={c.y} width={1} height={1} fill="#000000" />
      ))}
    </svg>
  );
};

// ---------------------------------------------------------------------------
// Barcode & Call Number Normalization Helpers
// ---------------------------------------------------------------------------
function getBookBarcode(book: any): string {
  const raw = String(book?.barcode || book?.accession_no || '').trim();
  if (!raw) return String(book?.id || 'B0000000001').trim();
  return formatAccessionNo(raw) || raw;
}

function normalizeCodeKey(raw: string): string {
  return String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
}

function extractNumericBarcodeValue(raw: string): number | null {
  const cleaned = normalizeCodeKey(raw);
  if (!cleaned) return null;
  const digits = cleaned.replace(/[^0-9]/g, '');
  if (!digits) return null;
  const num = Number(digits);
  return Number.isFinite(num) ? num : null;
}

function compareBarcodeStrings(a: string, b: string): number {
  const numA = extractNumericBarcodeValue(a);
  const numB = extractNumericBarcodeValue(b);
  if (numA !== null && numB !== null && numA !== numB) {
    return numA - numB;
  }
  return normalizeCodeKey(a).localeCompare(normalizeCodeKey(b), 'en', { numeric: true });
}

function matchesSingleBarcode(book: any, targetRaw: string): boolean {
  const targetNorm = normalizeCodeKey(targetRaw);
  if (!targetNorm) return false;

  const candidates = [
    getBookBarcode(book),
    String(book?.barcode || '').trim(),
    String(book?.accession_no || '').trim(),
    String(book?.id || '').trim()
  ]
    .map(normalizeCodeKey)
    .filter(Boolean);

  if (candidates.includes(targetNorm)) return true;

  // Match formatted B0000003113 vs shorthand 3113 or B3113
  const formattedTarget = normalizeCodeKey(formatAccessionNo(targetRaw));
  if (formattedTarget && candidates.includes(formattedTarget)) return true;

  const targetNum = extractNumericBarcodeValue(targetRaw);
  if (targetNum !== null && /^[A-Z]?\d+$/.test(targetNorm)) {
    const bookCodeNum = extractNumericBarcodeValue(getBookBarcode(book));
    if (bookCodeNum !== null && bookCodeNum === targetNum) return true;
  }
  return false;
}

interface CallNumberLines {
  line1: string; // e.g., ด or 158.1 or 895.74
  line2: string; // e.g., ช553ส or จ972อจ
  line3: string; // e.g., 2569 or ม.ป.ป.
  line4: string; // optional volume e.g., ล.5
}

function parseCallNumberLines(book: any): CallNumberLines {
  const rawCall = String(book?.call_number || '').trim();
  const rawDdc = String(book?.ddc || '').trim();
  const rawSub = String(book?.call_sub || '').trim();
  const rawYear = String(book?.publication_year || '').trim();

  const tokens = rawCall
    .replace(/\s+/g, ' ')
    .split(' ')
    .map(t => t.trim())
    .filter(Boolean);

  let line1 = '';
  let line2 = '';
  let line3 = '';
  let line4 = '';

  if (tokens.length >= 1) {
    line1 = tokens[0];
    if (tokens.length >= 2) {
      // Check if token[1] is already a 4-digit year or ม.ป.ป.
      if (/^(2[456]\d{2}|19\d{2}|20\d{2}|ม\.ป\.ป\.?)$/.test(tokens[1])) {
        line2 = rawSub || '';
        line3 = tokens[1];
        if (tokens.length >= 3) line4 = tokens.slice(2).join(' ');
      } else {
        line2 = tokens[1];
        if (tokens.length >= 3) {
          line3 = tokens[2];
          if (tokens.length >= 4) {
            line4 = tokens.slice(3).join(' ');
          }
        }
      }
    }
  }

  if (!line1 && rawDdc) line1 = rawDdc;
  if (!line2 && rawSub) line2 = rawSub;

  // Fill year if missing from call_number tokens
  if (!line3) {
    if (rawYear && rawYear !== '-' && rawYear !== '0') {
      line3 = rawYear;
    } else {
      line3 = 'ม.ป.ป.';
    }
  } else if (/^(ล\.|เล่ม|ฉ\.|v\.|vol\.)/i.test(line3)) {
    // Token 3 was volume instead of year
    line4 = line4 ? `${line3} ${line4}` : line3;
    line3 = rawYear && rawYear !== '-' && rawYear !== '0' ? rawYear : 'ม.ป.ป.';
  }

  if (!line1) line1 = '000';

  return { line1, line2, line3, line4 };
}

interface ResolvedStripeColors {
  color1: string;
  hasColor2: boolean;
  color2: string;
  noColor: boolean;
  locationLabel: string;
}

function resolveStorageColorForBook(
  book: any,
  storageList: any[]
): ResolvedStripeColors {
  const rawLoc = String(book?.storage_location || book?.category || '').trim();
  const renamedLoc = STORAGE_LOCATION_RENAME_MAP[rawLoc] || rawLoc;

  const findInList = (nameToFind: string) => {
    const key = nameToFind.trim().toLowerCase();
    if (!key) return null;
    return (
      storageList.find(
        loc =>
          String(loc?.description || '').trim().toLowerCase() === key ||
          String(loc?.name || '').trim().toLowerCase() === key
      ) || null
    );
  };

  let matched = findInList(rawLoc) || findInList(renamedLoc);

  // Partial contains match (e.g. "สำหรับเด็ก (ภาษาฯ)" or "หมวด 100")
  if (!matched && renamedLoc) {
    const low = renamedLoc.toLowerCase();
    matched =
      storageList.find(loc => {
        const d = String(loc?.description || loc?.name || '').trim().toLowerCase();
        return d && (d.includes(low) || low.includes(d));
      }) || null;
  }

  // Fallback by DDC / call number prefix mapped against live storageLocations
  if (!matched) {
    const call = String(book?.call_number || book?.ddc || '').trim();
    const ddcMatch = call.match(/^(\d{3})/);
    if (ddcMatch) {
      const hundred = `${ddcMatch[1][0]}00`;
      matched =
        storageList.find(loc =>
          String(loc?.description || loc?.name || '').includes(`หมวด ${hundred}`)
        ) || null;
    } else if (/^ด(\s|$)/.test(call)) {
      matched = findInList('สำหรับเด็ก') || findInList('สำหรับเด็ก (ภาษาฯ)');
    } else if (/^(อ|Ref)(\s|$)/i.test(call)) {
      matched = findInList('อ้างอิง/Ref');
    } else if (/^น(\s|$)/.test(call)) {
      matched = findInList('นวนิยาย');
    } else if (/^ร(\s|$)/.test(call)) {
      matched = findInList('เรื่องสั้น');
    }
  }

  if (matched) {
    const noColor = Boolean(matched.noColor ?? matched.no_color ?? !matched.color1);
    const hasColor2 = Boolean(
      !noColor &&
        (matched.hasColor2 ?? matched.has_color2) &&
        matched.color2 &&
        String(matched.color2).trim().toLowerCase() !== '#ffffff'
    );
    return {
      color1: noColor ? '' : String(matched.color1 || '').trim(),
      hasColor2,
      color2: hasColor2 ? String(matched.color2 || '').trim() : '',
      noColor,
      locationLabel: String(matched.description || matched.name || renamedLoc || '-')
    };
  }

  return {
    color1: '',
    hasColor2: false,
    color2: '',
    noColor: true,
    locationLabel: renamedLoc || '-'
  };
}

function getDefaultDisplayOptionsForReport(reportId: BarcodeReportType): BarcodeDisplayOptions {
  if (reportId === 'rpt_bcd_qr_4col' || reportId === 'rpt_bcd_qr_5col') {
    return {
      showLibraryName: true,
      showBarcodeText: true,
      showTitle: true,
      showCallNumber: false,
      showStorageLocation: false
    };
  }
  if (reportId === 'rpt_bcd_callno' || reportId === 'rpt_bcd_callno_color') {
    return {
      showLibraryName: false,
      showBarcodeText: true,
      showTitle: false,
      showCallNumber: true,
      showStorageLocation: false
    };
  }
  return {
    showLibraryName: true,
    showBarcodeText: true,
    showTitle: true,
    showCallNumber: true,
    showStorageLocation: false
  };
}

function chunkArray<T>(items: T[], size: number): T[][] {
  if (size <= 0) return [items];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export const BarcodePrintStudio: React.FC<BarcodePrintStudioProps> = ({
  reportId,
  books,
  storageLocations = [],
  librarySettings,
  resolvedAccent,
  searchQuery = ''
}) => {
  // Live storage locations synced with งานดูแลระบบ -> สถานที่จัดเก็บ
  const [liveStorageLocations, setLiveStorageLocations] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_storage_locations');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return storageLocations.length > 0 ? storageLocations : DEFAULT_STORAGE_LOCATIONS;
  });

  useEffect(() => {
    if (storageLocations && storageLocations.length > 0) {
      setLiveStorageLocations(storageLocations);
    }
  }, [storageLocations]);

  useEffect(() => {
    const handleStorageUpdate = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (Array.isArray(detail) && detail.length > 0) {
        setLiveStorageLocations(detail);
        return;
      }
      try {
        const saved = localStorage.getItem('iab_sys_storage_locations');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) setLiveStorageLocations(parsed);
        }
      } catch {}
    };
    window.addEventListener('iab_storage_locations_updated', handleStorageUpdate);
    window.addEventListener('storage', handleStorageUpdate);
    return () => {
      window.removeEventListener('iab_storage_locations_updated', handleStorageUpdate);
      window.removeEventListener('storage', handleStorageUpdate);
    };
  }, []);

  // Live branches synced with งานดูแลระบบ -> สาขาห้องสมุด
  const [liveBranches, setLiveBranches] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_branches');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_BRANCHES;
  });

  useEffect(() => {
    const handleBranchesUpdate = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (Array.isArray(detail) && detail.length > 0) {
        setLiveBranches(detail);
        return;
      }
      try {
        const saved = localStorage.getItem('iab_sys_branches');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) setLiveBranches(parsed);
        }
      } catch {}
    };
    window.addEventListener('iab_branches_updated', handleBranchesUpdate);
    window.addEventListener('storage', handleBranchesUpdate);
    return () => {
      window.removeEventListener('iab_branches_updated', handleBranchesUpdate);
      window.removeEventListener('storage', handleBranchesUpdate);
    };
  }, []);

  // Book selection modes
  const [selectionMode, setSelectionMode] = useState<SelectionMode>('manual');
  const [selectedBookIds, setSelectedBookIds] = useState<string[]>([]);
  const [manualStorageFilter, setManualStorageFilter] = useState<string>('');
  const [manualSearch, setManualSearch] = useState<string>('');

  // Mode 2: Range (from barcode to barcode)
  const [rangeStart, setRangeStart] = useState<string>('');
  const [rangeEnd, setRangeEnd] = useState<string>('');

  // Mode 3: Non-contiguous custom list (one barcode per line)
  const [customBarcodeLines, setCustomBarcodeLines] = useState<string>('');

  // Label display options & print settings
  const DEFAULT_BARCODE_HEADER_LABEL = 'โรงเรียนอิบนูอัฟฟานบูรณวิทย์';
  const [showDisplayConfig, setShowDisplayConfig] = useState<boolean>(false);
  const [displayOptions, setDisplayOptions] = useState<BarcodeDisplayOptions>(() =>
    getDefaultDisplayOptionsForReport(reportId)
  );
  const [labelCopies, setLabelCopies] = useState<number>(1);
  const [startPosition, setStartPosition] = useState<number>(1);
  const [showSlotPicker, setShowSlotPicker] = useState<boolean>(false);
  const [qrScale, setQrScale] = useState<'large' | 'xlarge'>('large');
  const [customHeaderLabel, setCustomHeaderLabel] = useState<string>(DEFAULT_BARCODE_HEADER_LABEL);

  // Update sensible defaults whenever switching sub-report type (QR 4col / 5col / CallNo / Color Stripe)
  useEffect(() => {
    setDisplayOptions(getDefaultDisplayOptionsForReport(reportId));
  }, [reportId]);

  // Sorted books by barcode ascending for intuitive range & browsing
  const sortedBooks = useMemo(() => {
    return [...books].sort((a, b) => compareBarcodeStrings(getBookBarcode(a), getBookBarcode(b)));
  }, [books]);

  // Pre-select first 20 / 36 books once books arrive so preview is immediately rich & helpful
  useEffect(() => {
    if (sortedBooks.length > 0 && selectedBookIds.length === 0) {
      const initialCount =
        reportId === 'rpt_bcd_callno' || reportId === 'rpt_bcd_callno_color' ? 36 : 20;
      setSelectedBookIds(sortedBooks.slice(0, initialCount).map(b => String(b.id)));
    }
  }, [sortedBooks]);

  // Quick range hints
  const firstBarcodeHint = sortedBooks.length > 0 ? getBookBarcode(sortedBooks[0]) : 'B0000003100';
  const lastBarcodeHint =
    sortedBooks.length > 0
      ? getBookBarcode(sortedBooks[Math.min(sortedBooks.length - 1, 35)])
      : 'B0000003135';

  // Unique storage location labels present in catalog for filter dropdown
  const availableLocations = useMemo(() => {
    const set = new Set<string>();
    for (const b of books) {
      const loc = String(b.storage_location || b.category || '').trim();
      if (loc) set.add(STORAGE_LOCATION_RENAME_MAP[loc] || loc);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [books]);

  // Manual list filtering
  const manualFilteredBooks = useMemo(() => {
    const q = (manualSearch || searchQuery).trim().toLowerCase();
    return sortedBooks.filter(b => {
      if (manualStorageFilter) {
        const rawLoc = String(b.storage_location || b.category || '').trim();
        const normLoc = STORAGE_LOCATION_RENAME_MAP[rawLoc] || rawLoc;
        if (normLoc !== manualStorageFilter && rawLoc !== manualStorageFilter) return false;
      }
      if (!q) return true;
      return (
        String(b.title || '').toLowerCase().includes(q) ||
        getBookBarcode(b).toLowerCase().includes(q) ||
        String(b.accession_no || '').toLowerCase().includes(q) ||
        String(b.barcode || '').toLowerCase().includes(q) ||
        String(b.call_number || '').toLowerCase().includes(q) ||
        String(b.storage_location || b.category || '').toLowerCase().includes(q)
      );
    });
  }, [sortedBooks, manualStorageFilter, manualSearch, searchQuery]);

  // Range mode matched books
  const rangeMatchedBooks = useMemo(() => {
    const startTrim = rangeStart.trim();
    const endTrim = rangeEnd.trim();
    if (!startTrim && !endTrim) return [];

    return sortedBooks.filter(b => {
      const code = getBookBarcode(b);
      if (startTrim && compareBarcodeStrings(code, startTrim) < 0) return false;
      if (endTrim && compareBarcodeStrings(code, endTrim) > 0) return false;
      return true;
    });
  }, [sortedBooks, rangeStart, rangeEnd]);

  // Custom list (non-contiguous, one barcode per line) matched & unmatched
  const customListResult = useMemo(() => {
    const lines = customBarcodeLines
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);

    const matched: any[] = [];
    const unmatched: string[] = [];

    for (const line of lines) {
      const found = books.find(b => matchesSingleBarcode(b, line));
      if (found) {
        matched.push(found);
      } else {
        unmatched.push(line);
      }
    }
    return { lines, matched, unmatched };
  }, [customBarcodeLines, books]);

  // Active books resolved from whichever selection mode is active
  const activeBooksForPrint = useMemo(() => {
    if (selectionMode === 'range') return rangeMatchedBooks;
    if (selectionMode === 'custom_list') return customListResult.matched;
    const selectedSet = new Set(selectedBookIds);
    return sortedBooks.filter(b => selectedSet.has(String(b.id)));
  }, [selectionMode, rangeMatchedBooks, customListResult.matched, sortedBooks, selectedBookIds]);

  const expandedLabels = useMemo(
    () =>
      activeBooksForPrint.flatMap(book =>
        Array.from({ length: Math.max(1, labelCopies) }, (_, copyIdx) => ({ book, copyIdx }))
      ),
    [activeBooksForPrint, labelCopies]
  );

  // Per-format A4 Portrait pagination specs
  const sheetConfig = useMemo(() => {
    switch (reportId) {
      case 'rpt_bcd_qr_4col':
        return { cols: 4, rows: 5, perPage: 20, labelDesc: '4 คอลัมน์ × 5 แถว (20 ดวง / แผ่น A4 แนวตั้ง)' };
      case 'rpt_bcd_qr_5col':
        return { cols: 5, rows: 6, perPage: 30, labelDesc: '5 คอลัมน์ × 6 แถว (30 ดวง / แผ่น A4 แนวตั้ง)' };
      case 'rpt_bcd_callno_color':
        return {
          cols: 6,
          rows: 6,
          perPage: 36,
          labelDesc: '6 คอลัมน์ × 6 แถว · กว้าง 3.3 ซม. ยาว 5 ซม. แถบสี 1.5 ซม. (36 ดวง / แผ่น A4 แนวตั้ง)'
        };
      case 'rpt_bcd_callno':
        return { cols: 6, rows: 7, perPage: 42, labelDesc: '6 คอลัมน์ × 7 แถว (42 ดวง / แผ่น A4 แนวตั้ง)' };
      case 'rpt_bcd_vertical':
        return { cols: 5, rows: 5, perPage: 25, labelDesc: '5 คอลัมน์ × 5 แถว (25 ดวง / แผ่น A4 แนวตั้ง)' };
      case 'rpt_bcd_horizontal':
      default:
        return { cols: 3, rows: 8, perPage: 24, labelDesc: '3 คอลัมน์ × 8 แถว (24 ดวง / แผ่น A4 แนวตั้ง)' };
    }
  }, [reportId]);

  // Clamp startPosition cleanly if user switches to a template with fewer slots per page
  const effectiveStartPosition = Math.max(1, Math.min(sheetConfig.perPage, startPosition));
  const blankOffsetCount = effectiveStartPosition - 1;
  const remainingFirstPageSlots = sheetConfig.perPage - blankOffsetCount;

  useEffect(() => {
    if (startPosition > sheetConfig.perPage) {
      setStartPosition(sheetConfig.perPage);
    }
  }, [sheetConfig.perPage, startPosition]);

  type PrintSlotItem =
    | { isBlank: true; slotNumber: number }
    | { isBlank: false; book: any; copyIdx: number };

  const pages = useMemo(() => {
    if (expandedLabels.length === 0) return [] as PrintSlotItem[][];
    const blanks: PrintSlotItem[] = Array.from({ length: blankOffsetCount }, (_, idx) => ({
      isBlank: true as const,
      slotNumber: idx + 1
    }));
    const realItems: PrintSlotItem[] = expandedLabels.map(item => ({
      isBlank: false as const,
      book: item.book,
      copyIdx: item.copyIdx
    }));
    return chunkArray<PrintSlotItem>([...blanks, ...realItems], sheetConfig.perPage);
  }, [expandedLabels, blankOffsetCount, sheetConfig.perPage]);

  // Smart collapsed borders so blank slots print completely clean (zero ink) while real stickers always have all 4 sides
  const getRealStickerBorderClass = (
    pageIdx: number,
    cellIdx: number,
    cols: number,
    borderColor: string
  ) => {
    const row = Math.floor(cellIdx / cols);
    const col = cellIdx % cols;
    const topIsBlank = pageIdx === 0 && cellIdx - cols < blankOffsetCount;
    const leftIsBlank = pageIdx === 0 && cellIdx - 1 < blankOffsetCount;
    const needTop = row === 0 || topIsBlank;
    const needLeft = col === 0 || leftIsBlank;
    return `border-r border-b ${needTop ? 'border-t' : ''} ${needLeft ? 'border-l' : ''} ${borderColor}`;
  };

  const toggleDisplayField = (key: keyof BarcodeDisplayOptions) => {
    setDisplayOptions(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const qrSizePx = useMemo(() => {
    if (reportId === 'rpt_bcd_qr_5col') {
      return qrScale === 'xlarge' ? 104 : 92;
    }
    return qrScale === 'xlarge' ? 132 : 116;
  }, [reportId, qrScale]);

  const branchHeaderNames = useMemo(() => {
    const seen = new Set<string>([DEFAULT_BARCODE_HEADER_LABEL]);
    const list: string[] = [];
    for (const b of liveBranches) {
      const name = String(b?.description || b?.name || '').trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        list.push(name);
      }
    }
    return list;
  }, [liveBranches]);

  const extraSettingsHeaderNames = useMemo(() => {
    const seen = new Set<string>([DEFAULT_BARCODE_HEADER_LABEL, ...branchHeaderNames]);
    const list: string[] = [];
    for (const candidate of [librarySettings.institutionName, librarySettings.libraryNameTh]) {
      const val = String(candidate || '').trim();
      if (val && !seen.has(val)) {
        seen.add(val);
        list.push(val);
      }
    }
    return list;
  }, [librarySettings.institutionName, librarySettings.libraryNameTh, branchHeaderNames]);

  const headerPresetOptions = useMemo(
    () => [DEFAULT_BARCODE_HEADER_LABEL, ...branchHeaderNames, ...extraSettingsHeaderNames],
    [branchHeaderNames, extraSettingsHeaderNames]
  );

  const headerDisplayText = customHeaderLabel.trim() || DEFAULT_BARCODE_HEADER_LABEL;

  const isQrMode = reportId === 'rpt_bcd_qr_4col' || reportId === 'rpt_bcd_qr_5col';
  const isCallNoColor = reportId === 'rpt_bcd_callno_color';
  const isCallNoPlain = reportId === 'rpt_bcd_callno';

  return (
    <div className="space-y-5">
      {/* Dedicated A4 Portrait Print Rules */}
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: ${isCallNoColor ? '0mm 5mm' : '6mm'};
          }
          body {
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .a4-print-sheet {
            width: ${isCallNoColor ? '200mm' : '100%'} !important;
            max-width: none !important;
            min-height: auto !important;
            margin: 0 auto !important;
            padding: 0 !important;
            box-shadow: none !important;
            border: none !important;
            page-break-after: always;
            break-after: page;
          }
          .a4-print-sheet:last-child {
            page-break-after: auto;
            break-after: auto;
          }
          .sticker-color-bar {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>

      {/* CONTROL PANEL (Hidden when printing) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-5 print:hidden">
        {/* Top Row: Selection Mode Dropdown + Display Settings Toggle + Print Action */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
              <span className="shrink-0">รูปแบบการเลือกข้อมูล:</span>
              <select
                value={selectionMode}
                onChange={e => setSelectionMode(e.target.value as SelectionMode)}
                className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 hover:bg-white dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500 cursor-pointer min-w-[235px]"
              >
                <option value="manual">เลือกจากรายการหนังสือ</option>
                <option value="range">เลือกตามช่วงรหัสบาร์โค้ด (ตั้งแต่–ถึง)</option>
                <option value="custom_list">เลือกรหัสไม่ต่อเนื่อง (บรรทัดละรายการ)</option>
              </select>
            </label>

            <button
              type="button"
              onClick={() => setShowDisplayConfig(prev => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                showDisplayConfig
                  ? 'bg-slate-900 dark:bg-slate-700 text-white border-slate-900'
                  : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={
                showDisplayConfig
                  ? 'ซ่อนการกำหนดข้อมูลที่แสดงบนป้ายบาร์โค๊ด / สติ๊กเกอร์'
                  : 'แสดงการกำหนดข้อมูลที่แสดงบนป้ายบาร์โค๊ด / สติ๊กเกอร์'
              }
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>กำหนดข้อมูลบนป้าย</span>
              {showDisplayConfig ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Start Position (Reuse partially used A4 sticker sheets) */}
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-3 py-1.5 rounded-xl">
              <span>เริ่มพิมพ์ที่ดวงที่:</span>
              <input
                type="number"
                min={1}
                max={sheetConfig.perPage}
                value={effectiveStartPosition}
                onChange={e =>
                  setStartPosition(
                    Math.max(1, Math.min(sheetConfig.perPage, Number(e.target.value) || 1))
                  )
                }
                className="w-14 px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-md text-center tabular-nums font-bold text-slate-900 dark:text-slate-100"
              />
              <span className="text-[11px] text-slate-500 dark:text-slate-400">/ {sheetConfig.perPage}</span>
              <button
                type="button"
                onClick={() => setShowSlotPicker(prev => !prev)}
                className={`ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold transition cursor-pointer ${
                  showSlotPicker
                    ? 'bg-slate-900 dark:bg-slate-700 text-white border-slate-900'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title="คลิกเลือกตำแหน่งดวงเริ่มต้นบนผังกระดาษ A4"
              >
                <Grid2x2 className="w-3 h-3" />
                <span>ผังตำแหน่ง</span>
              </button>
              {effectiveStartPosition > 1 && (
                <button
                  type="button"
                  onClick={() => setStartPosition(1)}
                  className="p-1 rounded-md text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-white dark:hover:bg-slate-800 transition cursor-pointer"
                  title="รีเซ็ตกลับไปเริ่มดวงที่ 1"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              )}
            </div>

            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 px-3 py-1.5 rounded-xl">
              <span>จำนวนดวง/เล่ม:</span>
              <input
                type="number"
                min={1}
                max={12}
                value={labelCopies}
                onChange={e => setLabelCopies(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
                className="w-12 px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md text-center tabular-nums font-bold"
              />
            </label>

            <button
              type="button"
              disabled={expandedLabels.length === 0}
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-40 transition hover:opacity-95"
              style={{ backgroundColor: resolvedAccent }}
            >
              <Printer className="w-4 h-4" />
              <span>
                สั่งพิมพ์ A4 แนวตั้ง ({expandedLabels.length} ดวง · {pages.length} แผ่น)
              </span>
            </button>
          </div>
        </div>

        {/* INTERACTIVE VISUAL A4 START-POSITION SLOT PICKER */}
        {showSlotPicker && (
          <div className="bg-amber-50/40 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  เลือกตำแหน่งดวงเริ่มต้นบนกระดาษ A4 แผ่นแรก (กรณีใช้กระดาษสติ๊กเกอร์ที่ยังเหลือพื้นที่)
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                  คลิกที่หมายเลขช่องที่ต้องการเริ่มพิมพ์ — ช่องก่อนหน้า (1–{Math.max(0, effectiveStartPosition - 1)}) จะถูกเว้นว่างอัตโนมัติไม่พิมพ์ทับ
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-semibold">
                <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                  <span className="w-3 h-3 rounded-xs bg-slate-200 dark:bg-slate-700 border border-dashed border-slate-400 inline-block" />
                  เว้นว่าง (ใช้แล้ว)
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-900 dark:text-slate-100">
                  <span
                    className="w-3 h-3 rounded-xs inline-block"
                    style={{ backgroundColor: resolvedAccent }}
                  />
                  ดวงเริ่มต้น (ดวงที่ {effectiveStartPosition})
                </span>
                <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                  <span className="w-3 h-3 rounded-xs bg-emerald-100 dark:bg-emerald-900/45 border border-emerald-400 inline-block" />
                  พื้นที่พิมพ์ต่อ ({remainingFirstPageSlots} ช่อง)
                </span>
              </div>
            </div>

            <div
              className="grid gap-1.5 max-w-2xl"
              style={{ gridTemplateColumns: `repeat(${sheetConfig.cols}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: sheetConfig.perPage }, (_, idx) => {
                const slotNo = idx + 1;
                const isSkipped = slotNo < effectiveStartPosition;
                const isStart = slotNo === effectiveStartPosition;
                const willPrintOnFirstPage =
                  slotNo >= effectiveStartPosition &&
                  slotNo < effectiveStartPosition + expandedLabels.length;

                return (
                  <button
                    key={slotNo}
                    type="button"
                    onClick={() => setStartPosition(slotNo)}
                    className={`py-2 px-1 rounded-lg text-xs font-mono font-bold border transition cursor-pointer ${
                      isStart
                        ? 'text-white shadow-xs'
                        : isSkipped
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 border-dashed border-slate-300 dark:border-slate-600 hover:bg-slate-200/70 dark:hover:bg-slate-700/80'
                          : willPrintOnFirstPage
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/80 hover:bg-emerald-100 dark:hover:bg-emerald-900/45'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/80 hover:border-slate-400'
                    }`}
                    style={
                      isStart
                        ? { backgroundColor: resolvedAccent, borderColor: resolvedAccent }
                        : undefined
                    }
                    title={`เริ่มพิมพ์ตั้งแต่ดวงที่ ${slotNo}`}
                  >
                    {slotNo}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Display Fields Customization Bar (Hidden by default, toggleable) */}
        {showDisplayConfig && (
          <div className="bg-slate-50/80 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                <SlidersHorizontal className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <span>กำหนดข้อมูลที่แสดงบนป้ายบาร์โค๊ด / สติ๊กเกอร์</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  รูปแบบหน้ากระดาษ: A4 แนวตั้ง · {sheetConfig.labelDesc}
                </span>
                <button
                  type="button"
                  onClick={() => setShowDisplayConfig(false)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  <EyeOff className="w-3 h-3" />
                  <span>ซ่อน</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { key: 'showLibraryName', label: 'ชื่อห้องสมุด / สถาบัน' },
                  { key: 'showBarcodeText', label: 'รหัสบาร์โค้ด / เลขทะเบียน' },
                  { key: 'showTitle', label: 'ชื่อหนังสือ' },
                  { key: 'showCallNumber', label: 'เลขเรียกหนังสือ' },
                  { key: 'showStorageLocation', label: 'สถานที่จัดเก็บ' }
                ] as Array<{ key: keyof BarcodeDisplayOptions; label: string }>
              ).map(opt => {
                const active = displayOptions[opt.key];
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => toggleDisplayField(opt.key)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                      active
                        ? 'bg-slate-900 dark:bg-slate-700 text-white border-slate-900'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                        active ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-white' : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {active && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {displayOptions.showLibraryName && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                  <span className="font-semibold shrink-0">ข้อความหัวป้าย:</span>
                  <select
                    value={
                      headerPresetOptions.includes(customHeaderLabel)
                        ? customHeaderLabel
                        : '__custom__'
                    }
                    onChange={e => {
                      if (e.target.value !== '__custom__') {
                        setCustomHeaderLabel(e.target.value);
                      }
                    }}
                    className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500 cursor-pointer"
                  >
                    <option value={DEFAULT_BARCODE_HEADER_LABEL}>
                      {DEFAULT_BARCODE_HEADER_LABEL} (ค่าเริ่มต้น)
                    </option>
                    {branchHeaderNames.map(branchName => (
                      <option key={branchName} value={branchName}>
                        สาขา: {branchName}
                      </option>
                    ))}
                    {extraSettingsHeaderNames.map(extraName => (
                      <option key={extraName} value={extraName}>
                        {extraName}
                      </option>
                    ))}
                    {!headerPresetOptions.includes(customHeaderLabel) && (
                      <option value="__custom__">กำหนดเอง</option>
                    )}
                  </select>
                  <input
                    type="text"
                    value={customHeaderLabel}
                    onChange={e => setCustomHeaderLabel(e.target.value)}
                    placeholder="ชื่อโรงเรียน / สาขา / ห้องสมุด..."
                    className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-xs w-60 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              )}

              {isQrMode && (
                <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                  <span className="font-semibold">ขนาด QR Code:</span>
                  <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-600 overflow-hidden bg-white dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => setQrScale('large')}
                      className={`px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                        qrScale === 'large'
                          ? 'bg-slate-900 dark:bg-slate-700 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      ใหญ่ (สแกนง่าย)
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrScale('xlarge')}
                      className={`px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                        qrScale === 'xlarge'
                          ? 'bg-slate-900 dark:bg-slate-700 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      ใหญ่พิเศษ
                    </button>
                  </div>
                </div>
              )}

              {isCallNoColor && (
                <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 px-3 py-1.5 rounded-lg">
                  ดึงแถบสีอัตโนมัติจากการตั้งค่า{' '}
                  <strong className="text-slate-900 dark:text-slate-100">งานดูแลระบบ → สถานที่จัดเก็บ</strong> (
                  {liveStorageLocations.length} รายการ)
                </div>
              )}
            </div>
          </div>
        )}

        {/* MODE 1: MANUAL BOOK CHECKBOX LIST */}
        {selectionMode === 'manual' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={manualSearch}
                  onChange={e => setManualSearch(e.target.value)}
                  placeholder="ค้นหาบาร์โค้ด, ชื่อเรื่อง, เลขเรียก..."
                  className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-xs w-60 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-amber-500"
                />
                <div className="flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    value={manualStorageFilter}
                    onChange={e => setManualStorageFilter(e.target.value)}
                    className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="">ทุกสถานที่จัดเก็บ ({availableLocations.length})</option>
                    {availableLocations.map(loc => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {effectiveStartPosition > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedBookIds(
                        manualFilteredBooks.slice(0, remainingFirstPageSlots).map(b => String(b.id))
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/45 text-xs font-bold text-amber-900 dark:text-amber-200 cursor-pointer"
                  >
                    เลือกพอดีช่องที่เหลือ ({remainingFirstPageSlots} เล่ม)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setSelectedBookIds(manualFilteredBooks.slice(0, sheetConfig.perPage).map(b => String(b.id)))
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  เลือก 1 แผ่น A4 ({sheetConfig.perPage} เล่ม)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedBookIds(manualFilteredBooks.slice(0, 100).map(b => String(b.id)))
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  เลือก 100 เล่มแรก
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBookIds([])}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-300 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  ล้างที่เลือก ({selectedBookIds.length})
                </button>
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto border border-slate-200 dark:border-slate-700/80 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
              {manualFilteredBooks.slice(0, 120).map(b => {
                const bid = String(b.id);
                const checked = selectedBookIds.includes(bid);
                const colorMeta = resolveStorageColorForBook(b, liveStorageLocations);
                return (
                  <label
                    key={bid}
                    className={`flex items-center justify-between gap-3 px-3.5 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer text-xs ${
                      checked ? 'bg-amber-50/40 dark:bg-amber-950/40' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={e => {
                          setSelectedBookIds(prev =>
                            e.target.checked ? [...prev, bid] : prev.filter(id => id !== bid)
                          );
                        }}
                        className="rounded border-slate-300 dark:border-slate-600"
                      />
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-100 shrink-0">
                        {getBookBarcode(b)}
                      </span>
                      <span className="font-medium text-slate-900 dark:text-slate-100 truncate">{b.title}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {!colorMeta.noColor && (
                        <span className="inline-flex flex-col w-4 h-3 rounded-xs overflow-hidden border border-slate-300 dark:border-slate-600 shrink-0">
                          <span className="flex-1" style={{ backgroundColor: colorMeta.color1 }} />
                          {colorMeta.hasColor2 && (
                            <span className="flex-1" style={{ backgroundColor: colorMeta.color2 }} />
                          )}
                        </span>
                      )}
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {b.call_number || '-'} · {colorMeta.locationLabel}
                      </span>
                    </div>
                  </label>
                );
              })}
              {manualFilteredBooks.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  ไม่พบรายการหนังสือตามเงื่อนไขที่ค้นหา
                </div>
              )}
            </div>
          </div>
        )}

        {/* MODE 2: BARCODE RANGE SELECTION */}
        {selectionMode === 'range' && (
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-4 space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                  รหัสบาร์โค้ดเริ่มต้น (ตั้งแต่รหัส)
                </label>
                <input
                  type="text"
                  value={rangeStart}
                  onChange={e => setRangeStart(e.target.value)}
                  placeholder={`เช่น ${firstBarcodeHint}`}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl text-sm font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div className="lg:col-span-4 space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                  รหัสบาร์โค้ดสิ้นสุด (ถึงรหัส)
                </label>
                <input
                  type="text"
                  value={rangeEnd}
                  onChange={e => setRangeEnd(e.target.value)}
                  placeholder={`เช่น ${lastBarcodeHint}`}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl text-sm font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div className="lg:col-span-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRangeStart(firstBarcodeHint);
                    setRangeEnd(lastBarcodeHint);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  เติมช่วงตัวอย่าง ({firstBarcodeHint} – {lastBarcodeHint})
                </button>
                {(rangeStart || rangeEnd) && (
                  <button
                    type="button"
                    onClick={() => {
                      setRangeStart('');
                      setRangeEnd('');
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-300 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    ล้างช่วง
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 pt-1">
              <span>
                รองรับการกรอกรหัสเต็ม (เช่น <span className="font-mono font-bold">B0000003100</span>) หรือเฉพาะตัวเลข (เช่น <span className="font-mono font-bold">3100</span>)
              </span>
              <span className="font-bold text-slate-900 dark:text-slate-100">
                พบหนังสือในช่วงนี้: <span className="text-emerald-700 dark:text-emerald-300">{rangeMatchedBooks.length.toLocaleString()} รายการ</span>
              </span>
            </div>
          </div>
        )}

        {/* MODE 3: NON-CONTIGUOUS CUSTOM BARCODE LIST (ONE PER LINE) */}
        {selectionMode === 'custom_list' && (
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                ป้อนรหัสบาร์โค้ดที่ไม่ต่อเนื่องกัน (บรรทัดละ 1 รายการ หรือใช้เครื่องยิงบาร์โค้ดยิงต่อเนื่อง)
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const sample = sortedBooks
                      .slice(0, 6)
                      .map(b => getBookBarcode(b))
                      .join('\n');
                    setCustomBarcodeLines(sample);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  ใส่ตัวอย่าง 6 รหัส
                </button>
                {customBarcodeLines && (
                  <button
                    type="button"
                    onClick={() => setCustomBarcodeLines('')}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-300 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    ล้างรายการ
                  </button>
                )}
              </div>
            </div>

            <textarea
              rows={5}
              value={customBarcodeLines}
              onChange={e => setCustomBarcodeLines(e.target.value)}
              placeholder={`B0000003100\nB0000003113\nB0000003118\nB0000003126`}
              className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl text-sm font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-500"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  ป้อนทั้งหมด {customListResult.lines.length} บรรทัด
                </span>
                <span className="font-bold text-emerald-700 dark:text-emerald-300">
                  พบในฐานข้อมูล {customListResult.matched.length} รายการ
                </span>
                {customListResult.unmatched.length > 0 && (
                  <span className="font-bold text-rose-600 dark:text-rose-400">
                    ไม่พบในระบบ {customListResult.unmatched.length} รหัส:{' '}
                    <span className="font-mono font-normal">
                      {customListResult.unmatched.slice(0, 6).join(', ')}
                      {customListResult.unmatched.length > 6 ? ' ...' : ''}
                    </span>
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                พิมพ์เรียงตามลำดับบรรทัดที่ป้อนทุกประการ
              </span>
            </div>
          </div>
        )}
      </div>

      {/* PRINTABLE A4 PORTRAIT SHEETS PREVIEW & OUTPUT */}
      {expandedLabels.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-12 text-center space-y-2 print:hidden">
          <Barcode className="w-10 h-10 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-slate-700 dark:text-slate-200">ยังไม่มีรายการสำหรับพิมพ์สติกเกอร์</div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            กรุณาเลือกหนังสือจากรายการด้านบน หรือระบุช่วงรหัสบาร์โค้ด / ป้อนรหัสบาร์โค้ดบรรทัดละรายการ
          </p>
        </div>
      ) : (
        <div className="space-y-6 overflow-x-auto pb-4 print:overflow-visible print:pb-0 print:space-y-0">
          {pages.map((pageItems, pageIdx) => {
            const realCountOnPage = pageItems.filter(slot => !slot.isBlank).length;
            const blankCountOnPage = pageItems.length - realCountOnPage;

            return (
              <div key={pageIdx} className="space-y-2 print:space-y-0">
                <div className="flex flex-wrap items-center justify-between gap-2 max-w-[210mm] mx-auto px-1 text-xs text-slate-500 dark:text-slate-400 print:hidden">
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    ตัวอย่างกระดาษ A4 แนวตั้ง — แผ่นที่ {pageIdx + 1} / {pages.length}
                    {pageIdx === 0 && blankCountOnPage > 0 && (
                      <span className="ml-2 text-amber-700 dark:text-amber-300 font-semibold">
                        (เว้นว่างดวงที่ 1–{blankCountOnPage} · เริ่มพิมพ์ที่ดวงที่ {effectiveStartPosition})
                      </span>
                    )}
                  </span>
                  <span>
                    พิมพ์จริง {realCountOnPage} ดวง ({sheetConfig.labelDesc})
                  </span>
                </div>

                {/* A4 Portrait Paper Container (210mm × 297mm) */}
                <div
                  className="a4-print-sheet bg-white mx-auto border border-slate-300 shadow-md print:border-0 print:shadow-none"
                  style={{
                    width: '210mm',
                    minHeight: isCallNoColor ? '310mm' : '285mm',
                    padding: '5mm',
                    boxSizing: 'border-box'
                  }}
                >
                  {/* =========================================================
                      TEMPLATE A: พิมพ์เลขเรียกหนังสือ (แถบสี) — กว้าง 3.3 ซม. × ยาว 5 ซม. (แถบสี 1.5 ซม.)
                     ========================================================= */}
                  {isCallNoColor && (
                    <div
                      className="grid mx-auto"
                      style={{
                        width: '200mm',
                        gridTemplateColumns: 'repeat(6, minmax(0, 1fr))'
                      }}
                    >
                      {pageItems.map((slot, idx) => {
                        if (slot.isBlank) {
                          return (
                            <div
                              key={`blank_${pageIdx}_${slot.slotNumber}`}
                              className="border border-dashed border-slate-200 bg-slate-50/60 flex flex-col items-center justify-center text-center select-none print:border-0 print:bg-transparent"
                              style={{ height: '50mm', boxSizing: 'border-box' }}
                            >
                              <span className="text-[10px] font-mono text-slate-400 print:hidden">
                                เว้นว่าง #{slot.slotNumber}
                              </span>
                            </div>
                          );
                        }

                        const { book, copyIdx } = slot;
                        const code = getBookBarcode(book);
                        const callLines = parseCallNumberLines(book);
                        const stripe = resolveStorageColorForBook(book, liveStorageLocations);

                        return (
                          <div
                            key={`${book.id}_${copyIdx}_${idx}`}
                            className={`${getRealStickerBorderClass(pageIdx, idx, 6, 'border-slate-800')} bg-white flex flex-col justify-between overflow-hidden break-inside-avoid`}
                            style={{ height: '50mm', boxSizing: 'border-box' }}
                          >
                            {/* Top White Area: Call Number (1cm from left edge, 0.5cm from top edge) + Barcode (bottom-right) */}
                            <div
                              className="flex-1 flex flex-col justify-between min-h-0"
                              style={{
                                paddingTop: '5mm',
                                paddingLeft: '10mm',
                                paddingRight: '2.5mm',
                                paddingBottom: '1.5mm',
                                boxSizing: 'border-box'
                              }}
                            >
                              <div className="text-left space-y-0.5 min-h-0">
                                {displayOptions.showLibraryName && (
                                  <div className="text-[8.5px] font-semibold text-slate-600 truncate mb-0.5">
                                    {headerDisplayText}
                                  </div>
                                )}
                                {displayOptions.showCallNumber && (
                                  <div className="text-[12.5px] leading-[1.28] font-medium text-black">
                                    <div className="truncate">{callLines.line1}</div>
                                    {callLines.line2 && <div className="truncate">{callLines.line2}</div>}
                                    {callLines.line3 && <div className="truncate">{callLines.line3}</div>}
                                    {callLines.line4 && <div className="truncate">{callLines.line4}</div>}
                                  </div>
                                )}
                                {displayOptions.showTitle && (
                                  <div className="text-[9px] text-slate-700 line-clamp-1 pt-0.5">
                                    {book.title}
                                  </div>
                                )}
                                {displayOptions.showStorageLocation && (
                                  <div className="text-[8.5px] text-slate-600 truncate">
                                    {stripe.locationLabel}
                                  </div>
                                )}
                              </div>

                              {displayOptions.showBarcodeText && (
                                <div className="text-right text-[9.5px] font-normal text-black tracking-tight leading-none pt-1">
                                  {code}
                                </div>
                              )}
                            </div>

                            {/* Bottom 2-Tier Color Band: Total 1.5 cm (15mm) split equally = 7.5mm per color */}
                            <div className="w-full shrink-0" style={{ height: '15mm' }}>
                              <div
                                className="sticker-color-bar w-full"
                                style={{
                                  height: '7.5mm',
                                  backgroundColor: !stripe.noColor && stripe.color1 ? stripe.color1 : '#ffffff',
                                  borderTop: stripe.noColor || !stripe.color1 ? '1px solid #e2e8f0' : 'none',
                                  boxSizing: 'border-box'
                                }}
                              />
                              <div
                                className="sticker-color-bar w-full"
                                style={{
                                  height: '7.5mm',
                                  backgroundColor:
                                    !stripe.noColor && stripe.hasColor2 && stripe.color2
                                      ? stripe.color2
                                      : '#ffffff',
                                  borderTop:
                                    !stripe.noColor && stripe.hasColor2 && stripe.color2
                                      ? 'none'
                                      : '1px solid #cbd5e1',
                                  boxSizing: 'border-box'
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* =========================================================
                      TEMPLATE B: พิมพ์เลขเรียกหนังสือ (ไม่มีแถบสี) — ตรงตามภาพ 3
                     ========================================================= */}
                  {isCallNoPlain && (
                    <div
                      className="grid w-full"
                      style={{ gridTemplateColumns: 'repeat(6, minmax(0, 1fr))' }}
                    >
                      {pageItems.map((slot, idx) => {
                        if (slot.isBlank) {
                          return (
                            <div
                              key={`blank_${pageIdx}_${slot.slotNumber}`}
                              className="border border-dashed border-slate-200 bg-slate-50/60 flex flex-col items-center justify-center text-center select-none print:border-0 print:bg-transparent"
                              style={{ height: '38.5mm', boxSizing: 'border-box' }}
                            >
                              <span className="text-[10px] font-mono text-slate-400 print:hidden">
                                เว้นว่าง #{slot.slotNumber}
                              </span>
                            </div>
                          );
                        }

                        const { book, copyIdx } = slot;
                        const code = getBookBarcode(book);
                        const callLines = parseCallNumberLines(book);
                        const stripe = resolveStorageColorForBook(book, liveStorageLocations);
                        const line3WithVol =
                          callLines.line4 && callLines.line3
                            ? `${callLines.line3} ${callLines.line4}`
                            : callLines.line3 || callLines.line4;

                        return (
                          <div
                            key={`${book.id}_${copyIdx}_${idx}`}
                            className={`${getRealStickerBorderClass(pageIdx, idx, 6, 'border-slate-800')} bg-white flex flex-col justify-between overflow-hidden break-inside-avoid`}
                            style={{
                              height: '38.5mm',
                              paddingTop: '5mm',
                              paddingLeft: '10mm',
                              paddingRight: '2.5mm',
                              paddingBottom: '2mm',
                              boxSizing: 'border-box'
                            }}
                          >
                            <div className="text-left space-y-0.5 min-h-0">
                              {displayOptions.showLibraryName && (
                                <div className="text-[8.5px] font-semibold text-slate-600 truncate mb-0.5">
                                  {headerDisplayText}
                                </div>
                              )}
                              {displayOptions.showCallNumber && (
                                <div className="text-[12.5px] leading-[1.32] font-medium text-black">
                                  <div className="truncate">{callLines.line1}</div>
                                  {callLines.line2 && <div className="truncate">{callLines.line2}</div>}
                                  {line3WithVol && <div className="truncate">{line3WithVol}</div>}
                                </div>
                              )}
                              {displayOptions.showTitle && (
                                <div className="text-[9px] text-slate-700 line-clamp-2 pt-0.5">
                                  {book.title}
                                </div>
                              )}
                              {displayOptions.showStorageLocation && (
                                <div className="text-[8.5px] text-slate-600 truncate">
                                  {stripe.locationLabel}
                                </div>
                              )}
                            </div>

                            {displayOptions.showBarcodeText && (
                              <div className="text-left text-[10px] font-normal text-black tracking-tight leading-none pt-1">
                                {code}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* =========================================================
                      TEMPLATE C: พิมพ์ QRcode 4col. & 5col. — ตรงตามภาพ 4 (QR ใหญ่เด่น สแกนง่าย)
                     ========================================================= */}
                  {isQrMode && (
                    <div
                      className="grid w-full"
                      style={{
                        gridTemplateColumns: `repeat(${sheetConfig.cols}, minmax(0, 1fr))`
                      }}
                    >
                      {pageItems.map((slot, idx) => {
                        const cellHeight = reportId === 'rpt_bcd_qr_5col' ? '45.5mm' : '54.5mm';
                        if (slot.isBlank) {
                          return (
                            <div
                              key={`blank_${pageIdx}_${slot.slotNumber}`}
                              className="border border-dashed border-slate-200 bg-slate-50/60 flex flex-col items-center justify-center text-center select-none print:border-0 print:bg-transparent"
                              style={{ height: cellHeight, boxSizing: 'border-box' }}
                            >
                              <span className="text-[10px] font-mono text-slate-400 print:hidden">
                                เว้นว่าง #{slot.slotNumber}
                              </span>
                            </div>
                          );
                        }

                        const { book, copyIdx } = slot;
                        const code = getBookBarcode(book);
                        const stripe = resolveStorageColorForBook(book, liveStorageLocations);

                        return (
                          <div
                            key={`${book.id}_${copyIdx}_${idx}`}
                            className={`${getRealStickerBorderClass(pageIdx, idx, sheetConfig.cols, 'border-slate-900')} bg-white flex flex-col items-center justify-between text-center px-2 py-2 overflow-hidden break-inside-avoid`}
                            style={{
                              height: cellHeight,
                              boxSizing: 'border-box'
                            }}
                          >
                            {/* Top: Library Name */}
                            <div className="w-full min-h-[14px]">
                              {displayOptions.showLibraryName && (
                                <div
                                  className={`font-semibold text-black truncate leading-tight ${
                                    reportId === 'rpt_bcd_qr_5col' ? 'text-[9.5px]' : 'text-[10.5px]'
                                  }`}
                                >
                                  {headerDisplayText}
                                </div>
                              )}
                            </div>

                            {/* Center: Prominent High-Contrast Scannable QR Code */}
                            <div className="my-0.5 flex items-center justify-center">
                              <CrispQrCodeSvg value={code} sizePx={qrSizePx} />
                            </div>

                            {/* Bottom Metadata (Compact so QR remains visually dominant) */}
                            <div className="w-full space-y-0.5">
                              {displayOptions.showBarcodeText && (
                                <div
                                  className={`font-medium text-black tracking-tight leading-tight ${
                                    reportId === 'rpt_bcd_qr_5col' ? 'text-[9.5px]' : 'text-[10px]'
                                  }`}
                                >
                                  {code}
                                </div>
                              )}
                              {displayOptions.showTitle && (
                                <div
                                  className={`text-black leading-[1.25] line-clamp-2 px-0.5 ${
                                    reportId === 'rpt_bcd_qr_5col' ? 'text-[8.5px]' : 'text-[9.5px]'
                                  }`}
                                >
                                  {book.title}
                                </div>
                              )}
                              {displayOptions.showCallNumber && (
                                <div className="text-[8.5px] font-mono text-slate-700 truncate">
                                  {book.call_number || '-'}
                                </div>
                              )}
                              {displayOptions.showStorageLocation && (
                                <div className="text-[8px] text-slate-600 truncate">
                                  {stripe.locationLabel}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* =========================================================
                      TEMPLATE D: พิมพ์บาร์โค๊ดแนวตั้ง (rpt_bcd_vertical)
                     ========================================================= */}
                  {reportId === 'rpt_bcd_vertical' && (
                    <div
                      className="grid w-full"
                      style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}
                    >
                      {pageItems.map((slot, idx) => {
                        if (slot.isBlank) {
                          return (
                            <div
                              key={`blank_${pageIdx}_${slot.slotNumber}`}
                              className="border border-dashed border-slate-200 bg-slate-50/60 flex flex-col items-center justify-center text-center select-none print:border-0 print:bg-transparent"
                              style={{ height: '54.5mm', boxSizing: 'border-box' }}
                            >
                              <span className="text-[10px] font-mono text-slate-400 print:hidden">
                                เว้นว่าง #{slot.slotNumber}
                              </span>
                            </div>
                          );
                        }

                        const { book, copyIdx } = slot;
                        const code = getBookBarcode(book);
                        const stripe = resolveStorageColorForBook(book, liveStorageLocations);

                        return (
                          <div
                            key={`${book.id}_${copyIdx}_${idx}`}
                            className={`${getRealStickerBorderClass(pageIdx, idx, 5, 'border-slate-800')} bg-white flex flex-col items-center justify-between text-center px-2 py-2.5 overflow-hidden break-inside-avoid`}
                            style={{ height: '54.5mm', boxSizing: 'border-box' }}
                          >
                            {displayOptions.showLibraryName && (
                              <div className="text-[9px] font-bold text-black truncate w-full">
                                {headerDisplayText}
                              </div>
                            )}
                            <Code128BarcodeSvg value={code} vertical height={44} />
                            <div className="w-full space-y-0.5">
                              {displayOptions.showBarcodeText && (
                                <div className="text-[10.5px] font-mono font-bold text-black">{code}</div>
                              )}
                              {displayOptions.showCallNumber && (
                                <div className="text-[9.5px] font-mono text-slate-700 truncate">
                                  {book.call_number || '-'}
                                </div>
                              )}
                              {displayOptions.showTitle && (
                                <div className="text-[8.5px] text-slate-600 line-clamp-1">{book.title}</div>
                              )}
                              {displayOptions.showStorageLocation && (
                                <div className="text-[8px] text-slate-500 truncate">
                                  {stripe.locationLabel}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* =========================================================
                      TEMPLATE E: พิมพ์บาร์โค๊ดแนวนอน (rpt_bcd_horizontal)
                     ========================================================= */}
                  {reportId === 'rpt_bcd_horizontal' && (
                    <div
                      className="grid w-full"
                      style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}
                    >
                      {pageItems.map((slot, idx) => {
                        if (slot.isBlank) {
                          return (
                            <div
                              key={`blank_${pageIdx}_${slot.slotNumber}`}
                              className="border border-dashed border-slate-200 bg-slate-50/60 flex flex-col items-center justify-center text-center select-none print:border-0 print:bg-transparent"
                              style={{ height: '34mm', boxSizing: 'border-box' }}
                            >
                              <span className="text-[10px] font-mono text-slate-400 print:hidden">
                                เว้นว่าง #{slot.slotNumber}
                              </span>
                            </div>
                          );
                        }

                        const { book, copyIdx } = slot;
                        const code = getBookBarcode(book);
                        const stripe = resolveStorageColorForBook(book, liveStorageLocations);

                        return (
                          <div
                            key={`${book.id}_${copyIdx}_${idx}`}
                            className={`${getRealStickerBorderClass(pageIdx, idx, 3, 'border-slate-800')} bg-white flex flex-col justify-between px-3 py-2 text-center overflow-hidden break-inside-avoid`}
                            style={{ height: '34mm', boxSizing: 'border-box' }}
                          >
                            <div className="flex items-center justify-between gap-1 text-[9.5px] font-bold text-black">
                              <span className="truncate">
                                {displayOptions.showLibraryName ? headerDisplayText : ''}
                              </span>
                              {displayOptions.showCallNumber && (
                                <span className="font-mono shrink-0">{book.call_number || '-'}</span>
                              )}
                            </div>

                            <Code128BarcodeSvg value={code} height={38} />

                            <div className="space-y-0.5">
                              {displayOptions.showBarcodeText && (
                                <div className="text-[11px] font-mono font-bold text-black tracking-wider leading-none">
                                  {code}
                                </div>
                              )}
                              {displayOptions.showTitle && (
                                <div className="text-[9px] text-slate-700 truncate">{book.title}</div>
                              )}
                              {displayOptions.showStorageLocation && (
                                <div className="text-[8.5px] text-slate-500 truncate">
                                  {stripe.locationLabel}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

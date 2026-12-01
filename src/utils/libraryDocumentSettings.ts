export interface LibraryDocumentSettings {
  institutionName: string;
  taxId: string;
  libraryNameTh: string;
  libraryNameEn: string;
  libraryDisplayLine: string;
  headerLogoUrl: string;
  address: string;
  phone: string;
  lineId: string;
  email: string;
  website: string;
  taxOrInstId: string;
  pdfFontFamily: string;
  pdfFontSize: number;
}

export const DEFAULT_DOCUMENT_LOGO_URL = 'https://i.postimg.cc/rwpf96n1/loko-h-xngsm-d-2.png';

export const PDF_FONT_OPTIONS: Array<{ value: string; label: string; sample: string }> = [
  { value: 'Prompt', label: 'Prompt (ทันสมัย อ่านง่าย)', sample: 'กขคง 0123456789' },
  { value: 'Sarabun', label: 'Sarabun (มาตรฐานเอกสารราชการ)', sample: 'กขคง 0123456789' },
  { value: 'TH Sarabun New', label: 'TH Sarabun New (ราชการไทย)', sample: 'กขคง 0123456789' },
  { value: 'Kanit', label: 'Kanit (หัวข้อคมชัด)', sample: 'กขคง 0123456789' },
  { value: 'Noto Sans Thai', label: 'Noto Sans Thai (สากล)', sample: 'กขคง 0123456789' },
  { value: 'IBM Plex Sans Thai', label: 'IBM Plex Sans Thai (เรียบหรู)', sample: 'กขคง 0123456789' },
  { value: 'Cordia New', label: 'Cordia New (เอกสารดั้งเดิม)', sample: 'กขคง 0123456789' }
];

const FALLBACK_DOC_DEFAULTS = {
  institutionName: 'สถาบันการศึกษาอิบนุอับบาส',
  taxId: '',
  libraryNameTh: 'IAB IQRA LIBRARY',
  libraryNameEn: 'ระบบสืบค้นหนังสืออัจฉริยะจากหน้าปก',
  headerLogoUrl: DEFAULT_DOCUMENT_LOGO_URL,
  address: 'เลขที่ 99 ถนนศึกษาเจริญ ตำบลคลองหนึ่ง อำเภอคลองหลวง จังหวัดปทุมธานี 12120',
  phone: '02-529-1919',
  lineId: '@iabiqralibrary',
  email: 'library@iabs.ac.th',
  website: 'https://library.iabs.ac.th',
  taxOrInstId: 'สถานศึกษาเอกชน (ได้รับการยกเว้นภาษีมูลค่าเพิ่ม)',
  pdfFontFamily: 'Prompt',
  pdfFontSize: 16
};

export function clampPdfFontSize(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return FALLBACK_DOC_DEFAULTS.pdfFontSize;
  return Math.min(24, Math.max(10, Math.round(n)));
}

export function resolvePdfFontStack(fontFamily?: string): string {
  const f = String(fontFamily || FALLBACK_DOC_DEFAULTS.pdfFontFamily).trim();
  switch (f) {
    case 'Sarabun':
      return "'Sarabun', 'TH Sarabun New', 'Prompt', -apple-system, BlinkMacSystemFont, sans-serif";
    case 'TH Sarabun New':
      return "'TH Sarabun New', 'Sarabun', -apple-system, BlinkMacSystemFont, sans-serif";
    case 'Kanit':
      return "'Kanit', 'Prompt', 'Sarabun', -apple-system, BlinkMacSystemFont, sans-serif";
    case 'Noto Sans Thai':
      return "'Noto Sans Thai', 'Sarabun', -apple-system, BlinkMacSystemFont, sans-serif";
    case 'IBM Plex Sans Thai':
      return "'IBM Plex Sans Thai', 'Sarabun', -apple-system, BlinkMacSystemFont, sans-serif";
    case 'Cordia New':
      return "'Cordia New', 'Sarabun', -apple-system, BlinkMacSystemFont, sans-serif";
    case 'Prompt':
    default:
      return "'Prompt', 'Sarabun', -apple-system, BlinkMacSystemFont, sans-serif";
  }
}

export function buildPdfGoogleFontsLinks(): string {
  return `<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Thai:wght@400;500;600;700&family=Kanit:wght@400;500;600;700&family=Noto+Sans+Thai:wght@400;500;600;700&family=Prompt:wght@400;500;600;700&family=Sarabun:wght@400;500;600;700&display=swap" rel="stylesheet" />`;
}

export function computeDocumentFontMetrics(pdfFontSizePt?: number): {
  basePt: number;
  scale: number;
  bodyPx: number;
  reportBodyPx: number;
  reportTablePortraitPx: number;
  reportTableLandscapePx: number;
  institutionPx: number;
  libraryPx: number;
  subPx: number;
  docTitlePx: number;
} {
  const basePt = clampPdfFontSize(pdfFontSizePt);
  const scale = basePt / 16;
  return {
    basePt,
    scale,
    bodyPx: Number((13 * scale).toFixed(1)),
    reportBodyPx: Number((12 * scale).toFixed(1)),
    reportTablePortraitPx: Number((11.5 * scale).toFixed(1)),
    reportTableLandscapePx: Number((10.5 * scale).toFixed(1)),
    institutionPx: Number((16.5 * scale).toFixed(1)),
    libraryPx: Number((13 * scale).toFixed(1)),
    subPx: Number((11 * scale).toFixed(1)),
    docTitlePx: Number((15.5 * scale).toFixed(1))
  };
}

export function getLibraryDocumentSettings(
  override?: Record<string, any> | null
): LibraryDocumentSettings {
  let stored: Record<string, any> = {};
  try {
    const raw =
      typeof window !== 'undefined'
        ? localStorage.getItem('iab_sys_library_settings') ||
          localStorage.getItem('iab_system_library_settings')
        : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        stored = parsed;
      }
    }
  } catch {}

  const merged: Record<string, any> = {
    ...stored,
    ...(override && typeof override === 'object' ? override : {})
  };

  const strOrDefault = (val: unknown, fallback: string, allowEmpty = false): string => {
    if (val === undefined || val === null) return fallback;
    const trimmed = String(val).trim();
    if (!trimmed && !allowEmpty) return fallback;
    return trimmed;
  };

  const institutionName = strOrDefault(merged.institutionName, FALLBACK_DOC_DEFAULTS.institutionName);
  const taxId = strOrDefault(merged.taxId, FALLBACK_DOC_DEFAULTS.taxId, true);
  const libraryNameTh = strOrDefault(merged.libraryNameTh, FALLBACK_DOC_DEFAULTS.libraryNameTh);
  const libraryNameEn = strOrDefault(merged.libraryNameEn, FALLBACK_DOC_DEFAULTS.libraryNameEn, true);
  const libraryDisplayLine = libraryNameEn
    ? `${libraryNameTh} (${libraryNameEn})`
    : libraryNameTh;
  const headerLogoUrl = strOrDefault(merged.headerLogoUrl, FALLBACK_DOC_DEFAULTS.headerLogoUrl);
  const address = strOrDefault(merged.address, FALLBACK_DOC_DEFAULTS.address, true).replace(
    /^ที่อยู่\s*/,
    ''
  );
  const phone = strOrDefault(merged.phone, FALLBACK_DOC_DEFAULTS.phone, true);
  const lineId = strOrDefault(merged.lineId, FALLBACK_DOC_DEFAULTS.lineId, true);
  const email = strOrDefault(
    merged.email !== undefined && merged.email !== '' ? merged.email : merged.centralEmail,
    FALLBACK_DOC_DEFAULTS.email,
    true
  );
  const website = strOrDefault(merged.website, FALLBACK_DOC_DEFAULTS.website, true);
  const taxOrInstId = taxId || FALLBACK_DOC_DEFAULTS.taxOrInstId;
  const pdfFontFamily = strOrDefault(merged.pdfFontFamily, FALLBACK_DOC_DEFAULTS.pdfFontFamily);
  const pdfFontSize = clampPdfFontSize(merged.pdfFontSize);

  return {
    institutionName,
    taxId,
    libraryNameTh,
    libraryNameEn,
    libraryDisplayLine,
    headerLogoUrl,
    address,
    phone,
    lineId,
    email,
    website,
    taxOrInstId,
    pdfFontFamily,
    pdfFontSize
  };
}

export function buildLibraryContactParts(
  settings: Pick<LibraryDocumentSettings, 'taxId' | 'phone' | 'lineId' | 'email'>,
  options?: { includeTaxId?: boolean; includeEnglishName?: boolean }
): string[] {
  const parts: string[] = [];
  const shouldIncludeTax = options?.includeTaxId !== false && options?.includeEnglishName !== false;
  if (shouldIncludeTax && settings.taxId) {
    parts.push(`เลขกำกับภาษี: ${settings.taxId}`);
  }
  if (settings.phone) {
    parts.push(`โทร. ${settings.phone}`);
  }
  if (settings.lineId) {
    parts.push(`LINE: ${settings.lineId}`);
  }
  if (settings.email) {
    parts.push(settings.email);
  }
  return parts;
}

export function buildLibraryContactLine(
  settings: Pick<LibraryDocumentSettings, 'taxId' | 'phone' | 'lineId' | 'email'>,
  options?: { includeTaxId?: boolean; includeEnglishName?: boolean }
): string {
  return buildLibraryContactParts(settings, options).join(' · ');
}

export function applyGlobalPrintFontCssVars(override?: Record<string, any> | null): void {
  if (typeof document === 'undefined') return;
  const s = getLibraryDocumentSettings(override);
  const fontStack = resolvePdfFontStack(s.pdfFontFamily);
  const metrics = computeDocumentFontMetrics(s.pdfFontSize);
  const root = document.documentElement;
  root.style.setProperty('--iab-pdf-font-family', fontStack);
  root.style.setProperty('--iab-pdf-font-size', `${metrics.basePt}pt`);
  root.style.setProperty('--iab-pdf-body-px', `${metrics.bodyPx}px`);
  root.style.setProperty('--iab-pdf-scale', String(metrics.scale));
}

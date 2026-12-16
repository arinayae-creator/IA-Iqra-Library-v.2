export type HolidayColorKey =
  | 'emerald'
  | 'sky'
  | 'amber'
  | 'rose'
  | 'indigo'
  | 'violet'
  | 'teal'
  | 'orange';

export interface HolidayColorTheme {
  key: HolidayColorKey;
  labelTh: string;
  barClass: string;
  softBoxClass: string;
  softBoxActiveClass: string;
  dotClass: string;
  badgeClass: string;
  swatchClass: string;
}

export const HOLIDAY_COLOR_PALETTE: Record<HolidayColorKey, HolidayColorTheme> = {
  emerald: {
    key: 'emerald',
    labelTh: 'เขียว',
    barClass:
      'bg-emerald-500 hover:bg-emerald-600 text-white dark:bg-emerald-600 dark:hover:bg-emerald-500',
    softBoxClass:
      'bg-emerald-50 hover:bg-emerald-100/90 text-emerald-700 border-emerald-200/70 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800/60',
    softBoxActiveClass:
      'bg-emerald-100 text-emerald-800 border-emerald-400 ring-1 ring-emerald-400/50 dark:bg-emerald-900/50 dark:text-emerald-200 dark:border-emerald-500',
    dotClass: 'bg-emerald-500 dark:bg-emerald-400',
    badgeClass:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70',
    swatchClass: 'bg-emerald-500'
  },
  sky: {
    key: 'sky',
    labelTh: 'ฟ้า',
    barClass:
      'bg-sky-500 hover:bg-sky-600 text-white dark:bg-sky-600 dark:hover:bg-sky-500',
    softBoxClass:
      'bg-sky-50 hover:bg-sky-100/90 text-sky-700 border-sky-200/70 dark:bg-sky-950/40 dark:hover:bg-sky-950/70 dark:text-sky-300 dark:border-sky-800/60',
    softBoxActiveClass:
      'bg-sky-100 text-sky-800 border-sky-400 ring-1 ring-sky-400/50 dark:bg-sky-900/50 dark:text-sky-200 dark:border-sky-500',
    dotClass: 'bg-sky-500 dark:bg-sky-400',
    badgeClass:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/70',
    swatchClass: 'bg-sky-500'
  },
  amber: {
    key: 'amber',
    labelTh: 'เหลือง/ส้ม',
    barClass:
      'bg-amber-500 hover:bg-amber-600 text-white dark:bg-amber-600 dark:hover:bg-amber-500',
    softBoxClass:
      'bg-amber-50 hover:bg-amber-100/90 text-amber-700 border-amber-200/70 dark:bg-amber-950/40 dark:hover:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800/60',
    softBoxActiveClass:
      'bg-amber-100 text-amber-800 border-amber-400 ring-1 ring-amber-400/50 dark:bg-amber-900/50 dark:text-amber-200 dark:border-amber-500',
    dotClass: 'bg-amber-500 dark:bg-amber-400',
    badgeClass:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/70',
    swatchClass: 'bg-amber-500'
  },
  rose: {
    key: 'rose',
    labelTh: 'แดง',
    barClass:
      'bg-rose-500 hover:bg-rose-600 text-white dark:bg-rose-600 dark:hover:bg-rose-500',
    softBoxClass:
      'bg-rose-50 hover:bg-rose-100/90 text-rose-700 border-rose-200/70 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 dark:text-rose-300 dark:border-rose-800/60',
    softBoxActiveClass:
      'bg-rose-100 text-rose-800 border-rose-400 ring-1 ring-rose-400/50 dark:bg-rose-900/50 dark:text-rose-200 dark:border-rose-500',
    dotClass: 'bg-rose-500 dark:bg-rose-400',
    badgeClass:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/70',
    swatchClass: 'bg-rose-500'
  },
  indigo: {
    key: 'indigo',
    labelTh: 'น้ำเงินคราม',
    barClass:
      'bg-indigo-600 hover:bg-indigo-700 text-white dark:bg-indigo-600 dark:hover:bg-indigo-500',
    softBoxClass:
      'bg-indigo-50 hover:bg-indigo-100/90 text-indigo-700 border-indigo-200/70 dark:bg-indigo-950/40 dark:hover:bg-indigo-950/70 dark:text-indigo-300 dark:border-indigo-800/60',
    softBoxActiveClass:
      'bg-indigo-100 text-indigo-800 border-indigo-400 ring-1 ring-indigo-400/50 dark:bg-indigo-900/50 dark:text-indigo-200 dark:border-indigo-500',
    dotClass: 'bg-indigo-600 dark:bg-indigo-400',
    badgeClass:
      'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/70',
    swatchClass: 'bg-indigo-600'
  },
  violet: {
    key: 'violet',
    labelTh: 'ม่วง',
    barClass:
      'bg-violet-600 hover:bg-violet-700 text-white dark:bg-violet-600 dark:hover:bg-violet-500',
    softBoxClass:
      'bg-violet-50 hover:bg-violet-100/90 text-violet-700 border-violet-200/70 dark:bg-violet-950/40 dark:hover:bg-violet-950/70 dark:text-violet-300 dark:border-violet-800/60',
    softBoxActiveClass:
      'bg-violet-100 text-violet-800 border-violet-400 ring-1 ring-violet-400/50 dark:bg-violet-900/50 dark:text-violet-200 dark:border-violet-500',
    dotClass: 'bg-violet-600 dark:bg-violet-400',
    badgeClass:
      'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800/70',
    swatchClass: 'bg-violet-600'
  },
  teal: {
    key: 'teal',
    labelTh: 'เขียวมิ้นท์',
    barClass:
      'bg-teal-500 hover:bg-teal-600 text-white dark:bg-teal-600 dark:hover:bg-teal-500',
    softBoxClass:
      'bg-teal-50 hover:bg-teal-100/90 text-teal-700 border-teal-200/70 dark:bg-teal-950/40 dark:hover:bg-teal-950/70 dark:text-teal-300 dark:border-teal-800/60',
    softBoxActiveClass:
      'bg-teal-100 text-teal-800 border-teal-400 ring-1 ring-teal-400/50 dark:bg-teal-900/50 dark:text-teal-200 dark:border-teal-500',
    dotClass: 'bg-teal-500 dark:bg-teal-400',
    badgeClass:
      'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800/70',
    swatchClass: 'bg-teal-500'
  },
  orange: {
    key: 'orange',
    labelTh: 'ส้ม',
    barClass:
      'bg-orange-500 hover:bg-orange-600 text-white dark:bg-orange-600 dark:hover:bg-orange-500',
    softBoxClass:
      'bg-orange-50 hover:bg-orange-100/90 text-orange-700 border-orange-200/70 dark:bg-orange-950/40 dark:hover:bg-orange-950/70 dark:text-orange-300 dark:border-orange-800/60',
    softBoxActiveClass:
      'bg-orange-100 text-orange-800 border-orange-400 ring-1 ring-orange-400/50 dark:bg-orange-900/50 dark:text-orange-200 dark:border-orange-500',
    dotClass: 'bg-orange-500 dark:bg-orange-400',
    badgeClass:
      'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800/70',
    swatchClass: 'bg-orange-500'
  }
};

export const HOLIDAY_COLOR_ORDER: HolidayColorKey[] = [
  'rose',
  'sky',
  'emerald',
  'amber',
  'indigo',
  'violet',
  'teal',
  'orange'
];

export const DEFAULT_HOLIDAY_TYPE_COLORS: Record<string, HolidayColorKey> = {
  'วันหยุดราชการ': 'rose',
  'วันหยุดพิเศษสถาบัน': 'sky',
  'วันหยุดพิเศษห้องสมุด': 'emerald',
  'วันหยุดพิเศษ': 'amber',
  'วันปิดทำการประจำสัปดาห์': 'violet'
};

export interface AnnualThaiHolidayPreset {
  mmdd: string;
  name: string;
  type: string;
  skipFine: boolean;
  branch: string;
}

export const ANNUAL_FIXED_THAI_HOLIDAYS: AnnualThaiHolidayPreset[] = [
  { mmdd: '01-01', name: 'วันขึ้นปีใหม่', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' },
  { mmdd: '04-06', name: 'วันจักรี', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' },
  { mmdd: '04-13', name: 'วันสงกรานต์', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' },
  { mmdd: '04-14', name: 'วันสงกรานต์ (วันครอบครัว)', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' },
  { mmdd: '04-15', name: 'วันสงกรานต์ (วันเถลิงศก)', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' },
  { mmdd: '05-01', name: 'วันแรงงานแห่งชาติ', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' },
  { mmdd: '05-04', name: 'วันฉัตรมงคล', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' },
  { mmdd: '06-03', name: 'วันเฉลิมพระชนมพรรษาสมเด็จพระนางเจ้าฯ พระบรมราชินี', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' },
  { mmdd: '07-28', name: 'วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระเจ้าอยู่หัว', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' },
  { mmdd: '08-12', name: 'วันแม่แห่งชาติ', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' },
  { mmdd: '10-13', name: 'วันนวมินทรมหาราช', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' },
  { mmdd: '10-23', name: 'วันปิยมหาราช', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' },
  { mmdd: '12-05', name: 'วันคล้ายวันพระบรมราชสมภพ ร.9 / วันพ่อแห่งชาติ', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' },
  { mmdd: '12-10', name: 'วันรัฐธรรมนูญ', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' },
  { mmdd: '12-31', name: 'วันสิ้นปี', type: 'วันหยุดราชการ', skipFine: true, branch: 'ทุกสาขา' }
];

const ANNUAL_PRESET_MMDD_SET = new Set(ANNUAL_FIXED_THAI_HOLIDAYS.map(h => h.mmdd));

export interface HolidayItem {
  id: string;
  date: string;
  name: string;
  type: string;
  branch?: string;
  skipFine?: boolean;
  isRecurringAnnual?: boolean;
  isProjectedAnnual?: boolean;
  isAnnualPreset?: boolean;
  sourceHolidayId?: string;
  presetMmDd?: string;
}

export function resolveHolidayTypeColorKey(
  typeName: string | undefined | null,
  holidayTypes: string[] = [],
  customColors?: Record<string, string>
): HolidayColorKey {
  const cleanName = String(typeName || '').trim();
  if (cleanName && customColors && customColors[cleanName]) {
    const candidate = customColors[cleanName] as HolidayColorKey;
    if (candidate in HOLIDAY_COLOR_PALETTE) {
      return candidate;
    }
  }
  if (cleanName && cleanName in DEFAULT_HOLIDAY_TYPE_COLORS) {
    return DEFAULT_HOLIDAY_TYPE_COLORS[cleanName];
  }
  const idx = holidayTypes.indexOf(cleanName);
  if (idx >= 0) {
    return HOLIDAY_COLOR_ORDER[idx % HOLIDAY_COLOR_ORDER.length];
  }
  if (cleanName) {
    let hash = 0;
    for (let i = 0; i < cleanName.length; i += 1) {
      hash = (hash * 31 + cleanName.charCodeAt(i)) >>> 0;
    }
    return HOLIDAY_COLOR_ORDER[hash % HOLIDAY_COLOR_ORDER.length];
  }
  return 'indigo';
}

export function getHolidayColorTheme(
  typeName: string | undefined | null,
  holidayTypes: string[] = [],
  customColors?: Record<string, string>
): HolidayColorTheme {
  const key = resolveHolidayTypeColorKey(typeName, holidayTypes, customColors);
  return HOLIDAY_COLOR_PALETTE[key];
}

export const THAI_MONTHS_FULL = [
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

export const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.'
];

export const THAI_WEEKDAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

export const THAI_WEEKDAYS_FULL = [
  'วันอาทิตย์',
  'วันจันทร์',
  'วันอังคาร',
  'วันพุธ',
  'วันพฤหัสบดี',
  'วันศุกร์',
  'วันเสาร์'
];

export interface ParsedHolidayDate {
  yearAD: number;
  yearBE: number;
  monthIndex: number; // 0..11
  day: number; // 1..31
  adIso: string; // YYYY-MM-DD (AD)
  beIso: string; // YYYY-MM-DD (BE)
  mmdd: string; // MM-DD
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatYmd(yearAD: number, monthIndex: number, day: number): {
  adIso: string;
  beIso: string;
  yearBE: number;
  mmdd: string;
} {
  const yearBE = yearAD + 543;
  const mm = pad2(monthIndex + 1);
  const dd = pad2(day);
  return {
    yearBE,
    adIso: `${yearAD}-${mm}-${dd}`,
    beIso: `${yearBE}-${mm}-${dd}`,
    mmdd: `${mm}-${dd}`
  };
}

export function parseHolidayDate(dateStr?: string | null): ParsedHolidayDate | null {
  const raw = String(dateStr || '').trim();
  const match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!match) return null;
  const rawYear = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (!Number.isFinite(rawYear) || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const yearAD = rawYear >= 2400 ? rawYear - 543 : rawYear;
  const check = new Date(Date.UTC(yearAD, month - 1, day));
  if (
    check.getUTCFullYear() !== yearAD ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  const { adIso, beIso, yearBE, mmdd } = formatYmd(yearAD, month - 1, day);
  return {
    yearAD,
    yearBE,
    monthIndex: month - 1,
    day,
    adIso,
    beIso,
    mmdd
  };
}

export function adToBeIso(adIso: string): string {
  const parsed = parseHolidayDate(adIso);
  return parsed ? parsed.beIso : adIso;
}

export function beToAdIso(beIso: string): string {
  const parsed = parseHolidayDate(beIso);
  return parsed ? parsed.adIso : beIso;
}

export function formatThaiDisplayDate(dateStr?: string | null): string {
  const parsed = parseHolidayDate(dateStr);
  if (!parsed) return String(dateStr || '-');
  return `${parsed.day} ${THAI_MONTHS_SHORT[parsed.monthIndex]} ${parsed.yearBE}`;
}

export function formatThaiDayMonthShort(dateStr?: string | null): string {
  const parsed = parseHolidayDate(dateStr);
  if (!parsed) return String(dateStr || '-');
  return `${parsed.day} ${THAI_MONTHS_SHORT[parsed.monthIndex]}`;
}

export function getBangkokToday(): ParsedHolidayDate {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date());
    const y = parseInt(parts.find(p => p.type === 'year')?.value || '2026', 10);
    const m = parseInt(parts.find(p => p.type === 'month')?.value || '1', 10);
    const d = parseInt(parts.find(p => p.type === 'day')?.value || '1', 10);
    const { adIso, beIso, yearBE, mmdd } = formatYmd(y, m - 1, d);
    return {
      yearAD: y,
      yearBE,
      monthIndex: m - 1,
      day: d,
      adIso,
      beIso,
      mmdd
    };
  } catch {
    const now = new Date();
    const { adIso, beIso, yearBE, mmdd } = formatYmd(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    );
    return {
      yearAD: now.getFullYear(),
      yearBE,
      monthIndex: now.getMonth(),
      day: now.getDate(),
      adIso,
      beIso,
      mmdd
    };
  }
}

export function isRecurringAnnualHoliday(holiday: Partial<HolidayItem>): boolean {
  if (typeof holiday.isRecurringAnnual === 'boolean') {
    return holiday.isRecurringAnnual;
  }
  const parsed = parseHolidayDate(holiday.date);
  return Boolean(parsed && ANNUAL_PRESET_MMDD_SET.has(parsed.mmdd));
}

export function expandHolidaysForYears(
  savedHolidays: HolidayItem[],
  yearsAD: number[],
  suppressedAnnualMmDd: string[] = []
): HolidayItem[] {
  const uniqueYears = Array.from(new Set(yearsAD.filter(y => Number.isFinite(y))));
  const suppressedSet = new Set(suppressedAnnualMmDd);
  const expanded: HolidayItem[] = [];

  for (const yearAD of uniqueYears) {
    const yearBE = yearAD + 543;
    const exactDatesSeen = new Set<string>();
    const recurringCoveredMmDd = new Set<string>();

    // 1. Saved holidays matching this exact year
    for (const h of savedHolidays) {
      const parsed = parseHolidayDate(h.date);
      if (!parsed || parsed.yearAD !== yearAD) continue;
      const recurring = isRecurringAnnualHoliday(h);
      expanded.push({
        ...h,
        date: parsed.beIso,
        isRecurringAnnual: recurring,
        sourceHolidayId: h.id,
        presetMmDd: parsed.mmdd
      });
      exactDatesSeen.add(parsed.adIso);
      if (recurring) {
        recurringCoveredMmDd.add(parsed.mmdd);
      }
    }

    // 2. Saved recurring annual holidays from other years projected onto this year
    for (const h of savedHolidays) {
      const parsed = parseHolidayDate(h.date);
      if (!parsed || parsed.yearAD === yearAD) continue;
      if (!isRecurringAnnualHoliday(h)) continue;
      if (recurringCoveredMmDd.has(parsed.mmdd)) continue;
      if (suppressedSet.has(parsed.mmdd)) continue;

      const projectedCheck = parseHolidayDate(`${yearAD}-${parsed.mmdd}`);
      if (!projectedCheck) continue;
      if (exactDatesSeen.has(projectedCheck.adIso)) continue;

      expanded.push({
        ...h,
        id: `${h.id}__yr_${yearBE}`,
        date: projectedCheck.beIso,
        isRecurringAnnual: true,
        isProjectedAnnual: true,
        sourceHolidayId: h.id,
        presetMmDd: parsed.mmdd
      });
      exactDatesSeen.add(projectedCheck.adIso);
      recurringCoveredMmDd.add(parsed.mmdd);
    }

    // 3. Built-in annual Thai fixed-date holidays (automatically applied to every year)
    for (const preset of ANNUAL_FIXED_THAI_HOLIDAYS) {
      if (suppressedSet.has(preset.mmdd)) continue;
      if (recurringCoveredMmDd.has(preset.mmdd)) continue;
      const projectedCheck = parseHolidayDate(`${yearAD}-${preset.mmdd}`);
      if (!projectedCheck) continue;
      if (exactDatesSeen.has(projectedCheck.adIso)) continue;

      expanded.push({
        id: `annual_preset_${yearBE}_${preset.mmdd}`,
        date: projectedCheck.beIso,
        name: preset.name,
        type: preset.type,
        branch: preset.branch,
        skipFine: preset.skipFine,
        isRecurringAnnual: true,
        isAnnualPreset: true,
        presetMmDd: preset.mmdd
      });
      exactDatesSeen.add(projectedCheck.adIso);
      recurringCoveredMmDd.add(preset.mmdd);
    }
  }

  return expanded;
}

export interface CalendarGridCell {
  yearAD: number;
  yearBE: number;
  monthIndex: number;
  day: number;
  weekday: number; // 0 (Sun) .. 6 (Sat)
  adIso: string;
  beIso: string;
  isCurrentMonth: boolean;
  isToday: boolean;
}

export function buildMonthGridDays(
  yearAD: number,
  monthIndex: number,
  todayAdIso?: string
): CalendarGridCell[] {
  const todayIso = todayAdIso || getBangkokToday().adIso;
  const firstOfMonth = new Date(Date.UTC(yearAD, monthIndex, 1));
  const startWeekday = firstOfMonth.getUTCDay(); // 0 = Sun
  const cells: CalendarGridCell[] = [];

  for (let i = 0; i < 42; i += 1) {
    const d = new Date(Date.UTC(yearAD, monthIndex, 1 - startWeekday + i));
    const cellYearAD = d.getUTCFullYear();
    const cellMonthIndex = d.getUTCMonth();
    const cellDay = d.getUTCDate();
    const weekday = d.getUTCDay();
    const { adIso, beIso, yearBE } = formatYmd(cellYearAD, cellMonthIndex, cellDay);
    cells.push({
      yearAD: cellYearAD,
      yearBE,
      monthIndex: cellMonthIndex,
      day: cellDay,
      weekday,
      adIso,
      beIso,
      isCurrentMonth: cellYearAD === yearAD && cellMonthIndex === monthIndex,
      isToday: adIso === todayIso
    });
  }
  return cells;
}

export function buildWeekDays(
  yearAD: number,
  monthIndex: number,
  day: number,
  todayAdIso?: string
): CalendarGridCell[] {
  const todayIso = todayAdIso || getBangkokToday().adIso;
  const anchor = new Date(Date.UTC(yearAD, monthIndex, day));
  const startWeekday = anchor.getUTCDay();
  const cells: CalendarGridCell[] = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(Date.UTC(yearAD, monthIndex, day - startWeekday + i));
    const cellYearAD = d.getUTCFullYear();
    const cellMonthIndex = d.getUTCMonth();
    const cellDay = d.getUTCDate();
    const weekday = d.getUTCDay();
    const { adIso, beIso, yearBE } = formatYmd(cellYearAD, cellMonthIndex, cellDay);
    cells.push({
      yearAD: cellYearAD,
      yearBE,
      monthIndex: cellMonthIndex,
      day: cellDay,
      weekday,
      adIso,
      beIso,
      isCurrentMonth: cellYearAD === yearAD && cellMonthIndex === monthIndex,
      isToday: adIso === todayIso
    });
  }
  return cells;
}

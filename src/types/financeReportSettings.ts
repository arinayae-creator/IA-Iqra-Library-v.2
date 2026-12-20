import {
  invalidatePortalConfigCache,
  loadPortalConfigFromDb,
  savePortalConfigToDb
} from './systemAdminPortal';
import { broadcastLibrarySync } from '../utils/crossTabSync';

export interface FinanceReportSettings {
  // กระแสเงินสดและปิดงบ (Cash Flow & Daily Closing)
  defaultOpeningFloat: number;
  varianceAlertThreshold: number;
  requireNoteOnVariance: boolean;
  autoSyncMemberFines: boolean;
  fineSummaryPrefix: string;
  closingApproverTitle: string;
  fineSummaryFooterNote: string;

  // เอกสารการเงิน (POS & Billing)
  noticePrefix: string;
  lostNoticePrefix: string;
  receiptPrefix: string;
  defaultProcessingFee: number;
  defaultDueDays: number;
  requireApproverForWaiverVoid: boolean;
  bankName: string;
  bankAccountNo: string;
  bankAccountName: string;
  promptPayId: string;
  noticeFooterNote: string;
  receiptFooterNote: string;
}

export const FINANCE_REPORT_SETTINGS_LOCAL_KEY = 'iab_finance_report_settings';
export const FINANCE_REPORT_SETTINGS_DB_KEY = 'finance_report_settings';
export const FINANCE_REPORT_SETTINGS_EVENT = 'iab_finance_report_settings_updated';

export const DEFAULT_FINANCE_REPORT_SETTINGS: FinanceReportSettings = {
  defaultOpeningFloat: 1000,
  varianceAlertThreshold: 0,
  requireNoteOnVariance: true,
  autoSyncMemberFines: true,
  fineSummaryPrefix: 'FNS',
  closingApproverTitle: 'หัวหน้างานห้องสมุด / เจ้าหน้าที่การเงิน',
  fineSummaryFooterNote:
    'เอกสารฉบับนี้ออกโดยระบบบัญชีรายการรับเงินห้องสมุดอัตโนมัติ (กรุณาเก็บเอกสารนี้ไว้เป็นหลักฐานการรับเงิน)',

  noticePrefix: 'INV',
  lostNoticePrefix: 'LIB',
  receiptPrefix: 'RCP',
  defaultProcessingFee: 50,
  defaultDueDays: 14,
  requireApproverForWaiverVoid: true,
  bankName: '',
  bankAccountNo: '',
  bankAccountName: '',
  promptPayId: '',
  noticeFooterNote:
    'กรุณานำใบแจ้งฉบับนี้มาติดต่อชำระเงินที่เคาน์เตอร์บริการห้องสมุดภายในวันครบกำหนด',
  receiptFooterNote:
    'ใบเสร็จรับเงินฉบับนี้จะสมบูรณ์ต่อเมื่อมีลายมือชื่อผู้รับเงินและได้รับเงินครบถ้วนแล้วเท่านั้น (กรุณาเก็บไว้เป็นหลักฐาน)'
};

function sanitizePrefix(raw: unknown, fallback: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 8);
  return cleaned || fallback;
}

export function normalizeFinanceReportSettings(
  raw?: Partial<FinanceReportSettings> | null
): FinanceReportSettings {
  const src = raw || {};
  const openingFloat = Number(src.defaultOpeningFloat);
  const varianceThreshold = Number(src.varianceAlertThreshold);
  const procFee = Number(src.defaultProcessingFee);
  const dueDays = Number(src.defaultDueDays);

  return {
    defaultOpeningFloat:
      Number.isFinite(openingFloat) && openingFloat >= 0
        ? openingFloat
        : DEFAULT_FINANCE_REPORT_SETTINGS.defaultOpeningFloat,
    varianceAlertThreshold:
      Number.isFinite(varianceThreshold) && varianceThreshold >= 0
        ? varianceThreshold
        : DEFAULT_FINANCE_REPORT_SETTINGS.varianceAlertThreshold,
    requireNoteOnVariance:
      typeof src.requireNoteOnVariance === 'boolean'
        ? src.requireNoteOnVariance
        : DEFAULT_FINANCE_REPORT_SETTINGS.requireNoteOnVariance,
    autoSyncMemberFines:
      typeof src.autoSyncMemberFines === 'boolean'
        ? src.autoSyncMemberFines
        : DEFAULT_FINANCE_REPORT_SETTINGS.autoSyncMemberFines,
    fineSummaryPrefix: sanitizePrefix(
      src.fineSummaryPrefix,
      DEFAULT_FINANCE_REPORT_SETTINGS.fineSummaryPrefix
    ),
    closingApproverTitle:
      String(src.closingApproverTitle ?? '').trim() ||
      DEFAULT_FINANCE_REPORT_SETTINGS.closingApproverTitle,
    fineSummaryFooterNote:
      String(src.fineSummaryFooterNote ?? '').trim() ||
      DEFAULT_FINANCE_REPORT_SETTINGS.fineSummaryFooterNote,

    noticePrefix: sanitizePrefix(
      src.noticePrefix,
      DEFAULT_FINANCE_REPORT_SETTINGS.noticePrefix
    ),
    lostNoticePrefix: sanitizePrefix(
      src.lostNoticePrefix,
      DEFAULT_FINANCE_REPORT_SETTINGS.lostNoticePrefix
    ),
    receiptPrefix: sanitizePrefix(
      src.receiptPrefix,
      DEFAULT_FINANCE_REPORT_SETTINGS.receiptPrefix
    ),
    defaultProcessingFee:
      Number.isFinite(procFee) && procFee >= 0
        ? procFee
        : DEFAULT_FINANCE_REPORT_SETTINGS.defaultProcessingFee,
    defaultDueDays:
      Number.isFinite(dueDays) && dueDays >= 1 && dueDays <= 365
        ? Math.round(dueDays)
        : DEFAULT_FINANCE_REPORT_SETTINGS.defaultDueDays,
    requireApproverForWaiverVoid:
      typeof src.requireApproverForWaiverVoid === 'boolean'
        ? src.requireApproverForWaiverVoid
        : DEFAULT_FINANCE_REPORT_SETTINGS.requireApproverForWaiverVoid,
    bankName: String(src.bankName ?? '').trim(),
    bankAccountNo: String(src.bankAccountNo ?? '').trim(),
    bankAccountName: String(src.bankAccountName ?? '').trim(),
    promptPayId: String(src.promptPayId ?? '').trim(),
    noticeFooterNote:
      String(src.noticeFooterNote ?? '').trim() ||
      DEFAULT_FINANCE_REPORT_SETTINGS.noticeFooterNote,
    receiptFooterNote:
      String(src.receiptFooterNote ?? '').trim() ||
      DEFAULT_FINANCE_REPORT_SETTINGS.receiptFooterNote
  };
}

export function loadFinanceReportSettingsSync(): FinanceReportSettings {
  try {
    const raw = localStorage.getItem(FINANCE_REPORT_SETTINGS_LOCAL_KEY);
    if (!raw) return DEFAULT_FINANCE_REPORT_SETTINGS;
    return normalizeFinanceReportSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_FINANCE_REPORT_SETTINGS;
  }
}

export async function loadFinanceReportSettings(options?: {
  forceRefresh?: boolean;
}): Promise<FinanceReportSettings> {
  if (options?.forceRefresh) {
    invalidatePortalConfigCache(FINANCE_REPORT_SETTINGS_DB_KEY);
  }
  const loaded = await loadPortalConfigFromDb<FinanceReportSettings>(
    FINANCE_REPORT_SETTINGS_DB_KEY,
    FINANCE_REPORT_SETTINGS_LOCAL_KEY,
    DEFAULT_FINANCE_REPORT_SETTINGS,
    options
  );
  return normalizeFinanceReportSettings(loaded);
}

export async function saveFinanceReportSettings(
  settings: FinanceReportSettings
): Promise<boolean> {
  const normalized = normalizeFinanceReportSettings(settings);
  const ok = await savePortalConfigToDb(
    FINANCE_REPORT_SETTINGS_DB_KEY,
    FINANCE_REPORT_SETTINGS_LOCAL_KEY,
    normalized,
    FINANCE_REPORT_SETTINGS_EVENT
  );
  broadcastLibrarySync('finance_settings', {
    defaultProcessingFee: normalized.defaultProcessingFee
  });
  return ok;
}

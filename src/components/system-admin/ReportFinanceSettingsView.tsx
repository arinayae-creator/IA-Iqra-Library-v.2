import React, { useEffect, useState } from 'react';
import {
  Wallet,
  Receipt,
  CreditCard,
  Save,
  RotateCcw,
  Plus,
  Trash2,
  Pencil,
  Check,
  X,
  Info,
  Building2,
  ShieldCheck,
  FileText,
  TrendingUp,
  TrendingDown
} from 'lucide-react';
import {
  DEFAULT_FINANCE_REPORT_SETTINGS,
  FINANCE_REPORT_SETTINGS_EVENT,
  FinanceReportSettings,
  loadFinanceReportSettings,
  loadFinanceReportSettingsSync,
  saveFinanceReportSettings
} from '../../types/financeReportSettings';
import { subscribeLibrarySync } from '../../utils/crossTabSync';
import {
  DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  PaymentChannel,
  PaymentMethodOption,
  ProcurementMasterSettings,
  loadProcurementMasterSettings,
  loadProcurementMasterSettingsSync,
  mapPaymentMethodCodeToChannel,
  saveProcurementMasterSettings
} from '../../types/acquisitionFinance';

interface ReportFinanceSettingsViewProps {
  activeSubItemId?: string;
  onSelectSubItemId?: (id: string) => void;
  onNotify?: (message: string, isError?: boolean) => void;
}

type ActiveSection = 'rpt_set_cashflow' | 'rpt_set_billing' | 'rpt_set_categories';

export const ReportFinanceSettingsView: React.FC<ReportFinanceSettingsViewProps> = ({
  activeSubItemId = 'rpt_set_cashflow',
  onSelectSubItemId,
  onNotify
}) => {
  const activeSection: ActiveSection =
    activeSubItemId === 'rpt_set_billing' || activeSubItemId === 'rpt_set_categories'
      ? activeSubItemId
      : 'rpt_set_cashflow';

  const [settings, setSettings] = useState<FinanceReportSettings>(() =>
    loadFinanceReportSettingsSync()
  );
  const [masterSettings, setMasterSettings] = useState<ProcurementMasterSettings>(() =>
    loadProcurementMasterSettingsSync()
  );
  const [isSaving, setIsSaving] = useState(false);

  // Category CRUD state (synced directly with ProcurementMasterSettings used by CashFlow & POS)
  const [newIncomeCat, setNewIncomeCat] = useState('');
  const [newExpenseCat, setNewExpenseCat] = useState('');
  const [editingCat, setEditingCat] = useState<{
    type: 'accountCategories' | 'expenseCategories';
    index: number;
    value: string;
  } | null>(null);

  const [newMethodName, setNewMethodName] = useState('');
  const [newMethodChannel, setNewMethodChannel] = useState<PaymentChannel>('transfer');
  const [editingMethodId, setEditingMethodId] = useState<string | null>(null);
  const [editingMethodName, setEditingMethodName] = useState('');
  const [editingMethodChannel, setEditingMethodChannel] = useState<PaymentChannel>('cash');

  useEffect(() => {
    let mounted = true;
    loadFinanceReportSettings({ forceRefresh: true }).then(loaded => {
      if (mounted) setSettings(loaded);
    });
    loadProcurementMasterSettings().then(loaded => {
      if (mounted) setMasterSettings(loaded);
    });
    const onSettingsUpdated = () => {
      if (mounted) setSettings(loadFinanceReportSettingsSync());
    };
    window.addEventListener(FINANCE_REPORT_SETTINGS_EVENT, onSettingsUpdated);
    const unsubCrossTab = subscribeLibrarySync((topic) => {
      if (topic !== 'finance_settings') return;
      loadFinanceReportSettings({ forceRefresh: true }).then(loaded => {
        if (mounted) setSettings(loaded);
      });
    });
    return () => {
      mounted = false;
      window.removeEventListener(FINANCE_REPORT_SETTINGS_EVENT, onSettingsUpdated);
      unsubCrossTab();
    };
  }, []);

  const handleSaveFinanceSettings = async () => {
    setIsSaving(true);
    try {
      const ok = await saveFinanceReportSettings(settings);
      onNotify?.(
        ok
          ? 'บันทึกการตั้งค่ากระแสเงินสดและเอกสารการเงินลงฐานข้อมูล Supabase เรียบร้อยแล้ว'
          : 'บันทึกการตั้งค่าในเครื่องแล้ว แต่ไม่สามารถบันทึกลงฐานข้อมูล Supabase ได้',
        !ok
      );
    } catch {
      onNotify?.('เกิดข้อผิดพลาดในการบันทึกการตั้งค่า', true);
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    setSettings(DEFAULT_FINANCE_REPORT_SETTINGS);
    const ok = await saveFinanceReportSettings(DEFAULT_FINANCE_REPORT_SETTINGS);
    onNotify?.(
      ok
        ? 'คืนค่ามาตรฐานการตั้งค่ากระแสเงินสดและเอกสารการเงินลงฐานข้อมูล Supabase เรียบร้อยแล้ว'
        : 'คืนค่าเริ่มต้นในเครื่องแล้ว แต่ไม่สามารถบันทึกลงฐานข้อมูล Supabase ได้',
      !ok
    );
  };

  const persistMaster = async (next: ProcurementMasterSettings, msg: string) => {
    setMasterSettings(next);
    const ok = await saveProcurementMasterSettings(next);
    onNotify?.(
      ok ? `${msg} (บันทึกลงฐานข้อมูล Supabase แล้ว)` : `${msg} (บันทึกในเครื่องแล้ว แต่ซิงค์ Supabase ไม่สำเร็จ)`,
      !ok
    );
  };

  const handleAddStringCategory = async (
    key: 'accountCategories' | 'expenseCategories',
    rawValue: string
  ) => {
    const val = rawValue.trim();
    if (!val) return;
    if (masterSettings[key].includes(val)) {
      onNotify?.(`มีรายการ "${val}" อยู่ในระบบแล้ว`, true);
      return;
    }
    const next: ProcurementMasterSettings = {
      ...masterSettings,
      [key]: [...masterSettings[key], val]
    };
    if (key === 'accountCategories') setNewIncomeCat('');
    else setNewExpenseCat('');
    await persistMaster(
      next,
      `เพิ่ม${key === 'accountCategories' ? 'หมวดหมู่บัญชีรายรับ' : 'ประเภทค่าใช้จ่าย'} "${val}" เรียบร้อย`
    );
  };

  const handleSaveEditedCategory = async () => {
    if (!editingCat) return;
    const val = editingCat.value.trim();
    if (!val) return;
    const list = [...masterSettings[editingCat.type]];
    list[editingCat.index] = val;
    const next: ProcurementMasterSettings = {
      ...masterSettings,
      [editingCat.type]: list
    };
    setEditingCat(null);
    await persistMaster(next, 'อัปเดตชื่อหมวดหมู่เรียบร้อยแล้ว');
  };

  const handleDeleteStringCategory = async (
    key: 'accountCategories' | 'expenseCategories',
    idx: number
  ) => {
    if (masterSettings[key].length <= 1) {
      onNotify?.('ต้องมีอย่างน้อย 1 รายการในหมวดหมู่นี้', true);
      return;
    }
    const list = masterSettings[key].filter((_, i) => i !== idx);
    await persistMaster(
      { ...masterSettings, [key]: list },
      'ลบรายการหมวดหมู่เรียบร้อยแล้ว'
    );
  };

  const handleAddPaymentMethod = async () => {
    const label = newMethodName.trim();
    if (!label) return;
    const suffix = Date.now().toString(36);
    const code =
      newMethodChannel === 'cash'
        ? `cash_${suffix}`
        : newMethodChannel === 'qr'
        ? `qr_${suffix}`
        : newMethodChannel === 'cheque'
        ? `cheque_${suffix}`
        : `bank_transfer_${suffix}`;
    const newItem: PaymentMethodOption = {
      id: `pm_${suffix}`,
      code,
      label
    };
    const next: ProcurementMasterSettings = {
      ...masterSettings,
      paymentMethods: [...masterSettings.paymentMethods, newItem]
    };
    setNewMethodName('');
    await persistMaster(next, `เพิ่มวิธีชำระเงิน "${label}" เรียบร้อย`);
  };

  const handleSaveEditMethod = async (id: string) => {
    const label = editingMethodName.trim();
    if (!label) return;
    const next: ProcurementMasterSettings = {
      ...masterSettings,
      paymentMethods: masterSettings.paymentMethods.map(m => {
        if (m.id !== id) return m;
        const currentChannel = mapPaymentMethodCodeToChannel(m.code);
        const nextCode =
          currentChannel === editingMethodChannel
            ? m.code
            : editingMethodChannel === 'cash'
            ? `cash_${m.id}`
            : editingMethodChannel === 'qr'
            ? `qr_${m.id}`
            : editingMethodChannel === 'cheque'
            ? `cheque_${m.id}`
            : `bank_transfer_${m.id}`;
        return { ...m, label, code: nextCode };
      })
    };
    setEditingMethodId(null);
    await persistMaster(next, 'แก้ไขวิธีชำระเงินเรียบร้อย');
  };

  const handleDeletePaymentMethod = async (id: string) => {
    if (masterSettings.paymentMethods.length <= 1) {
      onNotify?.('ต้องมีวิธีชำระเงินอย่างน้อย 1 ช่องทาง', true);
      return;
    }
    const next: ProcurementMasterSettings = {
      ...masterSettings,
      paymentMethods: masterSettings.paymentMethods.filter(m => m.id !== id)
    };
    await persistMaster(next, 'ลบวิธีชำระเงินเรียบร้อย');
  };

  const handleResetCategories = async () => {
    const next: ProcurementMasterSettings = {
      ...masterSettings,
      accountCategories: [...DEFAULT_PROCUREMENT_MASTER_SETTINGS.accountCategories],
      expenseCategories: [...DEFAULT_PROCUREMENT_MASTER_SETTINGS.expenseCategories],
      paymentMethods: DEFAULT_PROCUREMENT_MASTER_SETTINGS.paymentMethods.map(m => ({ ...m }))
    };
    await persistMaster(next, 'คืนค่ามาตรฐานหมวดหมู่บัญชีและวิธีชำระเงินเรียบร้อยแล้ว');
  };

  const beYear = new Date().getFullYear() + 543;

  return (
    <div className="space-y-5">
      {/* Section Header & Quick Section Switcher */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              {activeSection === 'rpt_set_cashflow' && (
                <>
                  <Wallet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  ตั้งค่ากระแสเงินสดและปิดงบ (Cash Flow & Daily Closing)
                </>
              )}
              {activeSection === 'rpt_set_billing' && (
                <>
                  <Receipt className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                  ตั้งค่าเอกสารการเงิน (POS & Billing)
                </>
              )}
              {activeSection === 'rpt_set_categories' && (
                <>
                  <CreditCard className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  หมวดหมู่บัญชี รายรับ-รายจ่าย และช่องทางการชำระเงิน
                </>
              )}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {activeSection === 'rpt_set_cashflow' &&
                'กำหนดค่าเริ่มต้นสำหรับเงินทอนประจำวัน เงื่อนไขตรวจสอบผลต่างปิดรอบ การซิงค์ค่าปรับสมาชิก และรูปแบบเอกสารสรุปรายรับ'}
              {activeSection === 'rpt_set_billing' &&
                'กำหนดรหัสเลขที่เอกสารอัตโนมัติ (Running Number) ค่าดำเนินการมาตรฐาน ข้อมูลบัญชีรับโอน/พร้อมเพย์ และหมายเหตุท้ายใบแจ้งหนี้-ใบเสร็จรับเงิน'}
              {activeSection === 'rpt_set_categories' &&
                'จัดการตัวเลือกหมวดหมู่รายรับ ประเภทค่าใช้จ่าย และวิธีชำระเงินที่ใช้ร่วมกันในหน้ากระแสเงินสดและเอกสารการเงิน (POS & Billing)'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'rpt_set_cashflow', label: 'กระแสเงินสด & ปิดงบ', icon: Wallet },
                { id: 'rpt_set_billing', label: 'เอกสารการเงิน (POS)', icon: Receipt },
                { id: 'rpt_set_categories', label: 'หมวดหมู่ & ช่องทางชำระ', icon: CreditCard }
              ] as const
            ).map(tab => {
              const Icon = tab.icon;
              const isActive = activeSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectSubItemId?.(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition cursor-pointer border ${
                    isActive
                      ? 'bg-slate-900 dark:bg-indigo-600 text-white border-slate-900 dark:border-indigo-500 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* SECTION 1: CASH FLOW & DAILY CLOSING SETTINGS */}
      {activeSection === 'rpt_set_cashflow' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          <div className="xl:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 p-6 shadow-xs space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                พารามิเตอร์ปิดรอบเงินสดประจำวันและการซิงค์รายรับ
              </h3>
              <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/60 px-2.5 py-1 rounded-lg">
                มีผลทันทีกับหน้ากระแสเงินสดและปิดงบ
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  เงินทอนตั้งต้นประจำวัน (Default Opening Float - บาท)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settings.defaultOpeningFloat}
                  onChange={e =>
                    setSettings(prev => ({
                      ...prev,
                      defaultOpeningFloat: Math.max(0, Number(e.target.value || 0))
                    }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  ยอดเงินทอนตั้งต้นในลิ้นชักที่ระบบกรอกให้โดยอัตโนมัติในหน้าปิดรอบประจำวัน
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  เกณฑ์แจ้งเตือนผลต่างเงินสด/เงินโอน (บาท)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settings.varianceAlertThreshold}
                  onChange={e =>
                    setSettings(prev => ({
                      ...prev,
                      varianceAlertThreshold: Math.max(0, Number(e.target.value || 0))
                    }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  ระบุ 0 หากต้องการให้ตรวจสอบทุกผลต่าง (ขาด/เกิน) ก่อนบันทึกปิดรอบ
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  คำนำหน้าเลขที่เอกสารสรุปรายรับ (Archive Prefix)
                </label>
                <input
                  type="text"
                  maxLength={8}
                  value={settings.fineSummaryPrefix}
                  onChange={e =>
                    setSettings(prev => ({
                      ...prev,
                      fineSummaryPrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '')
                    }))
                  }
                  placeholder="FNS"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  ตัวอย่างเลขที่เอกสาร:{' '}
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                    {settings.fineSummaryPrefix || 'FNS'}-{beYear}-0001
                  </span>
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  ตำแหน่งผู้ตรวจสอบ / ผู้อนุมัติปิดรอบ
                </label>
                <input
                  type="text"
                  value={settings.closingApproverTitle}
                  onChange={e =>
                    setSettings(prev => ({ ...prev, closingApproverTitle: e.target.value }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.requireNoteOnVariance}
                  onChange={e =>
                    setSettings(prev => ({ ...prev, requireNoteOnVariance: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <div>
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    บังคับระบุหมายเหตุชี้แจงเมื่อยอดปิดรอบมีผลต่าง (ขาด/เกิน)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    ป้องกันการบันทึกปิดรอบโดยไม่ชี้แจงสาเหตุ เมื่อยอดนับจริงต่างจากยอดระบบเกินเกณฑ์ที่กำหนด
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.autoSyncMemberFines}
                  onChange={e =>
                    setSettings(prev => ({ ...prev, autoSyncMemberFines: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <div>
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    ซิงค์ข้อมูลรับชำระค่าปรับสมาชิกเข้ารายรับกระแสเงินสดอัตโนมัติ
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    เมื่อเปิดหน้ากระแสเงินสด ระบบจะดึงรายการรับชำระค่าปรับจากระบบยืม-คืนมาบันทึกเป็นรายรับให้อัตโนมัติ
                  </div>
                </div>
              </label>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                ข้อความหมายเหตุท้ายเอกสารสรุปรายรับ / ประวัติรายการย้อนหลัง (PDF / พิมพ์)
              </label>
              <textarea
                rows={2}
                value={settings.fineSummaryFooterNote}
                onChange={e =>
                  setSettings(prev => ({ ...prev, fineSummaryFooterNote: e.target.value }))
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={handleResetDefaults}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                คืนค่ามาตรฐาน
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSaveFinanceSettings}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 shadow-xs transition cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {isSaving ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่ากระแสเงินสดและปิดงบ'}
              </button>
            </div>
          </div>

          {/* Right Summary Card */}
          <div className="bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 p-5 space-y-4 h-fit">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
              <Info className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              สรุปค่าที่จะแสดงในหน้ากระแสเงินสด
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between py-2 border-b border-slate-200/70 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">เงินทอนตั้งต้น</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  ฿{Number(settings.defaultOpeningFloat || 0).toLocaleString('th-TH', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-200/70 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">เกณฑ์ผลต่างเตือน</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  ±฿{Number(settings.varianceAlertThreshold || 0).toLocaleString('th-TH', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-200/70 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">รูปแบบเลขเอกสารสรุป</span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  {settings.fineSummaryPrefix || 'FNS'}-{beYear}-0001
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-200/70 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">บังคับหมายเหตุผลต่าง</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {settings.requireNoteOnVariance ? 'เปิดใช้งาน' : 'ไม่บังคับ'}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">ซิงค์ค่าปรับอัตโนมัติ</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {settings.autoSyncMemberFines ? 'เปิดใช้งาน' : 'ซิงค์ด้วยตนเอง'}
                </span>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
              <div className="font-bold text-slate-700 dark:text-slate-200 mb-1">
                ตัวอย่างท้ายเอกสารสรุปรายรับ:
              </div>
              {settings.fineSummaryFooterNote}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: POS & BILLING DOCUMENT SETTINGS */}
      {activeSection === 'rpt_set_billing' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          <div className="xl:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 p-6 shadow-xs space-y-6">
            {/* Running Number & Standard Fees */}
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  เลขที่เอกสารอัตโนมัติ (Running Number) และค่าธรรมเนียมมาตรฐาน
                </h3>
                <span className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800/60 px-2.5 py-1 rounded-lg">
                  POS & Billing
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    คำนำหน้าใบแจ้งหนี้ / ค่าปรับ
                  </label>
                  <input
                    type="text"
                    maxLength={8}
                    value={settings.noticePrefix}
                    onChange={e =>
                      setSettings(prev => ({
                        ...prev,
                        noticePrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '')
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono font-bold text-slate-900 dark:text-slate-100"
                  />
                  <p className="text-[11px] text-slate-500 mt-1 font-mono">
                    {settings.noticePrefix || 'INV'}-{beYear}-0001
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    คำนำหน้าใบแจ้งหนังสือหาย/ชำรุด
                  </label>
                  <input
                    type="text"
                    maxLength={8}
                    value={settings.lostNoticePrefix}
                    onChange={e =>
                      setSettings(prev => ({
                        ...prev,
                        lostNoticePrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '')
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono font-bold text-slate-900 dark:text-slate-100"
                  />
                  <p className="text-[11px] text-slate-500 mt-1 font-mono">
                    {settings.lostNoticePrefix || 'LIB'}-{beYear}-0001
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    คำนำหน้าใบเสร็จรับเงิน (e-Receipt)
                  </label>
                  <input
                    type="text"
                    maxLength={8}
                    value={settings.receiptPrefix}
                    onChange={e =>
                      setSettings(prev => ({
                        ...prev,
                        receiptPrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '')
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono font-bold text-slate-900 dark:text-slate-100"
                  />
                  <p className="text-[11px] text-slate-500 mt-1 font-mono">
                    {settings.receiptPrefix || 'RCP'}-{beYear}-0001
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    ค่าดำเนินการหนังสือหาย / ชำรุดมาตรฐาน (บาท)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={settings.defaultProcessingFee}
                    onChange={e =>
                      setSettings(prev => ({
                        ...prev,
                        defaultProcessingFee: Math.max(0, Number(e.target.value || 0))
                      }))
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    ระยะเวลาครบกำหนดชำระใบแจ้งหนี้เริ่มต้น (วัน)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={settings.defaultDueDays}
                    onChange={e =>
                      setSettings(prev => ({
                        ...prev,
                        defaultDueDays: Math.max(1, Math.min(365, Number(e.target.value || 14)))
                      }))
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Bank & PromptPay Info */}
            <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                ข้อมูลบัญชีธนาคาร / พร้อมเพย์สำหรับแสดงบนใบแจ้งหนี้และใบเสร็จ
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    ชื่อธนาคาร
                  </label>
                  <input
                    type="text"
                    value={settings.bankName}
                    onChange={e => setSettings(prev => ({ ...prev, bankName: e.target.value }))}
                    placeholder="เช่น ธนาคารกรุงไทย / ธนาคารอิสลามแห่งประเทศไทย"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    เลขที่บัญชีธนาคาร
                  </label>
                  <input
                    type="text"
                    value={settings.bankAccountNo}
                    onChange={e => setSettings(prev => ({ ...prev, bankAccountNo: e.target.value }))}
                    placeholder="เช่น 123-4-56789-0"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    ชื่อบัญชีรับชำระเงิน
                  </label>
                  <input
                    type="text"
                    value={settings.bankAccountName}
                    onChange={e =>
                      setSettings(prev => ({ ...prev, bankAccountName: e.target.value }))
                    }
                    placeholder="เช่น ห้องสมุดสถาบันการศึกษาอิบนุอับบาส"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    หมายเลขพร้อมเพย์ (PromptPay)
                  </label>
                  <input
                    type="text"
                    value={settings.promptPayId}
                    onChange={e => setSettings(prev => ({ ...prev, promptPayId: e.target.value }))}
                    placeholder="เบอร์โทรศัพท์ หรือ เลขประจำตัวผู้เสียภาษี 13 หลัก"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Policy & Footer Notes */}
            <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                นโยบายยกเลิก/ลดหย่อน และข้อความหมายเหตุท้ายเอกสาร
              </h3>

              <label className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.requireApproverForWaiverVoid}
                  onChange={e =>
                    setSettings(prev => ({
                      ...prev,
                      requireApproverForWaiverVoid: e.target.checked
                    }))
                  }
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <div>
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    บังคับระบุชื่อผู้อนุมัติและเหตุผลทุกครั้งเมื่อลดหย่อนค่าปรับหรือยกเลิกใบเสร็จ
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    ช่วยให้มีหลักฐานตรวจสอบย้อนหลัง (Audit Trail) ครบถ้วนสำหรับการตรวจบัญชี
                  </div>
                </div>
              </label>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  ข้อความหมายเหตุท้ายใบแจ้งหนี้ / ใบแจ้งค่าปรับ
                </label>
                <textarea
                  rows={2}
                  value={settings.noticeFooterNote}
                  onChange={e =>
                    setSettings(prev => ({ ...prev, noticeFooterNote: e.target.value }))
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  ข้อความหมายเหตุท้ายใบเสร็จรับเงิน (Official Receipt / e-Receipt)
                </label>
                <textarea
                  rows={2}
                  value={settings.receiptFooterNote}
                  onChange={e =>
                    setSettings(prev => ({ ...prev, receiptFooterNote: e.target.value }))
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={handleResetDefaults}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                คืนค่ามาตรฐาน
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSaveFinanceSettings}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 shadow-xs transition cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {isSaving ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่าเอกสารการเงิน'}
              </button>
            </div>
          </div>

          {/* Right Preview Card */}
          <div className="bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 p-5 space-y-4 h-fit">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
              <Receipt className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              ตัวอย่างข้อมูลบนเอกสาร POS & Billing
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1.5 border-b border-slate-200/70 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">เลขใบแจ้งหนี้</span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {settings.noticePrefix || 'INV'}-{beYear}-0001
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-200/70 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">เลขแจ้งหาย/ชำรุด</span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {settings.lostNoticePrefix || 'LIB'}-{beYear}-0001
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-200/70 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">เลขใบเสร็จรับเงิน</span>
                <span className="font-mono font-bold text-indigo-700 dark:text-indigo-400">
                  {settings.receiptPrefix || 'RCP'}-{beYear}-0001
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-200/70 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">ค่าดำเนินการหาย/ชำรุด</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  ฿{Number(settings.defaultProcessingFee || 0).toLocaleString('th-TH', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-slate-500 dark:text-slate-400">กำหนดชำระเริ่มต้น</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {settings.defaultDueDays} วัน
                </span>
              </div>
            </div>

            {(settings.bankName || settings.bankAccountNo || settings.promptPayId) && (
              <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-indigo-200/70 dark:border-indigo-800/60 text-[11px] space-y-1 text-slate-700 dark:text-slate-200">
                <div className="font-bold text-indigo-700 dark:text-indigo-300">
                  ช่องทางโอนชำระที่จะพิมพ์บนเอกสาร:
                </div>
                {settings.bankName && <div>ธนาคาร: {settings.bankName}</div>}
                {settings.bankAccountNo && (
                  <div>
                    เลขที่บัญชี: <span className="font-mono font-semibold">{settings.bankAccountNo}</span>
                  </div>
                )}
                {settings.bankAccountName && <div>ชื่อบัญชี: {settings.bankAccountName}</div>}
                {settings.promptPayId && (
                  <div>
                    พร้อมเพย์: <span className="font-mono font-semibold">{settings.promptPayId}</span>
                  </div>
                )}
              </div>
            )}

            <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 space-y-2">
              <div>
                <div className="font-bold text-slate-700 dark:text-slate-200">ท้ายใบแจ้งหนี้:</div>
                <div>{settings.noticeFooterNote}</div>
              </div>
              <div className="pt-2 border-t border-slate-100 dark:border-slate-700">
                <div className="font-bold text-slate-700 dark:text-slate-200">ท้ายใบเสร็จรับเงิน:</div>
                <div>{settings.receiptFooterNote}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: ACCOUNT CATEGORIES, EXPENSE CATEGORIES & PAYMENT METHODS */}
      {activeSection === 'rpt_set_categories' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Income Account Categories */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  หมวดหมู่บัญชี (รายรับ)
                  <span className="text-xs font-normal text-slate-400">
                    ({masterSettings.accountCategories.length} รายการ)
                  </span>
                </h3>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newIncomeCat}
                  onChange={e => setNewIncomeCat(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddStringCategory('accountCategories', newIncomeCat);
                    }
                  }}
                  placeholder="เพิ่มหมวดหมู่รายรับ เช่น ค่าปรับเกินกำหนด..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => handleAddStringCategory('accountCategories', newIncomeCat)}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  เพิ่ม
                </button>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-xl overflow-hidden">
                {masterSettings.accountCategories.map((cat, idx) => {
                  const isEditing =
                    editingCat?.type === 'accountCategories' && editingCat.index === idx;
                  return (
                    <div
                      key={`${cat}_${idx}`}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    >
                      {isEditing ? (
                        <input
                          type="text"
                          value={editingCat.value}
                          onChange={e =>
                            setEditingCat(prev => (prev ? { ...prev, value: e.target.value } : null))
                          }
                          className="flex-1 px-2.5 py-1 rounded-lg border border-emerald-400 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                          autoFocus
                        />
                      ) : (
                        <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                          {idx + 1}. {cat}
                        </span>
                      )}
                      <div className="flex items-center gap-1 shrink-0">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={handleSaveEditedCategory}
                              className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCat(null)}
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingCat({
                                  type: 'accountCategories',
                                  index: idx,
                                  value: cat
                                })
                              }
                              className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteStringCategory('accountCategories', idx)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Expense Categories */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  ประเภทค่าใช้จ่าย (รายจ่าย)
                  <span className="text-xs font-normal text-slate-400">
                    ({masterSettings.expenseCategories.length} รายการ)
                  </span>
                </h3>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newExpenseCat}
                  onChange={e => setNewExpenseCat(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddStringCategory('expenseCategories', newExpenseCat);
                    }
                  }}
                  placeholder="เพิ่มประเภทค่าใช้จ่าย เช่น ค่าซ่อมแซมหนังสือ..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => handleAddStringCategory('expenseCategories', newExpenseCat)}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  เพิ่ม
                </button>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-xl overflow-hidden">
                {masterSettings.expenseCategories.map((cat, idx) => {
                  const isEditing =
                    editingCat?.type === 'expenseCategories' && editingCat.index === idx;
                  return (
                    <div
                      key={`${cat}_${idx}`}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    >
                      {isEditing ? (
                        <input
                          type="text"
                          value={editingCat.value}
                          onChange={e =>
                            setEditingCat(prev => (prev ? { ...prev, value: e.target.value } : null))
                          }
                          className="flex-1 px-2.5 py-1 rounded-lg border border-rose-400 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                          autoFocus
                        />
                      ) : (
                        <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                          {idx + 1}. {cat}
                        </span>
                      )}
                      <div className="flex items-center gap-1 shrink-0">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={handleSaveEditedCategory}
                              className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCat(null)}
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingCat({
                                  type: 'expenseCategories',
                                  index: idx,
                                  value: cat
                                })
                              }
                              className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteStringCategory('expenseCategories', idx)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Payment Methods */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                วิธีชำระเงิน (Payment Methods) สำหรับหน้ากระแสเงินสดและออกใบเสร็จ POS
              </h3>
              <button
                type="button"
                onClick={handleResetCategories}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                คืนค่ามาตรฐานหมวดหมู่ทั้งหมด
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newMethodName}
                onChange={e => setNewMethodName(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddPaymentMethod();
                  }
                }}
                placeholder="ชื่อวิธีชำระเงิน เช่น โอนผ่านพร้อมเพย์โรงเรียน..."
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
              <select
                value={newMethodChannel}
                onChange={e =>
                  setNewMethodChannel(e.target.value as PaymentChannel)
                }
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100"
              >
                <option value="cash">ช่องทาง: เงินสด (Cash)</option>
                <option value="transfer">ช่องทาง: โอนเงินธนาคาร (Transfer)</option>
                <option value="qr">ช่องทาง: QR Payment</option>
                <option value="cheque">ช่องทาง: สั่งจ่ายเช็ค (Cheque)</option>
              </select>
              <button
                type="button"
                onClick={handleAddPaymentMethod}
                className="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                เพิ่มวิธีชำระเงิน
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-xl overflow-hidden">
              {masterSettings.paymentMethods.map(m => {
                const isEditing = editingMethodId === m.id;
                const mappedChannel = mapPaymentMethodCodeToChannel(m.code);
                const channelBadge =
                  mappedChannel === 'cash'
                    ? 'เงินสด'
                    : mappedChannel === 'qr'
                    ? 'QR Payment'
                    : mappedChannel === 'cheque'
                    ? 'สั่งจ่ายเช็ค'
                    : 'โอนเงินธนาคาร';
                return (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  >
                    {isEditing ? (
                      <div className="flex flex-1 flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={editingMethodName}
                          onChange={e => setEditingMethodName(e.target.value)}
                          className="flex-1 min-w-[180px] px-2.5 py-1 rounded-lg border border-amber-400 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                        />
                        <select
                          value={editingMethodChannel}
                          onChange={e =>
                            setEditingMethodChannel(e.target.value as PaymentChannel)
                          }
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100"
                        >
                          <option value="cash">เงินสด</option>
                          <option value="transfer">โอนเงินธนาคาร</option>
                          <option value="qr">QR Payment</option>
                          <option value="cheque">สั่งจ่ายเช็ค</option>
                        </select>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2.5">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                          {channelBadge}
                        </span>
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                          {m.label}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400">
                          ({m.code})
                        </span>
                      </div>
                    )}

                    <div className="flex items-center gap-1 shrink-0">
                      {isEditing ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSaveEditMethod(m.id)}
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingMethodId(null)}
                            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMethodId(m.id);
                              setEditingMethodName(m.label);
                              setEditingMethodChannel(mappedChannel);
                            }}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePaymentMethod(m.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

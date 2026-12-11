import React, { useEffect, useState } from 'react';
import {
  Check,
  CreditCard,
  Edit3,
  FolderKanban,
  PackageCheck,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  Trash2,
  Wallet,
  X
} from 'lucide-react';
import {
  DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  PaymentMethodOption,
  ProcurementMasterSettings,
  ReceiptConditionOption,
  loadProcurementMasterSettings,
  saveProcurementMasterSettings
} from '../../types/acquisitionFinance';

interface ProcurementMasterSettingsViewProps {
  activeSubItemId?: string;
  onNotify: (msg: string, isError?: boolean) => void;
}

type ActiveSectionKey =
  | 'receiptConditions'
  | 'accountCategories'
  | 'expenseCategories'
  | 'budgetCategories'
  | 'paymentMethods';

const SUB_ITEM_TO_SECTION: Record<string, ActiveSectionKey> = {
  sys_proc_receipt_conditions: 'receiptConditions',
  sys_proc_account_categories: 'accountCategories',
  sys_proc_expense_categories: 'expenseCategories',
  sys_proc_budget_categories: 'budgetCategories',
  sys_proc_payment_methods: 'paymentMethods'
};

const TONE_LABELS: Record<ReceiptConditionOption['tone'], { label: string; textClass: string; swatch: string }> = {
  emerald: { label: 'เขียว (สมบูรณ์)', textClass: 'text-emerald-700 dark:text-emerald-300', swatch: '#059669' },
  amber: { label: 'เหลืองอำพัน (รอ/บางส่วน)', textClass: 'text-amber-700 dark:text-amber-300', swatch: '#d97706' },
  rose: { label: 'แดง (ชำรุด/เคลม)', textClass: 'text-rose-600 dark:text-rose-400', swatch: '#dc2626' },
  indigo: { label: 'น้ำเงินคราม (ตรวจสอบ)', textClass: 'text-indigo-700 dark:text-indigo-300', swatch: '#4f46e5' },
  slate: { label: 'เทา (ทั่วไป)', textClass: 'text-slate-700 dark:text-slate-200', swatch: '#475569' }
};

export const ProcurementMasterSettingsView: React.FC<ProcurementMasterSettingsViewProps> = ({
  activeSubItemId,
  onNotify
}) => {
  const [settings, setSettings] = useState<ProcurementMasterSettings>(() => {
    try {
      const raw = localStorage.getItem('iab_acq_master_settings');
      if (raw) {
        return { ...DEFAULT_PROCUREMENT_MASTER_SETTINGS, ...JSON.parse(raw) };
      }
    } catch {}
    return DEFAULT_PROCUREMENT_MASTER_SETTINGS;
  });

  const activeSection: ActiveSectionKey =
    (activeSubItemId && SUB_ITEM_TO_SECTION[activeSubItemId]) || 'receiptConditions';

  // Condition Add / Edit state
  const [condEditingId, setCondEditingId] = useState<string | null>(null);
  const [condLabel, setCondLabel] = useState('');
  const [condCode, setCondCode] = useState('');
  const [condTone, setCondTone] = useState<ReceiptConditionOption['tone']>('emerald');
  const [condDesc, setCondDesc] = useState('');

  // Simple String List Add / Edit state (accountCategories, expenseCategories, budgetCategories)
  const [stringInput, setStringInput] = useState('');
  const [editingStringIdx, setEditingStringIdx] = useState<number | null>(null);
  const [editingStringVal, setEditingStringVal] = useState('');

  // Payment Method Add / Edit state
  const [pmEditingId, setPmEditingId] = useState<string | null>(null);
  const [pmCode, setPmCode] = useState('');
  const [pmLabel, setPmLabel] = useState('');

  useEffect(() => {
    let active = true;
    loadProcurementMasterSettings().then(loaded => {
      if (active) setSettings(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setEditingStringIdx(null);
    setEditingStringVal('');
    setStringInput('');
    setCondEditingId(null);
    setPmEditingId(null);
  }, [activeSection]);

  const persistSettings = async (next: ProcurementMasterSettings, message: string) => {
    setSettings(next);
    const ok = await saveProcurementMasterSettings(next);
    onNotify(
      ok ? `${message} (บันทึกลงฐานข้อมูล Supabase แล้ว)` : `${message} (บันทึกในเครื่องแล้ว แต่ซิงค์ Supabase ไม่สำเร็จ)`,
      !ok
    );
  };

  const handleResetAll = async () => {
    await persistSettings(
      DEFAULT_PROCUREMENT_MASTER_SETTINGS,
      'คืนค่าข้อมูลหลักงานจัดหา/จัดซื้อเป็นค่าเริ่มต้นเรียบร้อยแล้ว'
    );
  };

  // --- 1. Receipt Conditions CRUD ---
  const handleSaveCondition = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = condLabel.trim();
    if (!label) return;
    const code =
      condCode.trim() ||
      `cond_${Date.now().toString(36)}`;

    let nextList: ReceiptConditionOption[];
    if (condEditingId) {
      nextList = settings.receiptConditions.map(c =>
        c.id === condEditingId
          ? { ...c, code, label, tone: condTone, description: condDesc.trim() }
          : c
      );
    } else {
      nextList = [
        ...settings.receiptConditions,
        {
          id: `cond_${Date.now()}`,
          code,
          label,
          tone: condTone,
          description: condDesc.trim()
        }
      ];
    }
    await persistSettings(
      { ...settings, receiptConditions: nextList },
      condEditingId ? 'แก้ไขสภาพทรัพยากรตรวจรับเรียบร้อยแล้ว' : 'เพิ่มสภาพทรัพยากรตรวจรับเรียบร้อยแล้ว'
    );
    setCondEditingId(null);
    setCondLabel('');
    setCondCode('');
    setCondTone('emerald');
    setCondDesc('');
  };

  const handleDeleteCondition = async (id: string) => {
    if (settings.receiptConditions.length <= 1) {
      onNotify('ต้องมีสภาพทรัพยากรอย่างน้อย 1 รายการในระบบ', true);
      return;
    }
    const nextList = settings.receiptConditions.filter(c => c.id !== id);
    await persistSettings(
      { ...settings, receiptConditions: nextList },
      'ลบรายการสภาพทรัพยากรเรียบร้อยแล้ว'
    );
  };

  // --- 2, 3, 4. String Category Lists CRUD ---
  const getStringList = (key: 'accountCategories' | 'expenseCategories' | 'budgetCategories') =>
    settings[key];

  const handleAddStringItem = async (
    key: 'accountCategories' | 'expenseCategories' | 'budgetCategories',
    e: React.FormEvent
  ) => {
    e.preventDefault();
    const val = stringInput.trim();
    if (!val) return;
    const current = getStringList(key);
    if (current.includes(val)) {
      onNotify('มีรายการนี้อยู่ในระบบแล้ว', true);
      return;
    }
    await persistSettings(
      { ...settings, [key]: [...current, val] },
      `เพิ่มรายการ "${val}" เรียบร้อยแล้ว`
    );
    setStringInput('');
  };

  const handleSaveEditedStringItem = async (
    key: 'accountCategories' | 'expenseCategories' | 'budgetCategories',
    idx: number
  ) => {
    const val = editingStringVal.trim();
    if (!val) return;
    const current = [...getStringList(key)];
    current[idx] = val;
    await persistSettings(
      { ...settings, [key]: current },
      `แก้ไขรายการเป็น "${val}" เรียบร้อยแล้ว`
    );
    setEditingStringIdx(null);
    setEditingStringVal('');
  };

  const handleDeleteStringItem = async (
    key: 'accountCategories' | 'expenseCategories' | 'budgetCategories',
    idx: number
  ) => {
    const current = getStringList(key);
    if (current.length <= 1) {
      onNotify('ต้องมีรายการอย่างน้อย 1 รายการในหมวดนี้', true);
      return;
    }
    const removed = current[idx];
    const nextList = current.filter((_, i) => i !== idx);
    await persistSettings(
      { ...settings, [key]: nextList },
      `ลบรายการ "${removed}" เรียบร้อยแล้ว`
    );
  };

  // --- 5. Payment Methods CRUD ---
  const handleSavePaymentMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = pmLabel.trim();
    if (!label) return;
    const code = pmCode.trim() || `pm_${Date.now().toString(36)}`;
    let nextList: PaymentMethodOption[];
    if (pmEditingId) {
      nextList = settings.paymentMethods.map(m =>
        m.id === pmEditingId ? { ...m, code, label } : m
      );
    } else {
      nextList = [
        ...settings.paymentMethods,
        { id: `pm_${Date.now()}`, code, label }
      ];
    }
    await persistSettings(
      { ...settings, paymentMethods: nextList },
      pmEditingId ? 'แก้ไขวิธีชำระเงินเรียบร้อยแล้ว' : 'เพิ่มวิธีชำระเงินเรียบร้อยแล้ว'
    );
    setPmEditingId(null);
    setPmCode('');
    setPmLabel('');
  };

  const handleDeletePaymentMethod = async (id: string) => {
    if (settings.paymentMethods.length <= 1) {
      onNotify('ต้องมีวิธีชำระเงินอย่างน้อย 1 รายการ', true);
      return;
    }
    const nextList = settings.paymentMethods.filter(m => m.id !== id);
    await persistSettings(
      { ...settings, paymentMethods: nextList },
      'ลบวิธีชำระเงินเรียบร้อยแล้ว'
    );
  };

  const sectionTabs: Array<{
    key: ActiveSectionKey;
    label: string;
    count: number;
    icon: React.ReactNode;
  }> = [
    {
      key: 'receiptConditions',
      label: 'สภาพทรัพยากรตรวจรับ / ใบส่ง',
      count: settings.receiptConditions.length,
      icon: <PackageCheck className="w-4 h-4" />
    },
    {
      key: 'accountCategories',
      label: 'หมวดหมู่บัญชี (รายรับ)',
      count: settings.accountCategories.length,
      icon: <Receipt className="w-4 h-4" />
    },
    {
      key: 'expenseCategories',
      label: 'ประเภทค่าใช้จ่าย',
      count: settings.expenseCategories.length,
      icon: <Wallet className="w-4 h-4" />
    },
    {
      key: 'budgetCategories',
      label: 'ประเภทโครงการ',
      count: settings.budgetCategories.length,
      icon: <FolderKanban className="w-4 h-4" />
    },
    {
      key: 'paymentMethods',
      label: 'วิธีชำระเงิน (หลักฐานจ่ายเงิน)',
      count: settings.paymentMethods.length,
      icon: <CreditCard className="w-4 h-4" />
    }
  ];

  const stringSectionMeta: Record<
    'accountCategories' | 'expenseCategories' | 'budgetCategories',
    { title: string; placeholder: string; hint: string }
  > = {
    accountCategories: {
      title: 'หมวดหมู่บัญชี (รายรับ / สมุดบัญชี)',
      placeholder: 'เช่น ค่าปรับหนังสือชำรุด, รายได้ค่าเช่าห้องประชุม',
      hint: 'ใช้ในตัวเลือกหมวดหมู่บัญชีของหน้ารายรับ-รายจ่าย และเชื่อมต่อกับหมวดค่าปรับหนังสืออัตโนมัติ'
    },
    expenseCategories: {
      title: 'ประเภทค่าใช้จ่ายห้องสมุด',
      placeholder: 'เช่น ค่าลิขสิทธิ์ฐานข้อมูลออนไลน์, ค่าอบรมบุคลากร',
      hint: 'ใช้ในแบบฟอร์มบันทึกรายจ่าย ตัวเลือกหมวดงบประมาณโครงการส่งเสริมการอ่านห้องสมุดมีชีวิต และตัวกรองงานจัดหาและการเงิน'
    },
    budgetCategories: {
      title: 'ประเภทโครงการ (แผนพัฒนาคุณภาพการศึกษา 2569–2571)',
      placeholder: 'เช่น โครงการส่งเสริมการอ่านห้องสมุดมีชีวิต, โครงการพัฒนาภูมิทัศน์สถานศึกษา',
      hint: 'ดึงข้อมูลชื่อโครงการจากแผนพัฒนาคุณภาพการศึกษา พ.ศ. 2569–2571 ใช้เป็นตัวเลือกโครงการและตัวกรองในงานจัดหาทรัพยากรและการควบคุมงบประมาณประจำปี'
    }
  };

  const activeTabMeta = sectionTabs.find(t => t.key === activeSection) || sectionTabs[0];

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs">
        {/* Header */}
        <div className="p-5 bg-slate-50/70 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
              <span className="p-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 text-white inline-flex items-center justify-center shrink-0">
                {activeTabMeta.icon}
              </span>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {activeTabMeta.label}
              </h3>
              <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                ({activeTabMeta.count} รายการ)
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              จัดการงานจัดหา/จัดซื้อ — เพิ่ม ลบ หรือแก้ไขตัวเลือกหลักในหมวดนี้ มีผลทันทีในงานจัดหาทรัพยากรสารสนเทศทั้งหมด
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetAll}
              className="px-3.5 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>คืนค่าเริ่มต้น</span>
            </button>
            <button
              type="button"
              onClick={() =>
                persistSettings(settings, 'บันทึกการตั้งค่างานจัดหา/จัดซื้อลงฐานข้อมูลเรียบร้อยแล้ว')
              }
              className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer shadow-xs whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              <span>บันทึกทั้งหมด</span>
            </button>
          </div>
        </div>

        {/* Active Section Body */}
        <div className="p-5 space-y-5">
          {/* SECTION 1: สภาพทรัพยากรของรายการตรวจรับ / ใบส่ง */}
          {activeSection === 'receiptConditions' && (
            <div className="space-y-4">
              <form
                onSubmit={handleSaveCondition}
                className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700/80 grid grid-cols-1 md:grid-cols-12 gap-3 items-end text-xs"
              >
                <div className="md:col-span-3">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    ชื่อสภาพทรัพยากร *
                  </label>
                  <input
                    type="text"
                    required
                    value={condLabel}
                    onChange={e => setCondLabel(e.target.value)}
                    placeholder="เช่น ครบถ้วนสมบูรณ์ / หน้าปกยับเล็กน้อย"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    รหัสอ้างอิง (Code)
                  </label>
                  <input
                    type="text"
                    value={condCode}
                    onChange={e => setCondCode(e.target.value)}
                    placeholder="เช่น complete"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-mono"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    โทนสีสถานะ
                  </label>
                  <select
                    value={condTone}
                    onChange={e => setCondTone(e.target.value as ReceiptConditionOption['tone'])}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  >
                    {Object.entries(TONE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-3">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    คำอธิบายเพิ่มเติม
                  </label>
                  <input
                    type="text"
                    value={condDesc}
                    onChange={e => setCondDesc(e.target.value)}
                    placeholder="รายละเอียดประกอบการตรวจรับ"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="md:col-span-2 flex gap-2">
                  <button
                    type="submit"
                    className="flex-1 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{condEditingId ? 'อัปเดต' : 'เพิ่มรายการ'}</span>
                  </button>
                  {condEditingId && (
                    <button
                      type="button"
                      onClick={() => {
                        setCondEditingId(null);
                        setCondLabel('');
                        setCondCode('');
                        setCondTone('emerald');
                        setCondDesc('');
                      }}
                      className="px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </form>

              <div className="overflow-x-auto border border-slate-200 dark:border-slate-700/80 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-500 dark:text-slate-400 font-semibold">
                      <th className="py-2.5 px-4">ลำดับ</th>
                      <th className="py-2.5 px-4">รหัส (Code)</th>
                      <th className="py-2.5 px-4">ชื่อสภาพทรัพยากร</th>
                      <th className="py-2.5 px-4">คำอธิบาย</th>
                      <th className="py-2.5 px-4 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {settings.receiptConditions.map((cond, idx) => {
                      const toneMeta = TONE_LABELS[cond.tone] || TONE_LABELS.slate;
                      return (
                        <tr key={cond.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">{cond.code}</td>
                          <td className={`py-2.5 px-4 font-bold ${toneMeta.textClass}`}>
                            {cond.label}
                          </td>
                          <td className="py-2.5 px-4 text-slate-500 dark:text-slate-400">{cond.description || '—'}</td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setCondEditingId(cond.id);
                                  setCondLabel(cond.label);
                                  setCondCode(cond.code);
                                  setCondTone(cond.tone);
                                  setCondDesc(cond.description || '');
                                }}
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer transition"
                                title="แก้ไขสภาพทรัพยากร"
                                aria-label="แก้ไขสภาพทรัพยากร"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCondition(cond.id)}
                                className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md cursor-pointer"
                                title="ลบสภาพทรัพยากร"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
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

          {/* SECTIONS 2, 3, 4: หมวดหมู่บัญชี / ประเภทค่าใช้จ่าย / หมวดหมู่งบประมาณ */}
          {(activeSection === 'accountCategories' ||
            activeSection === 'expenseCategories' ||
            activeSection === 'budgetCategories') && (
            <div className="space-y-4">
              <form
                onSubmit={e => handleAddStringItem(activeSection, e)}
                className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end text-xs"
              >
                <div className="flex-1">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    เพิ่ม{stringSectionMeta[activeSection].title}
                  </label>
                  <input
                    type="text"
                    required
                    value={stringInput}
                    onChange={e => setStringInput(e.target.value)}
                    placeholder={stringSectionMeta[activeSection].placeholder}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    {stringSectionMeta[activeSection].hint}
                  </p>
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap h-[38px]"
                >
                  <Plus className="w-4 h-4" />
                  <span>เพิ่มรายการ</span>
                </button>
              </form>

              <div className="overflow-x-auto border border-slate-200 dark:border-slate-700/80 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-500 dark:text-slate-400 font-semibold">
                      <th className="py-2.5 px-4 w-20">ลำดับ</th>
                      <th className="py-2.5 px-4">ชื่อรายการ</th>
                      <th className="py-2.5 px-4 text-right w-48">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {getStringList(activeSection).map((item, idx) => (
                      <tr key={`${activeSection}_${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-4">
                          {editingStringIdx === idx ? (
                            <input
                              type="text"
                              value={editingStringVal}
                              onChange={e => setEditingStringVal(e.target.value)}
                              className="w-full max-w-md px-3 py-1.5 border border-amber-400 rounded-lg text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none"
                              autoFocus
                            />
                          ) : (
                            <span className="font-semibold text-slate-800 dark:text-slate-100">{item}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {editingStringIdx === idx ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleSaveEditedStringItem(activeSection, idx)}
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-md font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Check className="w-3 h-3" /> บันทึก
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingStringIdx(null);
                                    setEditingStringVal('');
                                  }}
                                  className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-md font-medium cursor-pointer"
                                >
                                  ยกเลิก
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingStringIdx(idx);
                                    setEditingStringVal(item);
                                  }}
                                  className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer transition"
                                  title="แก้ไขรายการ"
                                  aria-label="แก้ไขรายการ"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteStringItem(activeSection, idx)}
                                  className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md cursor-pointer"
                                  title="ลบรายการ"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SECTION 5: วิธีชำระเงินของหลักฐานการจ่ายเงิน */}
          {activeSection === 'paymentMethods' && (
            <div className="space-y-4">
              <form
                onSubmit={handleSavePaymentMethod}
                className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700/80 grid grid-cols-1 md:grid-cols-12 gap-3 items-end text-xs"
              >
                <div className="md:col-span-6">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    ชื่อวิธีชำระเงิน *
                  </label>
                  <input
                    type="text"
                    required
                    value={pmLabel}
                    onChange={e => setPmLabel(e.target.value)}
                    placeholder="เช่น โอนเงินผ่านธนาคารกรุงไทย / บัตรเครดิตหน่วยงาน"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    รหัสอ้างอิง (Code)
                  </label>
                  <input
                    type="text"
                    value={pmCode}
                    onChange={e => setPmCode(e.target.value)}
                    placeholder="เช่น bank_transfer"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-mono"
                  />
                </div>
                <div className="md:col-span-3 flex gap-2">
                  <button
                    type="submit"
                    className="flex-1 px-3 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-bold inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{pmEditingId ? 'อัปเดตวิธีชำระ' : 'เพิ่มวิธีชำระเงิน'}</span>
                  </button>
                  {pmEditingId && (
                    <button
                      type="button"
                      onClick={() => {
                        setPmEditingId(null);
                        setPmCode('');
                        setPmLabel('');
                      }}
                      className="px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </form>

              <div className="overflow-x-auto border border-slate-200 dark:border-slate-700/80 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-500 dark:text-slate-400 font-semibold">
                      <th className="py-2.5 px-4 w-20">ลำดับ</th>
                      <th className="py-2.5 px-4">รหัส (Code)</th>
                      <th className="py-2.5 px-4">ชื่อวิธีชำระเงิน</th>
                      <th className="py-2.5 px-4 text-right w-48">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {settings.paymentMethods.map((pm, idx) => (
                      <tr key={pm.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">{pm.code}</td>
                        <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100">{pm.label}</td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setPmEditingId(pm.id);
                                setPmCode(pm.code);
                                setPmLabel(pm.label);
                              }}
                              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer transition"
                              title="แก้ไขวิธีชำระเงิน"
                              aria-label="แก้ไขวิธีชำระเงิน"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePaymentMethod(pm.id)}
                              className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md cursor-pointer"
                              title="ลบวิธีชำระเงิน"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
        </div>
      </div>
    </div>
  );
};

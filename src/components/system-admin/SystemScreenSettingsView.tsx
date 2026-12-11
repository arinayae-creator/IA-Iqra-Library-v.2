import React, { useEffect, useState } from 'react';
import {
  Image as ImageIcon,
  Layout,
  Monitor,
  Palette,
  RotateCcw,
  Save,
  Sparkles,
  Type,
  Upload,
  X
} from 'lucide-react';
import {
  DEFAULT_SYSTEM_SCREEN_CONFIG,
  SystemFontFamily,
  SystemLandingTabOption,
  SystemLayoutTemplate,
  SystemScreenConfig,
  loadPortalConfigFromDb,
  savePortalConfigToDb
} from '../../types/systemAdminPortal';
import defaultBannerImg from '../../assets/images/library_header_banner_1795332126353.jpg';

interface SystemScreenSettingsViewProps {
  activeSubItemId?: string;
  onNotify: (msg: string, isError?: boolean) => void;
}

const TEMPLATE_PRESETS: Array<{
  id: SystemLayoutTemplate;
  name: string;
  desc: string;
  patch: Partial<SystemScreenConfig>;
}> = [
  {
    id: 'classic_portal',
    name: 'มาตรฐานห้องสมุด (Classic Portal)',
    desc: 'แบนเนอร์กรมท่า แถบเมนูบนสีขาว Sidebar กรมท่าเข้ม',
    patch: {
      layoutTemplate: 'classic_portal',
      accentTheme: 'amber',
      customAccentColor: '#d97706',
      utilityBarBgColor: '#2b52a7',
      bannerOverlayColor: '#121629',
      headerBgColor: '#ffffff',
      sidebarTheme: 'dark_navy',
      sidebarBgColor: '#161a2d',
      pageBgColor: '#f8fafc',
      surfaceBgColor: '#ffffff',
      textPrimaryColor: '#1e293b'
    }
  },
  {
    id: 'academic_blue',
    name: 'วิชาการน้ำเงินสถาบัน (Academic Blue)',
    desc: 'เน้นโทนสีคราม-น้ำเงินวิชาการ คมชัดเป็นทางการ',
    patch: {
      layoutTemplate: 'academic_blue',
      accentTheme: 'indigo',
      customAccentColor: '#4f46e5',
      utilityBarBgColor: '#1e3a8a',
      bannerOverlayColor: '#0f172a',
      headerBgColor: '#ffffff',
      sidebarTheme: 'indigo_deep',
      sidebarBgColor: '#1e1b4b',
      pageBgColor: '#f1f5f9',
      surfaceBgColor: '#ffffff',
      textPrimaryColor: '#0f172a'
    }
  },
  {
    id: 'modern_card',
    name: 'ร่วมสมัยมรกต (Modern Emerald)',
    desc: 'โทนเขียวมรกตสะอาดตา พื้นหลังอ่อนโยนอ่านสบาย',
    patch: {
      layoutTemplate: 'modern_card',
      accentTheme: 'emerald',
      customAccentColor: '#059669',
      utilityBarBgColor: '#065f46',
      bannerOverlayColor: '#064e3b',
      headerBgColor: '#ffffff',
      sidebarTheme: 'slate_charcoal',
      sidebarBgColor: '#1e293b',
      pageBgColor: '#f4f7f6',
      surfaceBgColor: '#ffffff',
      textPrimaryColor: '#1e293b'
    }
  },
  {
    id: 'minimal_editorial',
    name: 'มินิมอลเรียบหรู (Minimal Editorial)',
    desc: 'โทนเทาเข้ม-ครีมเรียบหรู เน้นความเด่นของหนังสือ',
    patch: {
      layoutTemplate: 'minimal_editorial',
      accentTheme: 'slate',
      customAccentColor: '#0f172a',
      utilityBarBgColor: '#1e293b',
      bannerOverlayColor: '#18181b',
      headerBgColor: '#fafaf9',
      sidebarTheme: 'slate_charcoal',
      sidebarBgColor: '#18181b',
      pageBgColor: '#f5f5f4',
      surfaceBgColor: '#ffffff',
      textPrimaryColor: '#1c1917'
    }
  }
];

const ACCENT_OPTIONS: Array<{
  id: SystemScreenConfig['accentTheme'];
  label: string;
  swatch: string;
  desc: string;
}> = [
  { id: 'amber', label: 'เหลืองอำพัน (Amber)', swatch: '#d97706', desc: 'โทนมาตรฐานห้องสมุด' },
  { id: 'indigo', label: 'น้ำเงินคราม (Indigo)', swatch: '#4f46e5', desc: 'โทนวิชาการทันสมัย' },
  { id: 'emerald', label: 'เขียวมรกต (Emerald)', swatch: '#059669', desc: 'โทนสะอาดสดใส' },
  { id: 'slate', label: 'เทาเข้มทางการ (Slate)', swatch: '#0f172a', desc: 'โทนมินิมอลคมชัด' },
  { id: 'custom', label: 'กำหนดสีเอง (Custom)', swatch: '#e11d48', desc: 'เลือกสีเน้นหลักได้อิสระ' }
];

const SIDEBAR_OPTIONS: Array<{
  id: SystemScreenConfig['sidebarTheme'];
  label: string;
  bg: string;
}> = [
  { id: 'dark_navy', label: 'กรมท่าเข้ม (#161a2d)', bg: '#161a2d' },
  { id: 'slate_charcoal', label: 'เทาชาร์โคล (#1e293b)', bg: '#1e293b' },
  { id: 'indigo_deep', label: 'ครามเข้ม (#1e1b4b)', bg: '#1e1b4b' },
  { id: 'custom', label: 'กำหนดสีเอง', bg: '#0f172a' }
];

const FONT_OPTIONS: Array<{ id: SystemFontFamily; label: string; sample: string }> = [
  { id: 'Prompt', label: 'Prompt (พร้อม — ค่าเริ่มต้น โค้งมนร่วมสมัย)', sample: 'ระบบห้องสมุดอัจฉริยะ IAB Library' },
  { id: 'Kanit', label: 'Kanit (คณิต — ทันสมัย อ่านง่าย)', sample: 'ระบบห้องสมุดอัจฉริยะ IAB Library' },
  { id: 'Sarabun', label: 'Sarabun (สารบรรณ — ราชการ/วิชาการ)', sample: 'ระบบห้องสมุดอัจฉริยะ IAB Library' },
  { id: 'Noto Sans Thai', label: 'Noto Sans Thai (มาตรฐานสากลคมชัด)', sample: 'ระบบห้องสมุดอัจฉริยะ IAB Library' },
  { id: 'IBM Plex Sans Thai', label: 'IBM Plex Sans Thai (เรียบหรูอ่านตารางชัด)', sample: 'ระบบห้องสมุดอัจฉริยะ IAB Library' }
];

const LANDING_TAB_OPTIONS: Array<{ value: SystemLandingTabOption; label: string }> = [
  { value: 'home', label: '1. หน้าแรก (พอร์ทัล / OPAC / สถิติเข้าใช้)' },
  { value: 'circulation', label: '2. ยืม-คืนหนังสือ' },
  { value: 'members', label: '3. จัดการสมาชิก' },
  { value: 'admin', label: '4. จัดการหนังสือ (รายการทั้งหมด)' },
  { value: 'catalog', label: '5. จัดการหนังสือ: หนังสือทั้งหมด (Catalog)' },
  { value: 'cover_scanner', label: '6. จัดการหนังสือ: สแกนหน้าปก AI' },
  { value: 'marc21', label: '7. จัดการหนังสือ: สร้าง MARC 21 AI' },
  { value: 'acquisition', label: '8. งานจัดหาทรัพยากรสารสนเทศ' },
  { value: 'system_admin', label: '9. งานดูแลระบบ (ตั้งค่าหลัก)' },
  { value: 'procurement_settings', label: '10. งานดูแลระบบ: จัดการงานจัดหา/จัดซื้อ' },
  { value: 'articles_news', label: '11. งานดูแลระบบ: จัดการบทความ/ข่าวสาร' },
  { value: 'opac_settings', label: '12. งานดูแลระบบ: ตั้งค่าหน้า OPAC' },
  { value: 'system_screen', label: '13. งานดูแลระบบ: หน้าจอระบบ' },
  { value: 'notifications', label: '14. งานดูแลระบบ: จัดการแจ้งเตือน' },
  { value: 'reports', label: '15. รายงาน (Reports)' }
];

export const SystemScreenSettingsView: React.FC<SystemScreenSettingsViewProps> = ({
  activeSubItemId = 'scr_theme',
  onNotify
}) => {
  const [config, setConfig] = useState<SystemScreenConfig>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_screen_settings');
      if (saved) return { ...DEFAULT_SYSTEM_SCREEN_CONFIG, ...JSON.parse(saved) };
    } catch {}
    return DEFAULT_SYSTEM_SCREEN_CONFIG;
  });

  useEffect(() => {
    let active = true;
    loadPortalConfigFromDb<SystemScreenConfig>(
      'system_screen_settings',
      'iab_sys_screen_settings',
      DEFAULT_SYSTEM_SCREEN_CONFIG
    ).then(loaded => {
      if (active && loaded) {
        setConfig({ ...DEFAULT_SYSTEM_SCREEN_CONFIG, ...loaded });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const applyConfigLive = (nextConfig: SystemScreenConfig) => {
    setConfig(nextConfig);
    try {
      localStorage.setItem('iab_sys_screen_settings', JSON.stringify(nextConfig));
      window.dispatchEvent(new CustomEvent('iab_system_screen_updated', { detail: nextConfig }));
    } catch {}
  };

  const handleSave = async () => {
    const ok = await savePortalConfigToDb(
      'system_screen_settings',
      'iab_sys_screen_settings',
      config,
      'iab_system_screen_updated'
    );
    onNotify(
      ok
        ? 'บันทึกการตั้งค่าหน้าจอระบบลงฐานข้อมูล Supabase และปรับใช้กับหน้าเว็บแล้ว'
        : 'บันทึกในเครื่องแล้ว แต่ไม่สามารถบันทึกลงฐานข้อมูล Supabase ได้',
      !ok
    );
  };

  const handleReset = async () => {
    setConfig(DEFAULT_SYSTEM_SCREEN_CONFIG);
    const ok = await savePortalConfigToDb(
      'system_screen_settings',
      'iab_sys_screen_settings',
      DEFAULT_SYSTEM_SCREEN_CONFIG,
      'iab_system_screen_updated'
    );
    onNotify(
      ok
        ? 'คืนค่าการตั้งค่าหน้าจอระบบเป็นค่าเริ่มต้นและบันทึกลงฐานข้อมูล Supabase เรียบร้อยแล้ว'
        : 'คืนค่าเริ่มต้นในเครื่องแล้ว แต่ไม่สามารถบันทึกลงฐานข้อมูล Supabase ได้',
      !ok
    );
  };

  const handleImageUpload = (
    file: File,
    field: 'bannerImageUrl' | 'bannerLogoUrl',
    label: string
  ) => {
    if (!file.type.startsWith('image/')) {
      onNotify('กรุณาเลือกไฟล์รูปภาพ (JPG, PNG, WEBP, SVG) เท่านั้น', true);
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      onNotify('ขนาดไฟล์ภาพต้องไม่เกิน 4 MB', true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      applyConfigLive({ ...config, [field]: dataUrl });
      onNotify(`อัปโหลด${label}เรียบร้อยแล้ว (กด "บันทึกหน้าจอระบบ" เพื่อบันทึกลงฐานข้อมูล)`);
    };
    reader.readAsDataURL(file);
  };

  const widgetToggles: Array<{ key: keyof SystemScreenConfig; label: string; desc: string }> = [
    { key: 'showHeaderLogo', label: 'แสดงโลโก้ห้องสมุดบนแบนเนอร์', desc: 'แสดงรูปภาพโลโก้ประจำหน่วยงานที่ฝั่งซ้ายของแบนเนอร์ส่วนหัว' },
    { key: 'showHeaderTitle', label: 'แสดงชื่อห้องสมุดและคำอธิบายบนแบนเนอร์', desc: 'แสดงหัวข้อหลัก คำอธิบายรอง และข้อความมาตรฐานบนแบนเนอร์' },
    { key: 'showMarc21PreviewBadge', label: 'แสดงเมนู MARC21 (Preview) ในแท็บ Preview', desc: 'แสดงลิงก์ทางลัดเปิดระบบ MARC21 Preview ในเมนู Preview ด้านบน' },
    { key: 'showSupabaseSyncButton', label: 'แสดงปุ่มซิงค์ฐานข้อมูล Supabase ในแท็บ Preview', desc: 'แสดงจำนวนรายการหนังสือและปุ่มซิงค์ข้อมูลในเมนู Preview ด้านบน' },
    { key: 'showRoleSwitcher', label: 'แสดงเมนูสลับบทบาท (Dropdown บทบาท) ด้านบน', desc: 'แสดงเมนูดรอปดาวน์เปลี่ยนบทบาทผู้ใช้งานบนแถบ Utility ด้านบนสุด' },
    { key: 'enableAiCoverScanner', label: 'เปิดใช้งานเมนูสแกนหน้าปกด้วย AI', desc: 'แสดงเมนูสแกนปกหนังสืออัตโนมัติในกลุ่มจัดการหนังสือ' },
    { key: 'showFooter', label: 'แสดงแถบข้อความท้ายหน้าจอระบบ (Footer)', desc: 'แสดงข้อความลิขสิทธิ์และข้อมูลติดต่อหน่วยงานที่ส่วนล่างของทุกหน้า' }
  ];

  const effectiveSection = activeSubItemId === 'scr_widgets' ? 'scr_widgets' : 'scr_theme';

  const colorPickers: Array<{
    key: keyof SystemScreenConfig;
    label: string;
    hint: string;
  }> = [
    { key: 'customAccentColor', label: 'สีเน้นหลักของระบบ (Primary Accent)', hint: 'สีปุ่มหลัก แท็บที่เลือก และจุดเน้นสำคัญ' },
    { key: 'utilityBarBgColor', label: 'สีแถบ Utility ด้านบนสุด (บทบาท / Preview / ภาษา)', hint: 'สีแถบบนสุดที่วางเมนูบทบาท Preview และธงเปลี่ยนภาษา' },
    { key: 'bannerOverlayColor', label: 'สีพื้น/โทนทาบแบนเนอร์ส่วนหัว (Banner Overlay)', hint: 'สีโทนเข้มทาบภาพแบนเนอร์เพื่อให้อ่านตัวอักษรชัดเจน' },
    { key: 'headerBgColor', label: 'สีพื้นหลังแถบเมนูนำทาง (Navigation Bar)', hint: 'สีแถบเมนูหลักที่เรียงแท็บหนังสือ ยืม-คืน จัดการสมาชิก' },
    { key: 'sidebarBgColor', label: 'สีพื้นหลังแถบเมนูด้านข้าง (Sidebar)', hint: 'สีพื้นหลังเมนูซ้ายมือทุกโมดูล' },
    { key: 'pageBgColor', label: 'สีพื้นหลังหน้าจอหลัก (Page Canvas)', hint: 'สีพื้นหลังพื้นที่ทำงานหลักของเว็บไซต์' },
    { key: 'surfaceBgColor', label: 'สีพื้นหลังการ์ด/กล่องเนื้อหา (Card Surface)', hint: 'สีพื้นกล่องข้อมูลและตารางต่างๆ' },
    { key: 'textPrimaryColor', label: 'สีตัวอักษรหลัก (Primary Text)', hint: 'สีข้อความเนื้อหาหลักในระบบ' }
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs">
        {/* Top Action Bar */}
        <div className="p-5 bg-slate-50/70 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {effectiveSection === 'scr_widgets'
                ? 'การแสดงผลส่วนหัว ส่วนท้าย และตัวอย่างหน้าจอระบบ'
                : 'เท็มเพลตหน้าตาระบบ ข้อมูลหลัก แบนเนอร์ สี ฟอนต์ และขนาดตัวอักษร'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {effectiveSection === 'scr_widgets'
                ? 'เปิด/ปิดองค์ประกอบแถบด้านบน เมนู Preview สแกน AI ข้อความท้ายหน้าจอ และดูตัวอย่างโครงสร้างระบบ'
                : 'ปรับแต่งเท็มเพลต ข้อมูลหลักและอัปโหลดแบนเนอร์หน้าเว็บ สีทุกส่วนของระบบ ฟอนต์ ขนาดตัวอักษร และหน้าจอเริ่มต้น — เปลี่ยนแปลงแล้วมีผลต่อหน้าตาระบบทันที'}
            </p>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={handleReset}
              className="px-3.5 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>คืนค่าเริ่มต้น</span>
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer shadow-xs whitespace-nowrap shrink-0"
              style={{ backgroundColor: config.customAccentColor || '#d97706' }}
            >
              <Save className="w-4 h-4" />
              <span>บันทึกหน้าจอระบบ</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80">
              {effectiveSection === 'scr_theme' && (
                <>
                  {/* 1. System Layout Templates */}
                  <tr>
                    <td className="w-1/3 sm:w-80 py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-top">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                        <span>เท็มเพลตหน้าตาระบบ (Layout Template):</span>
                      </div>
                      <p className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-1">
                        เลือกเท็มเพลตสำเร็จรูปแล้วปรับสีหรือฟอนต์ต่อได้ทันที
                      </p>
                    </td>
                    <td className="py-4 px-5 align-middle">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-3xl">
                        {TEMPLATE_PRESETS.map(tpl => {
                          const active = config.layoutTemplate === tpl.id;
                          return (
                            <button
                              key={tpl.id}
                              type="button"
                              onClick={() =>
                                applyConfigLive({
                                  ...config,
                                  ...tpl.patch
                                })
                              }
                              className={`p-3.5 rounded-xl border text-left transition cursor-pointer flex items-start gap-3 ${
                                active
                                  ? 'border-slate-900 bg-slate-50 dark:bg-slate-800/60 ring-1 ring-slate-900'
                                  : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/70 dark:hover:bg-slate-800/70'
                              }`}
                            >
                              <div className="flex flex-col gap-1 shrink-0 mt-0.5">
                                <span
                                  className="w-6 h-2.5 rounded-xs border border-black/10"
                                  style={{ backgroundColor: tpl.patch.utilityBarBgColor }}
                                />
                                <span
                                  className="w-6 h-3.5 rounded-xs border border-black/10"
                                  style={{ backgroundColor: tpl.patch.sidebarBgColor }}
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">{tpl.name}</div>
                                <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                                  {tpl.desc}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </td>
                  </tr>

                  {/* 2. Main Info & Banner Upload */}
                  <tr>
                    <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-top">
                      <div className="flex items-center gap-2">
                        <ImageIcon className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                        <span>ข้อมูลหลัก & อัพโหลดแบนเนอร์หน้าเว็บ:</span>
                      </div>
                      <p className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-1">
                        กำหนดหัวข้อแบนเนอร์ คำอธิบาย โลโก้ และอัพโหลดภาพแบนเนอร์ส่วนหัว
                      </p>
                    </td>
                    <td className="py-4 px-5 align-middle space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-3xl text-xs">
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                            ชื่อหัวข้อบนแบนเนอร์หน้าเว็บ
                          </label>
                          <input
                            type="text"
                            value={config.bannerTitle}
                            onChange={e => applyConfigLive({ ...config, bannerTitle: e.target.value })}
                            placeholder="เช่น IAB IQRA LIBRARY"
                            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                            ป้ายกำกับมาตรฐานบนแบนเนอร์
                          </label>
                          <input
                            type="text"
                            value={config.bannerBadgeText}
                            onChange={e =>
                              applyConfigLive({ ...config, bannerBadgeText: e.target.value })
                            }
                            placeholder="เช่น MARC 21 · OPAC · AI Cataloging"
                            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                            คำอธิบายรอง / ชื่อสถาบันบนแบนเนอร์
                          </label>
                          <input
                            type="text"
                            value={config.bannerSubtitle}
                            onChange={e =>
                              applyConfigLive({ ...config, bannerSubtitle: e.target.value })
                            }
                            placeholder="เช่น ระบบสืบค้นหนังสืออัจฉริยะจากหน้าปก · สถาบันการศึกษาอิบนุอับบาส"
                            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                          />
                        </div>
                      </div>

                      {/* Upload Banner Image + Height */}
                      <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-800/60 max-w-3xl space-y-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-800 dark:text-slate-100">ภาพพื้นหลังแบนเนอร์หน้าเว็บ (Header Banner)</span>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">ความสูงแบนเนอร์:</span>
                            <select
                              value={config.bannerHeightMode}
                              onChange={e =>
                                applyConfigLive({
                                  ...config,
                                  bannerHeightMode: e.target.value as SystemScreenConfig['bannerHeightMode']
                                })
                              }
                              className="px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-xs font-medium"
                            >
                              <option value="compact">กระชับ (Compact)</option>
                              <option value="standard">มาตรฐาน (Standard)</option>
                              <option value="tall">โปร่งกว้าง (Tall Hero)</option>
                            </select>
                          </div>
                        </div>

                        <div className="relative h-24 rounded-lg overflow-hidden border border-slate-300 dark:border-slate-600 bg-slate-900">
                          <img
                            src={config.bannerImageUrl || defaultBannerImg}
                            alt="ตัวอย่างภาพแบนเนอร์"
                            className="w-full h-full object-cover opacity-75"
                          />
                          <div
                            className="absolute inset-0 flex items-center justify-between px-4 text-white"
                            style={{ backgroundColor: `${config.bannerOverlayColor || '#121629'}99` }}
                          >
                            <div>
                              <div className="font-bold text-sm">{config.bannerTitle || 'IAB IQRA LIBRARY'}</div>
                              <div className="text-[11px] text-slate-200 line-clamp-1">
                                {config.bannerSubtitle}
                              </div>
                            </div>
                            {config.bannerImageUrl && (
                              <button
                                type="button"
                                onClick={() => applyConfigLive({ ...config, bannerImageUrl: '' })}
                                className="px-2.5 py-1 bg-rose-600/90 hover:bg-rose-500 text-white rounded-md text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <X className="w-3 h-3" /> ใช้ภาพมาตรฐาน
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2">
                          <label className="px-3.5 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                            <Upload className="w-3.5 h-3.5 text-amber-300" />
                            <span>อัพโหลดภาพแบนเนอร์จากเครื่อง</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={e => {
                                const file = e.target.files?.[0];
                                if (file) handleImageUpload(file, 'bannerImageUrl', 'ภาพแบนเนอร์');
                              }}
                            />
                          </label>
                          <input
                            type="text"
                            value={config.bannerImageUrl}
                            onChange={e =>
                              applyConfigLive({ ...config, bannerImageUrl: e.target.value })
                            }
                            placeholder="หรือวาง URL รูปภาพแบนเนอร์หน้าเว็บ (เว้นว่างเพื่อใช้ภาพมาตรฐาน)"
                            className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-xs"
                          />
                        </div>

                        {/* Logo Upload */}
                        <div className="pt-2 border-t border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center gap-2">
                          <label className="px-3 py-1.5 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-lg font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                            <Upload className="w-3.5 h-3.5" />
                            <span>อัพโหลดโลโก้ส่วนหัว</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={e => {
                                const file = e.target.files?.[0];
                                if (file) handleImageUpload(file, 'bannerLogoUrl', 'โลโก้ส่วนหัว');
                              }}
                            />
                          </label>
                          <input
                            type="text"
                            value={config.bannerLogoUrl}
                            onChange={e =>
                              applyConfigLive({ ...config, bannerLogoUrl: e.target.value })
                            }
                            placeholder="หรือวาง URL โลโก้ส่วนหัว (เว้นว่างเพื่อใช้โลโก้หลักจากตั้งค่าห้องสมุด)"
                            className="flex-1 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-xs"
                          />
                        </div>
                      </div>
                    </td>
                  </tr>

                  {/* 3. Primary Accent Theme + Custom Color Picker */}
                  <tr>
                    <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-top">
                      <div className="flex items-center gap-2">
                        <Palette className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                        <span>โทนสีเน้นหลักของระบบ (กำหนดสีเองได้):</span>
                      </div>
                    </td>
                    <td className="py-4 px-5 align-middle space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-w-3xl">
                        {ACCENT_OPTIONS.map(opt => {
                          const active = config.accentTheme === opt.id;
                          const swatchColor =
                            opt.id === 'custom' ? config.customAccentColor || opt.swatch : opt.swatch;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                applyConfigLive({
                                  ...config,
                                  accentTheme: opt.id,
                                  customAccentColor:
                                    opt.id === 'custom'
                                      ? config.customAccentColor || '#e11d48'
                                      : opt.swatch
                                })
                              }
                              className={`p-3 rounded-xl border text-left transition cursor-pointer flex items-start gap-2.5 ${
                                active
                                  ? 'border-slate-900 bg-slate-50 dark:bg-slate-800/60 ring-1 ring-slate-900 font-semibold'
                                  : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50/60 dark:hover:bg-slate-800/70'
                              }`}
                            >
                              <span
                                className="w-5 h-5 rounded-md shrink-0 mt-0.5 border border-black/10"
                                style={{ backgroundColor: swatchColor }}
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">{opt.label}</div>
                                <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">{opt.desc}</div>
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {/* Full System Colors Grid */}
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100 mb-2.5">
                          ตั้งค่าสีทุกส่วนของระบบอย่างละเอียด (เลือกสีได้อิสระ)
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-3xl">
                          {colorPickers.map(cp => {
                            const val = String(config[cp.key] || '#000000');
                            return (
                              <div
                                key={String(cp.key)}
                                className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-800/60 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                                    {cp.label}
                                  </div>
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                    {cp.hint}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <input
                                    type="color"
                                    value={val}
                                    onChange={e => {
                                      const patch: Partial<SystemScreenConfig> = {
                                        [cp.key]: e.target.value
                                      };
                                      if (cp.key === 'customAccentColor') {
                                        patch.accentTheme = 'custom';
                                      }
                                      if (cp.key === 'sidebarBgColor') {
                                        patch.sidebarTheme = 'custom';
                                      }
                                      applyConfigLive({ ...config, ...patch });
                                    }}
                                    className="w-8 h-8 rounded cursor-pointer border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 p-0.5"
                                  />
                                  <input
                                    type="text"
                                    value={val}
                                    onChange={e =>
                                      applyConfigLive({
                                        ...config,
                                        [cp.key]: e.target.value,
                                        ...(cp.key === 'customAccentColor'
                                          ? { accentTheme: 'custom' }
                                          : {}),
                                        ...(cp.key === 'sidebarBgColor'
                                          ? { sidebarTheme: 'custom' }
                                          : {})
                                      })
                                    }
                                    className="w-20 px-2 py-1 border border-slate-300 dark:border-slate-600 rounded-md font-mono text-[11px] bg-white dark:bg-slate-900"
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </td>
                  </tr>

                  {/* 4. Sidebar Quick Presets */}
                  <tr>
                    <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-top">
                      <div className="flex items-center gap-2">
                        <Layout className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                        <span>ชุดสีแถบเมนูด้านข้าง (Sidebar Preset):</span>
                      </div>
                    </td>
                    <td className="py-4 px-5 align-middle">
                      <div className="flex flex-wrap gap-2.5">
                        {SIDEBAR_OPTIONS.map(opt => {
                          const active = config.sidebarTheme === opt.id;
                          const swatchBg =
                            opt.id === 'custom' ? config.sidebarBgColor || opt.bg : opt.bg;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                applyConfigLive({
                                  ...config,
                                  sidebarTheme: opt.id,
                                  sidebarBgColor:
                                    opt.id === 'custom' ? config.sidebarBgColor || opt.bg : opt.bg
                                })
                              }
                              className={`px-3.5 py-2 rounded-xl border text-xs flex items-center gap-2.5 transition cursor-pointer ${
                                active
                                  ? 'border-slate-900 bg-slate-100 dark:bg-slate-800 font-bold text-slate-900 dark:text-slate-100'
                                  : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                              }`}
                            >
                              <span
                                className="w-4 h-4 rounded border border-white/20 shrink-0"
                                style={{ backgroundColor: swatchBg }}
                              />
                              <span>{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </td>
                  </tr>

                  {/* 5. Font Family & Font Size */}
                  <tr>
                    <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-top">
                      <div className="flex items-center gap-2">
                        <Type className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                        <span>ฟอนต์และขนาดตัวอักษรในระบบ:</span>
                      </div>
                      <p className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-1">
                        เปลี่ยนแบบอักษรและขนาดตัวอักษรพื้นฐานทั้งเว็บไซต์
                      </p>
                    </td>
                    <td className="py-4 px-5 align-middle space-y-3">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 max-w-3xl text-xs">
                        <div className="md:col-span-1 space-y-1">
                          <label className="text-slate-600 dark:text-slate-300 font-semibold block">
                            รูปแบบฟอนต์ (Font Family)
                          </label>
                          <select
                            value={config.fontFamily}
                            onChange={e =>
                              applyConfigLive({
                                ...config,
                                fontFamily: e.target.value as SystemFontFamily
                              })
                            }
                            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-medium text-slate-800 dark:text-slate-100"
                          >
                            {FONT_OPTIONS.map(f => (
                              <option key={f.id} value={f.id}>
                                {f.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-slate-600 dark:text-slate-300 font-semibold block">
                            ขนาดตัวอักษรหลัก ({config.baseFontSize}px)
                          </label>
                          <select
                            value={String(config.baseFontSize)}
                            onChange={e =>
                              applyConfigLive({
                                ...config,
                                baseFontSize: Number(e.target.value) || 14
                              })
                            }
                            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-medium text-slate-800 dark:text-slate-100"
                          >
                            <option value="13">13px (กะทัดรัด)</option>
                            <option value="14">14px (มาตรฐานแนะนำ)</option>
                            <option value="15">15px (อ่านสบายตา)</option>
                            <option value="16">16px (ขนาดใหญ่)</option>
                            <option value="18">18px (ใหญ่พิเศษ)</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-slate-600 dark:text-slate-300 font-semibold block">
                            สัดส่วนหัวข้อ (Heading Scale)
                          </label>
                          <select
                            value={config.headingScale}
                            onChange={e =>
                              applyConfigLive({
                                ...config,
                                headingScale: e.target.value as SystemScreenConfig['headingScale']
                              })
                            }
                            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-medium text-slate-800 dark:text-slate-100"
                          >
                            <option value="compact">กะทัดรัด (Compact)</option>
                            <option value="normal">สมดุลมาตรฐาน (Normal)</option>
                            <option value="large">โดดเด่น (Large)</option>
                          </select>
                        </div>
                      </div>

                      <div
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 max-w-3xl"
                        style={{
                          fontFamily: `'${config.fontFamily}', sans-serif`,
                          fontSize: `${config.baseFontSize}px`
                        }}
                      >
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                          ตัวอย่างการแสดงผลฟอนต์ ({config.fontFamily} · {config.baseFontSize}px):
                        </div>
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          ห้องสมุดสถาบันการศึกษาอิบนุอับบาส · IAB IQRA LIBRARY (0123456789)
                        </div>
                      </div>
                    </td>
                  </tr>

                  {/* 6. Default Landing Tab (ALL TABS) + Density + Date Format */}
                  <tr>
                    <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                      หน้าจอเริ่มต้นเมื่อเข้าสู่ระบบ (แสดงแท็บทั้งหมด), ความหนาแน่น และวันที่:
                    </td>
                    <td className="py-4 px-5 align-middle">
                      <div className="flex flex-wrap items-center gap-4 text-xs">
                        <div className="space-y-1 min-w-[260px]">
                          <span className="text-slate-600 dark:text-slate-300 font-semibold block text-[11px]">
                            หน้าจอเริ่มต้นเมื่อเข้าสู่ระบบ (ทุกแท็บในระบบ)
                          </span>
                          <select
                            value={config.defaultLandingTab}
                            onChange={e =>
                              applyConfigLive({
                                ...config,
                                defaultLandingTab: e.target.value as SystemLandingTabOption
                              })
                            }
                            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                          >
                            {LANDING_TAB_OPTIONS.map(opt => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <span className="text-slate-600 dark:text-slate-300 font-semibold block text-[11px]">
                            ความหนาแน่นตารางข้อมูล
                          </span>
                          <select
                            value={config.displayDensity}
                            onChange={e =>
                              applyConfigLive({
                                ...config,
                                displayDensity: e.target.value as SystemScreenConfig['displayDensity']
                              })
                            }
                            className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                          >
                            <option value="comfortable">มาตรฐาน (Comfortable)</option>
                            <option value="compact">กระชับ (Compact - แสดงแถวมาก)</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <span className="text-slate-600 dark:text-slate-300 font-semibold block text-[11px]">
                            รูปแบบแสดงวันที่ในระบบ
                          </span>
                          <select
                            value={config.dateDisplayFormat}
                            onChange={e =>
                              applyConfigLive({
                                ...config,
                                dateDisplayFormat: e.target.value as SystemScreenConfig['dateDisplayFormat']
                              })
                            }
                            className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                          >
                            <option value="buddhist_th">พุทธศักราช (พ.ศ. ไทย)</option>
                            <option value="christian_en">คริสต์ศักราช (ค.ศ. / ISO)</option>
                          </select>
                        </div>
                      </div>
                    </td>
                  </tr>
                </>
              )}

              {/* UI Widget Toggles */}
              {effectiveSection === 'scr_widgets' && (
                <>
                  {widgetToggles.map(row => {
                    const checked = Boolean(config[row.key]);
                    return (
                      <tr key={String(row.key)}>
                        <td className="py-3.5 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                          <div>{row.label}</div>
                          <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">{row.desc}</div>
                        </td>
                        <td className="py-3.5 px-5 align-middle">
                          <div className="flex items-center gap-6 text-xs">
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="radio"
                                name={`scr_${String(row.key)}`}
                                checked={checked}
                                onChange={() => applyConfigLive({ ...config, [row.key]: true })}
                                className="w-4 h-4 accent-amber-600 cursor-pointer"
                              />
                              <span className="font-semibold text-slate-800 dark:text-slate-100">แสดงผล</span>
                            </label>
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="radio"
                                name={`scr_${String(row.key)}`}
                                checked={!checked}
                                onChange={() => applyConfigLive({ ...config, [row.key]: false })}
                                className="w-4 h-4 accent-slate-600 cursor-pointer"
                              />
                              <span className="font-medium text-slate-600 dark:text-slate-300">ซ่อน</span>
                            </label>
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {/* Footer Text */}
                  <tr>
                    <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                      ข้อความแถบท้ายระบบ (System Footer Text):
                    </td>
                    <td className="py-4 px-5 align-middle">
                      <input
                        type="text"
                        value={config.footerText}
                        onChange={e => applyConfigLive({ ...config, footerText: e.target.value })}
                        className="w-full max-w-xl px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-amber-500"
                      />
                    </td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Layout Preview */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-3 shadow-xs">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
          <Monitor className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          <span>ตัวอย่างโครงสร้างหน้าจอระบบ (Live Screen Preview)</span>
        </div>
        <div
          className="rounded-xl border border-slate-300 dark:border-slate-600 overflow-hidden"
          style={{
            backgroundColor: config.pageBgColor,
            fontFamily: `'${config.fontFamily}', sans-serif`
          }}
        >
          {/* Mock Cobalt Utility Bar */}
          <div
            className="h-7 px-4 flex items-center justify-end gap-4 text-white text-[10px]"
            style={{ backgroundColor: config.utilityBarBgColor }}
          >
            {config.showRoleSwitcher && <span>บทบาท ▾</span>}
            <span>Preview ▾</span>
            <span>EN | TH</span>
          </div>

          {/* Mock Banner */}
          <div
            className="relative h-14 px-4 flex items-center justify-between text-white overflow-hidden"
            style={{ backgroundColor: config.bannerOverlayColor }}
          >
            <img
              src={config.bannerImageUrl || defaultBannerImg}
              alt=""
              className="absolute inset-0 w-full h-full object-cover opacity-35"
            />
            <div className="relative z-10 flex items-center gap-2.5">
              {config.showHeaderLogo && (
                <div className="w-7 h-7 rounded-md bg-white/95 dark:bg-slate-900/95 p-0.5 shrink-0" />
              )}
              {config.showHeaderTitle && (
                <div>
                  <div className="text-xs font-bold leading-tight">{config.bannerTitle}</div>
                  <div className="text-[10px] text-slate-200 line-clamp-1">
                    {config.bannerSubtitle}
                  </div>
                </div>
              )}
            </div>
            <span
              className="relative z-10 px-2.5 py-1 rounded text-[10px] font-bold text-white"
              style={{ backgroundColor: config.customAccentColor }}
            >
              สืบค้นหนังสือ
            </span>
          </div>

          {/* Mock Header Nav */}
          <div
            className="h-9 border-b border-slate-200 dark:border-slate-700/80 px-4 flex items-center justify-between text-[11px]"
            style={{ backgroundColor: config.headerBgColor, color: config.textPrimaryColor }}
          >
            <span className="font-bold">{config.bannerTitle}</span>
            <div className="flex items-center gap-3 text-[10px]">
              <span className="font-bold" style={{ color: config.customAccentColor }}>
                หนังสือทั้งหมด
              </span>
              <span>ยืม-คืน</span>
              <span>จัดการสมาชิก</span>
              <span>งานจัดหาฯ</span>
            </div>
          </div>

          {/* Mock Workspace Body */}
          <div className="flex h-32">
            <div
              className="w-40 p-3 text-white text-[11px] space-y-1.5 shrink-0"
              style={{ backgroundColor: config.sidebarBgColor }}
            >
              <div className="font-bold text-white/90 pb-1 border-b border-white/15">เมนูระบบ</div>
              <div
                className="px-2 py-1 rounded text-white font-semibold"
                style={{ backgroundColor: config.customAccentColor }}
              >
                หน้าจอเริ่มต้น
              </div>
              <div className="px-2 py-1 text-white/70">ยืม-คืนและสมาชิก</div>
            </div>
            <div className="flex-1 p-4 flex flex-col justify-between">
              <div
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-700/80 flex items-center justify-between"
                style={{ backgroundColor: config.surfaceBgColor, color: config.textPrimaryColor }}
              >
                <span className="text-xs font-bold">
                  หน้าแรก: {LANDING_TAB_OPTIONS.find(o => o.value === config.defaultLandingTab)?.label || config.defaultLandingTab}
                </span>
                <span
                  className="px-3 py-1 rounded-lg text-[11px] font-bold text-white"
                  style={{ backgroundColor: config.customAccentColor }}
                >
                  ปุ่มดำเนินการหลัก
                </span>
              </div>
              {config.showFooter && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-700/80 text-[10px] text-slate-500 dark:text-slate-400">
                  {config.footerText}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

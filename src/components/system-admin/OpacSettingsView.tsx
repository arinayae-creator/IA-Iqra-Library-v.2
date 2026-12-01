import React, { useEffect, useState } from 'react';
import { Globe, Save, RotateCcw, Search, BookOpen, ExternalLink } from 'lucide-react';
import {
  DEFAULT_OPAC_SETTINGS,
  OpacSettingsConfig,
  loadPortalConfigFromDb,
  savePortalConfigToDb
} from '../../types/systemAdminPortal';

interface OpacSettingsViewProps {
  activeSubItemId?: string;
  libraryOpacUrl?: string;
  onSyncOpacUrl?: (url: string) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const OpacSettingsView: React.FC<OpacSettingsViewProps> = ({
  activeSubItemId = 'opac_general',
  libraryOpacUrl,
  onSyncOpacUrl,
  onNotify
}) => {
  const [config, setConfig] = useState<OpacSettingsConfig>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_opac_settings');
      if (saved) return { ...DEFAULT_OPAC_SETTINGS, ...JSON.parse(saved) };
    } catch {}
    return {
      ...DEFAULT_OPAC_SETTINGS,
      ...(libraryOpacUrl ? { opacUrl: libraryOpacUrl } : {})
    };
  });

  useEffect(() => {
    let active = true;
    loadPortalConfigFromDb<OpacSettingsConfig>('opac_settings', 'iab_sys_opac_settings', DEFAULT_OPAC_SETTINGS).then(
      loaded => {
        if (active && loaded) {
          setConfig({ ...DEFAULT_OPAC_SETTINGS, ...loaded });
        }
      }
    );
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async () => {
    const ok = await savePortalConfigToDb('opac_settings', 'iab_sys_opac_settings', config, 'iab_opac_settings_updated');
    if (config.opacUrl) {
      onSyncOpacUrl?.(config.opacUrl);
    }
    onNotify(ok ? 'บันทึกการตั้งค่าหน้า OPAC ลงฐานข้อมูลเรียบร้อยแล้ว' : 'บันทึกการตั้งค่าหน้า OPAC เรียบร้อยแล้ว');
  };

  const handleReset = async () => {
    setConfig(DEFAULT_OPAC_SETTINGS);
    await savePortalConfigToDb('opac_settings', 'iab_sys_opac_settings', DEFAULT_OPAC_SETTINGS, 'iab_opac_settings_updated');
    onNotify('คืนค่าการตั้งค่าหน้า OPAC เป็นค่าเริ่มต้นแล้ว');
  };

  const toggleRows: Array<{
    key: keyof OpacSettingsConfig;
    label: string;
    description: string;
  }> = [
    {
      key: 'showSearchBar',
      label: 'แสดงแถบสืบค้นอัจฉริยะ (Smart Search Bar)',
      description: 'เปิดใช้งานช่องค้นหาชื่อเรื่อง ผู้แต่ง ISBN และเลขเรียกหนังสือบนหน้าหลัก OPAC'
    },
    {
      key: 'showRecommendedBooks',
      label: 'แสดงหมวดหนังสือแนะนำประจำห้องสมุด',
      description: 'ดึงรายการหนังสือที่ติดสถานะหนังสือแนะนำจากโมดูลจัดการหนังสือมาแสดงหน้าแรก'
    },
    {
      key: 'showNewArrivals',
      label: 'แสดงหมวดหนังสือเข้าใหม่ (New Arrivals)',
      description: 'แสดงหนังสือที่ลงทะเบียนเข้าห้องสมุดล่าสุดตามจำนวนวันที่กำหนด'
    },
    {
      key: 'showPopularBooks',
      label: 'แสดงรายการหนังสือยอดนิยม',
      description: 'จัดอันดับหนังสือที่มีสถิติการยืมสูงสุดบนพอร์ทัล OPAC'
    },
    {
      key: 'showNewsSection',
      label: 'แสดงบทความและข่าวสารประชาสัมพันธ์',
      description: 'เชื่อมโยงข่าวสารที่ตั้งค่าเผยแพร่จากแท็บ "จัดการบทความ/ข่าวสาร" อัตโนมัติ'
    },
    {
      key: 'showBookCovers',
      label: 'แสดงภาพหน้าปกหนังสือในผลลัพธ์การสืบค้น',
      description: 'แสดงรูปภาพปกหนังสือคู่กับข้อมูลบรรณานุกรม MARC 21'
    },
    {
      key: 'showAvailabilityBadge',
      label: 'แสดงสถานะคงเหลือบนชั้น (ว่าง / ถูกยืมออก)',
      description: 'แสดงสถานะตัวเล่มปัจจุบันและสถานที่จัดเก็บแบบเรียลไทม์'
    },
    {
      key: 'allowMemberLoginOnOpac',
      label: 'อนุญาตให้สมาชิกเข้าสู่ระบบ OPAC',
      description: 'สมาชิกใช้ Username และ Password เพื่อตรวจประวัติการยืมและยอดค่าปรับ'
    },
    {
      key: 'allowOnlineReservation',
      label: 'อนุญาตให้จองหนังสือออนไลน์ผ่านหน้า OPAC',
      description: 'สมาชิกสามารถกดจองหนังสือที่ถูกยืมออกเพื่อรับคิวเมื่อมีผู้ส่งคืน'
    },
    {
      key: 'allowOnlineRenewal',
      label: 'อนุญาตให้สมาชิกต่ออายุการยืมด้วยตนเอง',
      description: 'ขยายกำหนดส่งคืนหนังสือได้ตามเงื่อนไขสิทธิการยืมหากไม่มีผู้จองต่อ'
    }
  ];

  const effectiveSection =
    activeSubItemId === 'opac_display' || activeSubItemId === 'opac_member_preview'
      ? activeSubItemId
      : 'opac_general';

  const displayToggleKeys = new Set<keyof OpacSettingsConfig>([
    'showSearchBar',
    'showRecommendedBooks',
    'showNewArrivals',
    'showPopularBooks',
    'showNewsSection',
    'showBookCovers',
    'showAvailabilityBadge'
  ]);

  const memberToggleKeys = new Set<keyof OpacSettingsConfig>([
    'allowMemberLoginOnOpac',
    'allowOnlineReservation',
    'allowOnlineRenewal'
  ]);

  const activeToggleRows =
    effectiveSection === 'opac_display'
      ? toggleRows.filter(r => displayToggleKeys.has(r.key))
      : effectiveSection === 'opac_member_preview'
        ? toggleRows.filter(r => memberToggleKeys.has(r.key))
        : [];

  const sectionMeta =
    effectiveSection === 'opac_display'
      ? {
          title: 'การสืบค้นและโมดูลแสดงผลบนหน้า OPAC',
          subtitle: 'กำหนดเขตข้อมูลค้นหาเริ่มต้น จำนวนรายการต่อหน้า และหมวดหมู่หนังสือ/ข่าวสารที่จะแสดง'
        }
      : effectiveSection === 'opac_member_preview'
        ? {
            title: 'สิทธิบริการสมาชิกและตัวอย่างหน้าสืบค้น OPAC',
            subtitle: 'ตั้งค่าสิทธิเข้าสู่ระบบ จองหนังสือ ต่ออายุการยืมออนไลน์ พร้อมดูตัวอย่างหน้าเว็บ OPAC'
          }
        : {
            title: 'ข้อมูลหลักและแบนเนอร์หน้าเว็บ OPAC',
            subtitle: 'กำหนดชื่อหน้าเว็บ ข้อความต้อนรับ ลิงก์ทางเข้า OPAC และข้อความติดต่อส่วนท้าย'
          };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs">
        <div className="p-5 bg-slate-50/70 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{sectionMeta.title}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{sectionMeta.subtitle}</p>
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
            >
              <Save className="w-4 h-4" />
              <span>บันทึกตั้งค่า OPAC</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80">
              {effectiveSection === 'opac_general' && (
                <>
                  <tr>
                    <td className="w-1/3 sm:w-80 py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                      ชื่อหัวข้อหน้าเว็บ OPAC:
                    </td>
                    <td className="py-4 px-5 align-middle space-y-2">
                      <input
                        type="text"
                        value={config.opacTitle}
                        onChange={e => setConfig({ ...config, opacTitle: e.target.value })}
                        className="w-full max-w-xl px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100 font-semibold focus:outline-none focus:border-amber-500"
                      />
                      <input
                        type="text"
                        value={config.opacSubtitle}
                        onChange={e => setConfig({ ...config, opacSubtitle: e.target.value })}
                        placeholder="คำอธิบายรองใต้ชื่อหน้า OPAC"
                        className="w-full max-w-xl px-3 py-1.5 border border-slate-200 dark:border-slate-700/80 rounded-lg text-xs text-slate-600 dark:text-slate-300 focus:outline-none focus:border-amber-500"
                      />
                    </td>
                  </tr>

                  <tr>
                    <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                      ข้อความต้อนรับ / ประกาศแบนเนอร์ OPAC:
                    </td>
                    <td className="py-4 px-5 align-middle">
                      <textarea
                        rows={3}
                        value={config.opacWelcomeBanner}
                        onChange={e => setConfig({ ...config, opacWelcomeBanner: e.target.value })}
                        className="w-full max-w-xl px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                      />
                    </td>
                  </tr>

                  <tr>
                    <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                      URL หน้าเว็บ OPAC หลัก:
                    </td>
                    <td className="py-4 px-5 align-middle">
                      <div className="flex flex-wrap items-center gap-2 max-w-xl">
                        <input
                          type="text"
                          value={config.opacUrl}
                          onChange={e => setConfig({ ...config, opacUrl: e.target.value })}
                          className="flex-1 min-w-[240px] px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                        />
                        {config.opacUrl && (
                          <a
                            href={config.opacUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>เปิดหน้า OPAC</span>
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>

                  <tr>
                    <td className="py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                      ข้อความติดต่อท้ายหน้า OPAC:
                    </td>
                    <td className="py-4 px-5 align-middle">
                      <input
                        type="text"
                        value={config.opacFooterNote}
                        onChange={e => setConfig({ ...config, opacFooterNote: e.target.value })}
                        className="w-full max-w-xl px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-amber-500"
                      />
                    </td>
                  </tr>
                </>
              )}

              {effectiveSection === 'opac_display' && (
                <tr>
                  <td className="w-1/3 sm:w-80 py-4 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                    ขอบเขตการสืบค้นเริ่มต้นและจำนวนแสดงผล:
                  </td>
                  <td className="py-4 px-5 align-middle">
                    <div className="flex flex-wrap items-center gap-4">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-600 dark:text-slate-300">ค้นหาจาก:</span>
                        <select
                          value={config.defaultSearchScope}
                          onChange={e =>
                            setConfig({
                              ...config,
                              defaultSearchScope: e.target.value as OpacSettingsConfig['defaultSearchScope']
                            })
                          }
                          className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 focus:outline-none focus:border-amber-500"
                        >
                          <option value="all">ทุกเขตข้อมูล (Keyword ทั้งหมด)</option>
                          <option value="title">ชื่อเรื่อง (Title)</option>
                          <option value="author">ผู้แต่ง (Author)</option>
                          <option value="subject">หัวเรื่อง (Subject)</option>
                          <option value="isbn">ISBN / ISSN</option>
                          <option value="call_number">เลขเรียกหนังสือ (Call No.)</option>
                        </select>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-600 dark:text-slate-300">ผลลัพธ์ต่อหน้า:</span>
                        <select
                          value={config.resultsPerPage}
                          onChange={e => setConfig({ ...config, resultsPerPage: Number(e.target.value) })}
                          className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-mono tabular-nums bg-white dark:bg-slate-900 focus:outline-none focus:border-amber-500"
                        >
                          <option value={10}>10 รายการ</option>
                          <option value={20}>20 รายการ</option>
                          <option value={30}>30 รายการ</option>
                          <option value={50}>50 รายการ</option>
                        </select>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-600 dark:text-slate-300">หนังสือใหม่ย้อนหลัง:</span>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={config.newArrivalsDays}
                          onChange={e =>
                            setConfig({ ...config, newArrivalsDays: Math.max(1, Number(e.target.value) || 30) })
                          }
                          className="w-20 px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-mono tabular-nums text-right"
                        />
                        <span className="text-xs text-slate-600 dark:text-slate-300">วัน</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-600 dark:text-slate-300">คิวรับหนังสือจองสูงสุด:</span>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={config.maxReservationDays}
                          onChange={e =>
                            setConfig({ ...config, maxReservationDays: Math.max(1, Number(e.target.value) || 7) })
                          }
                          className="w-20 px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-mono tabular-nums text-right"
                        />
                        <span className="text-xs text-slate-600 dark:text-slate-300">วัน</span>
                      </div>
                    </div>
                  </td>
                </tr>
              )}

              {activeToggleRows.map(row => {
                const checked = Boolean(config[row.key]);
                return (
                  <tr key={String(row.key)}>
                    <td className="w-1/3 sm:w-80 py-3.5 px-5 font-medium text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80 align-middle">
                      <div>{row.label}</div>
                      <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">{row.description}</div>
                    </td>
                    <td className="py-3.5 px-5 align-middle">
                      <div className="flex items-center gap-6 text-xs">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name={`opac_${String(row.key)}`}
                            checked={checked}
                            onChange={() => setConfig({ ...config, [row.key]: true })}
                            className="w-4 h-4 accent-amber-600 cursor-pointer"
                          />
                          <span className="font-semibold text-slate-800 dark:text-slate-100">เปิดใช้งาน</span>
                        </label>
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name={`opac_${String(row.key)}`}
                            checked={!checked}
                            onChange={() => setConfig({ ...config, [row.key]: false })}
                            className="w-4 h-4 accent-slate-600 cursor-pointer"
                          />
                          <span className="font-medium text-slate-600 dark:text-slate-300">ปิดการใช้งาน</span>
                        </label>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Preview Banner shown in Member & Preview section (and General summary) */}
      {effectiveSection === 'opac_member_preview' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
              <Globe className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>ตัวอย่างส่วนหัวหน้าสืบค้น OPAC (Live Preview)</span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              แสดง {config.resultsPerPage} รายการ/หน้า · {config.defaultSearchScope}
            </span>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 p-5 space-y-4">
            <div className="space-y-1 text-center max-w-2xl mx-auto">
              <h4 className="text-lg font-bold text-slate-900 dark:text-slate-100">{config.opacTitle || 'ระบบสืบค้น OPAC'}</h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">{config.opacSubtitle}</p>
              {config.opacWelcomeBanner && (
                <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg py-1.5 px-3 mt-2">
                  {config.opacWelcomeBanner}
                </p>
              )}
            </div>

            {config.showSearchBar && (
              <div className="max-w-xl mx-auto flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl p-1.5">
                <Search className="w-4 h-4 text-slate-400 ml-2 shrink-0" />
                <span className="text-xs text-slate-400 flex-1 truncate">
                  พิมพ์ชื่อหนังสือ, ผู้แต่ง, เลข ISBN หรือเลขเรียกหนังสือ...
                </span>
                <span className="px-3 py-1.5 bg-slate-900 dark:bg-slate-700 text-white rounded-lg text-xs font-semibold shrink-0">
                  สืบค้น
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-600 dark:text-slate-300 pt-1">
              {config.showRecommendedBooks && (
                <span className="inline-flex items-center gap-1 font-medium">
                  <BookOpen className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" /> หนังสือแนะนำ
                </span>
              )}
              {config.showNewArrivals && <span>· หนังสือใหม่ ({config.newArrivalsDays} วัน)</span>}
              {config.showPopularBooks && <span>· หนังสือยอดนิยม</span>}
              {config.showNewsSection && <span>· ข่าวสารห้องสมุด</span>}
              {config.allowOnlineReservation && <span>· จองออนไลน์ได้ ({config.maxReservationDays} วัน)</span>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

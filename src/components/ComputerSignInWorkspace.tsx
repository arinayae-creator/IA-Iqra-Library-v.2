import React, { useMemo, useState } from 'react';
import {
  Clock,
  FileSpreadsheet,
  Lock,
  Monitor,
  Pin,
  Search,
  UserCheck
} from 'lucide-react';
import type { ComputerUsageLogEntry } from './HomePortalView';

export const STUDENT_PC_PURPOSES = [
  'สืบค้นหนังสือในห้องสมุด (OPAC)',
  'สืบค้นข้อมูล / ทำรายงาน / การบ้าน',
  'อ่าน E-Book / สื่อดิจิทัลห้องสมุด',
  'เรียนออนไลน์ / ทำแบบฝึกหัด',
  'พิมพ์งานเอกสาร / นำเสนองาน',
  'อื่นๆ'
] as const;

export const STAFF_PC_PURPOSES = [
  'สืบค้นหนังสือในห้องสมุด (OPAC)',
  'สืบค้น/ค้นคว้าข้อมูลทั่วไป',
  'เตรียมแผนการสอน',
  'จัดทำสื่อการสอน',
  'เตรียมโครงการ/กิจกรรม',
  'ทำบันทึกคะแนน เงินออม และข้อมูลนักเรียน',
  'ประชุมหรืออบรมผ่านระบบออนไลน์',
  'อื่นๆ'
] as const;

export const COMPUTER_RULES = [
  'แจ้งขออนุญาตก่อนใช้เครื่อง และลงทะเบียนก่อนใช้บริการทุกครั้ง',
  'ทุกครั้งที่เข้าใช้บริการคอมพิวเตอร์ของห้องสมุดฯ กรุณาปฏิบัติตามระเบียบการเข้าใช้บริการทุกครั้ง',
  'นักเรียนใช้คอมพิวเตอร์เพื่อการสืบค้นข้อมูลเท่านั้น หากใช้ผิดวัตถุประสงค์จะตัดสิทธิ์การใช้งานตลอดไป',
  'ไม่อนุญาตให้โหลดเกมหรือโปรแกรมอื่นมาไว้ในเครื่องคอมพิวเตอร์',
  'ไม่อนุญาตให้เล่นเกม และเปิดเว็บไซต์ที่ไม่ควร ไม่เหมาะสมใดๆ ทั้งสิ้น หากฝ่าฝืนจะตัดสิทธิ์การใช้งานตลอดไปตามระเบียบ',
  'เมื่อเครื่องคอมพิวเตอร์ เกิดปัญหาไม่ว่ากรณีใดๆ ก็ตามให้แจ้งเจ้าหน้าที่โดยด่วน',
  'ไม่เล่นและส่งเสียงดังเกินสมควรขณะอยู่ในห้องสมุด',
  'เมื่อเลิกใช้งานเสร็จแล้ว กรุณาปิดเครื่องคอมพิวเตอร์ เก็บอุปกรณ์ทุกชนิดไว้ที่เดิม และเก้าอี้ให้เรียบร้อยทุกครั้ง'
];

const PC_DEVICE_STORAGE_KEY = 'iab_pc_client_device_id';

export function getOrCreatePcDeviceId(): string {
  if (typeof window === 'undefined') return 'server_device';
  try {
    const existing = window.localStorage.getItem(PC_DEVICE_STORAGE_KEY);
    if (existing && existing.trim()) return existing.trim();
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `pcdev_${crypto.randomUUID()}`
        : `pcdev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(PC_DEVICE_STORAGE_KEY, generated);
    return generated;
  } catch {
    return 'pcdev_browser';
  }
}

export function isStaffMemberRecord(member: any): boolean {
  const classifyDesc = String(member?.classifyDescription || '').toLowerCase();
  const degree = String(member?.degree || member?.academy || '').toLowerCase();
  const cls = Number(member?.classification || 0);
  if (
    classifyDesc.includes('ครู') ||
    classifyDesc.includes('บุคลากร') ||
    classifyDesc.includes('อาจารย์') ||
    classifyDesc.includes('เจ้าหน้าที่') ||
    degree.includes('ครู') ||
    degree.includes('บุคลากร') ||
    degree.includes('ฝ่าย') ||
    degree.includes('staff') ||
    degree.includes('teacher')
  ) {
    return true;
  }
  if (
    classifyDesc.includes('นักเรียน') ||
    classifyDesc.includes('student') ||
    degree.includes('ประถม') ||
    degree.includes('มัธยม') ||
    degree.includes('อนุบาล') ||
    /^ป\.?\s*\d|^ม\.?\s*\d|^อ\.?\s*\d/.test(degree)
  ) {
    return false;
  }
  return cls >= 2;
}

export function formatMemberDisplayName(member: any): string {
  if (!member) return '';
  const pre =
    member.pre_name && member.pre_name !== 'ไม่ระบุ' && member.pre_name !== '-'
      ? String(member.pre_name).trim()
      : '';
  const first = String(member.first_name || '').trim();
  const last = String(member.last_name || '').trim();
  const combined = `${pre}${first} ${last}`.trim();
  return combined || String(member.fullName || member.username || member.barcode_nmbr || '').trim();
}

export function filterMatchingMembers(
  members: any[],
  query: string,
  userType: 'student' | 'staff',
  gradeOrDept: string
): any[] {
  const cleanQuery = query.trim().toLowerCase();
  if (!cleanQuery) return [];

  const tokens = cleanQuery.split(/\s+/).filter(Boolean);

  return members
    .filter(m => {
      if (!m) return false;
      const isStaff = isStaffMemberRecord(m);
      const hasClassify = Boolean(m.classifyDescription || m.degree || m.academy || m.classification);
      if (hasClassify) {
        if (userType === 'staff' && !isStaff) return false;
        if (userType === 'student' && isStaff) return false;
      }
      if (gradeOrDept && String(m.degree || m.academy || '').trim() !== gradeOrDept) {
        return false;
      }
      const full = formatMemberDisplayName(m).toLowerCase();
      const firstLast = `${m.first_name || ''} ${m.last_name || ''}`.trim().toLowerCase();
      const barcode = String(m.barcode_nmbr || '').toLowerCase();
      const nickname = String(m.nickname || '').toLowerCase();
      const searchable = `${full} ${firstLast} ${nickname} ${barcode}`;
      return tokens.every(tok => searchable.includes(tok));
    })
    .slice(0, 12);
}

export function isPcSessionOwnedByDevice(
  session: Partial<ComputerUsageLogEntry> | null | undefined,
  currentDeviceId: string,
  ownedIds: Set<string>
): boolean {
  if (!session || !session.id) return false;
  if (ownedIds.has(session.id)) return true;
  if (session.clientDeviceId && currentDeviceId && session.clientDeviceId === currentDeviceId) {
    return true;
  }
  return false;
}

interface ComputerSignInWorkspaceProps {
  librarySettings: {
    libraryNameTh?: string;
    institutionName?: string;
    headerLogoUrl?: string;
  };
  bannerLogoUrl?: string;
  stations: string[];
  membersList: any[];
  activePcSessionsMap: Map<string, ComputerUsageLogEntry>;
  selectedStation: string;
  onSelectStation: (stationId: string) => void;
  currentDeviceId: string;
  ownedSessionIds: Set<string>;
  isRecording: boolean;
  notice: { type: 'ok' | 'err'; text: string } | null;
  onSubmitSignIn: (payload: {
    userType: 'student' | 'staff';
    department: string;
    barcodeOrName: string;
    matchedMember: any | null;
    stationId: string;
    purpose: string;
  }) => Promise<boolean>;
  onCheckoutSession: (id: string, options?: { staffOverride?: boolean }) => Promise<void>;
  onNavigateOpac: () => void;
  onOpenComputerReport: () => void;
}

export const ComputerSignInWorkspace: React.FC<ComputerSignInWorkspaceProps> = ({
  librarySettings,
  bannerLogoUrl,
  stations,
  membersList,
  activePcSessionsMap,
  selectedStation,
  onSelectStation,
  currentDeviceId,
  ownedSessionIds,
  isRecording,
  notice,
  onSubmitSignIn,
  onCheckoutSession,
  onNavigateOpac,
  onOpenComputerReport
}) => {
  const [userType, setUserType] = useState<'student' | 'staff'>('student');
  const [department, setDepartment] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [matchedMember, setMatchedMember] = useState<any | null>(null);
  const [purpose, setPurpose] = useState('');
  const [otherPurpose, setOtherPurpose] = useState('');

  const logoSrc = librarySettings.headerLogoUrl || bannerLogoUrl || '/pwa-192x192.png';
  const libraryName = librarySettings.libraryNameTh || 'ห้องสมุดอิกเราะอฺ';
  const institutionName = librarySettings.institutionName || 'โรงเรียนอิบนุอัฟฟานบูรณวิทย์';

  const departmentOptions = useMemo(() => {
    const set = new Set<string>();
    for (const m of membersList) {
      const isStaff = isStaffMemberRecord(m);
      const hasClassify = Boolean(m?.classifyDescription || m?.degree || m?.academy || m?.classification);
      if (hasClassify) {
        if (userType === 'staff' && !isStaff) continue;
        if (userType === 'student' && isStaff) continue;
      }
      const label = String(m?.degree || m?.academy || '').trim();
      if (label && label !== '-' && label !== 'ไม่ระบุ') {
        set.add(label);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [membersList, userType]);

  const purposeOptions = userType === 'staff' ? STAFF_PC_PURPOSES : STUDENT_PC_PURPOSES;

  // Strictly show autocomplete candidates ONLY when user types characters matching their name (never on blank/focus)
  const matchingSuggestions = useMemo(() => {
    if (matchedMember) return [];
    if (nameInput.trim().length < 1) return [];
    return filterMatchingMembers(membersList, nameInput, userType, department);
  }, [membersList, nameInput, userType, department, matchedMember]);

  const activeCount = stations.filter(st => activePcSessionsMap.has(st)).length;
  const freeCount = Math.max(0, stations.length - activeCount);

  const handleUserTypeChange = (nextType: 'student' | 'staff') => {
    setUserType(nextType);
    setDepartment('');
    setMatchedMember(null);
    setPurpose('');
    setOtherPurpose('');
  };

  const handlePickMember = (m: any) => {
    const display = formatMemberDisplayName(m);
    setMatchedMember(m);
    setNameInput(display);
    const dept = String(m?.degree || m?.academy || '').trim();
    if (dept && dept !== '-') {
      setDepartment(dept);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedPurpose =
      purpose === 'อื่นๆ'
        ? otherPurpose.trim()
          ? `อื่นๆ: ${otherPurpose.trim()}`
          : 'อื่นๆ'
        : purpose || purposeOptions[0];

    const ok = await onSubmitSignIn({
      userType,
      department,
      barcodeOrName: matchedMember?.barcode_nmbr || nameInput.trim(),
      matchedMember,
      stationId: selectedStation,
      purpose: resolvedPurpose
    });

    if (ok) {
      setNameInput('');
      setMatchedMember(null);
      setPurpose('');
      setOtherPurpose('');
    }
  };

  return (
    <div className="space-y-6">
      {/* Main Split Card */}
      <div className="rounded-3xl overflow-hidden shadow-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT PANEL: Blue Gradient Welcome + Computer Usage Rules */}
        <div className="lg:col-span-5 bg-gradient-to-br from-sky-400 via-blue-500 to-blue-600 text-white p-6 sm:p-8 flex flex-col items-center justify-between gap-5">
          <div className="flex flex-col items-center text-center space-y-2.5 w-full">
            <div className="w-24 h-24 rounded-full bg-white shadow-md p-2 flex items-center justify-center overflow-hidden border-2 border-white/80">
              <img
                src={logoSrc}
                alt={libraryName}
                className="w-full h-full object-contain rounded-full"
              />
            </div>
            <div className="space-y-0.5">
              <div className="text-xs sm:text-sm font-bold tracking-wide opacity-95">
                {libraryName}
              </div>
              <div className="text-[11px] opacity-85">
                {institutionName}
              </div>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight pt-1">
              ยินดีต้อนรับ
            </h2>
          </div>

          <div className="w-full rounded-2xl bg-white/15 backdrop-blur-xs border border-white/25 p-4 sm:p-5 space-y-3">
            <h3 className="text-sm sm:text-base font-bold text-center pb-2 border-b border-white/25">
              ระเบียบการใช้คอมพิวเตอร์ (Search Area)
            </h3>
            <ul className="space-y-2 text-xs leading-relaxed">
              {COMPUTER_RULES.map((rule, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <Pin className="w-3.5 h-3.5 text-rose-400 fill-rose-400 shrink-0 mt-0.5 rotate-45" />
                  <span className="text-white/95">{rule}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* RIGHT PANEL: Sign-In Form + 5-PC Status Grid right under Purpose */}
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between bg-white dark:bg-slate-900">
          <div>
            <div className="text-center space-y-1">
              <h1 className="text-xl sm:text-2xl font-bold text-blue-600 dark:text-blue-400 leading-snug">
                ลงชื่อใช้บริการ
                <br />
                คอมพิวเตอร์และอินเทอร์เน็ต
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                กรุณากรอกข้อมูลเพื่อบันทึกสถิติการใช้คอมพิวเตอร์ (Search Area)
              </p>
            </div>

            <form onSubmit={handleFormSubmit} className="mt-5 space-y-3.5">
              {/* Radio Selector: นักเรียน / บุคลากร */}
              <div className="flex items-center justify-center gap-6 py-1">
                <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                  <input
                    type="radio"
                    name="pcUserType"
                    value="student"
                    checked={userType === 'student'}
                    onChange={() => handleUserTypeChange('student')}
                    className="w-4 h-4 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <span>นักเรียน</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                  <input
                    type="radio"
                    name="pcUserType"
                    value="staff"
                    checked={userType === 'staff'}
                    onChange={() => handleUserTypeChange('staff')}
                    className="w-4 h-4 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <span>บุคลากร</span>
                </label>
              </div>

              {/* Row 1: Grade/Department + Active Selected Machine Indicator */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={department}
                  onChange={e => {
                    setDepartment(e.target.value);
                    setMatchedMember(null);
                  }}
                  className="w-full rounded-full bg-emerald-50/90 dark:bg-slate-800/80 border border-emerald-200/80 dark:border-slate-700 px-4 py-2.5 text-xs sm:text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">
                    {userType === 'staff' ? 'ฝ่าย / ตำแหน่ง / แผนก...' : 'ระดับชั้น/แผนก...'}
                  </option>
                  {departmentOptions.map(opt => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>

                <div
                  className={`w-full rounded-full px-4 py-2.5 text-xs sm:text-sm flex items-center justify-between gap-2 border ${
                    activePcSessionsMap.has(selectedStation)
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                      : 'bg-emerald-50/90 dark:bg-slate-800/80 border-emerald-200/80 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Monitor className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="truncate font-semibold">
                      เครื่องที่เลือก: <span className="font-mono font-bold">{selectedStation}</span>
                    </span>
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                    {freeCount > 0 ? 'ว่าง' : 'เต็ม'}
                  </span>
                </div>
              </div>

              {/* Row 2: Name Search Input (strictly displays matching names only when typing similar letters) */}
              <div className="relative">
                <input
                  required
                  type="text"
                  value={nameInput}
                  onChange={e => {
                    setNameInput(e.target.value);
                    if (matchedMember) setMatchedMember(null);
                  }}
                  autoComplete="off"
                  placeholder="พิมพ์ชื่อ-สกุล (ค้นหาอัตโนมัติจากฐานข้อมูล)..."
                  className="w-full rounded-full bg-emerald-50/90 dark:bg-slate-800/80 border border-emerald-200/80 dark:border-slate-700 px-4 py-2.5 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                {matchedMember && (
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{matchedMember.barcode_nmbr || 'พบข้อมูล'}</span>
                  </span>
                )}

                {matchingSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {matchingSuggestions.map(m => {
                      const label = formatMemberDisplayName(m);
                      const dept = String(m?.degree || m?.academy || m?.classifyDescription || '').trim();
                      return (
                        <button
                          key={m.mbrid}
                          type="button"
                          onClick={() => handlePickMember(m)}
                          className="w-full px-4 py-2.5 text-left hover:bg-blue-50/80 dark:hover:bg-slate-800 flex items-center justify-between gap-2 transition cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {label}
                            </div>
                            {dept && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {dept}
                              </div>
                            )}
                          </div>
                          {m.barcode_nmbr && (
                            <span className="font-mono text-[11px] text-slate-400 shrink-0 tabular-nums">
                              {m.barcode_nmbr}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Row 3: Purpose Select (different options for นักเรียน vs บุคลากร) */}
              <select
                required
                value={purpose}
                onChange={e => {
                  const val = e.target.value;
                  setPurpose(val);
                  if (val !== 'อื่นๆ') setOtherPurpose('');
                }}
                className="w-full rounded-full bg-emerald-50/90 dark:bg-slate-800/80 border border-emerald-200/80 dark:border-slate-700 px-4 py-2.5 text-xs sm:text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">เลือกวัตถุประสงค์...</option>
                {purposeOptions.map(opt => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>

              {/* Conditional Additional Text Input ONLY when 'อื่นๆ' is selected */}
              {purpose === 'อื่นๆ' && (
                <input
                  required
                  type="text"
                  value={otherPurpose}
                  onChange={e => setOtherPurpose(e.target.value)}
                  placeholder="ระบุวัตถุประสงค์เพิ่มเติม หรือเรื่องที่ต้องการใช้งาน..."
                  className="w-full rounded-full bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 px-4 py-2.5 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              )}

              {/* Row 4: 5-PC Station Monitor Grid placed directly under Purpose */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/35 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
                      ผังสถานะเครื่องคอมพิวเตอร์ให้บริการ ({stations.length} เครื่อง)
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      คลิกเลือกเครื่องที่ว่าง · คืนเครื่องได้เฉพาะเครื่องที่ลงชื่อใช้งานเท่านั้น
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold tabular-nums">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70">
                      ว่าง {freeCount}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/70">
                      กำลังใช้งาน {activeCount}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {stations.map(st => {
                    const session = activePcSessionsMap.get(st);
                    const isSelected = selectedStation === st && !session;
                    const canCheckoutThisSession = session
                      ? isPcSessionOwnedByDevice(session, currentDeviceId, ownedSessionIds)
                      : false;

                    return (
                      <div
                        key={st}
                        onClick={() => !session && onSelectStation(st)}
                        className={`rounded-xl border p-2.5 transition flex flex-col justify-between gap-1.5 ${
                          session
                            ? 'bg-amber-50/85 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/80'
                            : isSelected
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 ring-2 ring-emerald-500/20 cursor-pointer'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 hover:border-blue-400 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">
                            {st}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                              session
                                ? 'bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200'
                                : 'bg-emerald-100 dark:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300'
                            }`}
                          >
                            {session ? 'กำลังใช้งาน' : 'ว่าง'}
                          </span>
                        </div>

                        {session ? (
                          <div className="space-y-1.5">
                            <div
                              className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate"
                              title={session.memberName}
                            >
                              {session.memberName}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums flex items-center gap-1">
                              <Clock className="w-3 h-3 shrink-0" />
                              <span>
                                เริ่ม{' '}
                                {new Date(session.startedAt).toLocaleTimeString('th-TH', {
                                  hour: '2-digit',
                                  minute: '2-digit'
                                })}{' '}
                                น.
                              </span>
                            </div>
                            {canCheckoutThisSession ? (
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  onCheckoutSession(session.id);
                                }}
                                className="w-full py-1 px-2 bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold rounded-lg transition cursor-pointer"
                              >
                                เลิกใช้งาน / คืนเครื่อง
                              </button>
                            ) : (
                              <div
                                title="ไม่สามารถกดคืนเครื่องของผู้ใช้งานจากเครื่องอื่นได้"
                                className="w-full py-1 px-1.5 bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[10px] font-medium rounded-lg flex items-center justify-center gap-1 cursor-not-allowed select-none"
                              >
                                <Lock className="w-3 h-3 shrink-0" />
                                <span className="truncate">เครื่องอื่นคืนไม่ได้</span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 py-1.5">
                            {isSelected ? 'เลือกเครื่องนี้อยู่' : 'พร้อมให้บริการ'}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {notice && (
                <div
                  className={`px-4 py-2.5 rounded-2xl text-xs font-semibold border ${
                    notice.type === 'ok'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                  }`}
                >
                  {notice.text}
                </div>
              )}

              {/* Action Buttons */}
              <div className="pt-1 space-y-2.5">
                <button
                  type="submit"
                  disabled={isRecording || !nameInput.trim() || freeCount === 0}
                  className="w-full py-3 px-5 rounded-full bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm transition cursor-pointer disabled:opacity-50 shadow-xs"
                >
                  {isRecording ? 'กำลังบันทึก...' : 'ลงทะเบียนใช้คอมพิวเตอร์'}
                </button>

                <button
                  type="button"
                  onClick={onNavigateOpac}
                  className="w-full py-3 px-5 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer shadow-xs"
                >
                  <Search className="w-4 h-4" />
                  <span>ไปหน้าสืบค้น OPAC</span>
                </button>
              </div>
            </form>
          </div>

          <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800 text-center">
            <button
              type="button"
              onClick={onOpenComputerReport}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>ดูรายงานผู้ลงทะเบียน (สำหรับเจ้าหน้าที่)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

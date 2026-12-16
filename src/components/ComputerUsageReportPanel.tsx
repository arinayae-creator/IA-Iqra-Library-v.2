import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowLeft,
  FileSpreadsheet,
  Filter,
  Monitor,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Users
} from 'lucide-react';
import type { ComputerUsageLogEntry } from './HomePortalView';
import { isStaffMemberRecord } from './ComputerSignInWorkspace';
import { printReportTableA4 } from '../utils/reportPdfExporter';

export interface EnrichedComputerLogRow {
  id: string;
  stationId: string;
  mbrid: number;
  barcode: string;
  memberName: string;
  userType: 'student' | 'staff';
  userTypeLabel: string;
  degree: string;
  purpose: string;
  startedAt: string;
  endedAt: string | null;
  status: 'active' | 'completed';
  statusLabel: string;
}

export function resolveComputerLogUserType(
  log: ComputerUsageLogEntry,
  memberMap: Map<string, any>
): 'student' | 'staff' {
  if (log.userType === 'staff') return 'staff';
  if (log.userType === 'student') return 'student';

  const byMbrid = log.mbrid ? memberMap.get(`id:${log.mbrid}`) : null;
  const byBarcode = log.barcode ? memberMap.get(`bc:${String(log.barcode).trim().toLowerCase()}`) : null;
  const member = byMbrid || byBarcode;
  if (member) {
    return isStaffMemberRecord(member) ? 'staff' : 'student';
  }

  const deg = String(log.degree || '').toLowerCase();
  if (
    deg.includes('บุคลากร') ||
    deg.includes('ครู') ||
    deg.includes('ฝ่าย') ||
    deg.includes('เจ้าหน้าที่') ||
    deg.includes('อาจารย์')
  ) {
    return 'staff';
  }
  return 'student';
}

export function filterComputerUsageLogs(
  logs: ComputerUsageLogEntry[],
  members: any[],
  filters: {
    searchQuery: string;
    userType: '' | 'student' | 'staff';
    degree: string;
    startDate: string;
    endDate: string;
  }
): EnrichedComputerLogRow[] {
  const memberMap = new Map<string, any>();
  for (const m of members || []) {
    if (m?.mbrid) memberMap.set(`id:${m.mbrid}`, m);
    if (m?.barcode_nmbr) memberMap.set(`bc:${String(m.barcode_nmbr).trim().toLowerCase()}`, m);
  }

  const q = filters.searchQuery.trim().toLowerCase();

  return (logs || [])
    .map<EnrichedComputerLogRow>(log => {
      const resolvedType = resolveComputerLogUserType(log, memberMap);
      return {
        id: log.id,
        stationId: log.stationId || '-',
        mbrid: Number(log.mbrid || 0),
        barcode: String(log.barcode || '-'),
        memberName: String(log.memberName || '-'),
        userType: resolvedType,
        userTypeLabel: resolvedType === 'staff' ? 'บุคลากร' : 'นักเรียน',
        degree: String(log.degree || (resolvedType === 'staff' ? 'บุคลากร' : 'นักเรียน')).trim(),
        purpose: String(log.purpose || '-'),
        startedAt: String(log.startedAt || ''),
        endedAt: log.endedAt || null,
        status: log.status === 'active' ? 'active' : 'completed',
        statusLabel: log.status === 'active' ? 'กำลังใช้งาน' : 'เสร็จสิ้น'
      };
    })
    .filter(row => {
      if (filters.userType && row.userType !== filters.userType) return false;
      if (filters.degree && row.degree !== filters.degree) return false;
      const ymd = row.startedAt.slice(0, 10);
      if (filters.startDate && (!ymd || ymd < filters.startDate)) return false;
      if (filters.endDate && (!ymd || ymd > filters.endDate)) return false;
      if (q) {
        const hay = `${row.memberName} ${row.barcode} ${row.stationId} ${row.degree} ${row.purpose} ${row.userTypeLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

function formatThaiDateTime(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return (
    d.toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: '2-digit' }) +
    ' ' +
    d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) +
    ' น.'
  );
}

interface ComputerUsageReportPanelProps {
  logs: ComputerUsageLogEntry[];
  members?: any[];
  librarySettings?: {
    libraryNameTh?: string;
    libraryNameEn?: string;
    institutionName?: string;
    taxId?: string;
    address?: string;
    phone?: string;
    lineId?: string;
    email?: string;
    headerLogoUrl?: string;
    pdfFontFamily?: string;
    pdfFontSize?: number;
  };
  resolvedAccent?: string;
  isLoading?: boolean;
  onRefresh?: () => void;
  onBack?: () => void;
  backLabel?: string;
  embeddedInReports?: boolean;
}

export const ComputerUsageReportPanel: React.FC<ComputerUsageReportPanelProps> = ({
  logs,
  members = [],
  librarySettings,
  resolvedAccent = '#2563eb',
  isLoading = false,
  onRefresh,
  onBack,
  backLabel = 'กลับหน้าลงชื่อใช้คอมพิวเตอร์',
  embeddedInReports = false
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [userTypeFilter, setUserTypeFilter] = useState<'' | 'student' | 'staff'>('');
  const [degreeFilter, setDegreeFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const allEnriched = useMemo(
    () =>
      filterComputerUsageLogs(logs, members, {
        searchQuery: '',
        userType: '',
        degree: '',
        startDate: '',
        endDate: ''
      }),
    [logs, members]
  );

  const degreeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const row of allEnriched) {
      if (userTypeFilter && row.userType !== userTypeFilter) continue;
      if (row.degree && row.degree !== '-') set.add(row.degree);
    }
    for (const m of members) {
      if (userTypeFilter) {
        const isStaff = isStaffMemberRecord(m);
        if (userTypeFilter === 'staff' && !isStaff) continue;
        if (userTypeFilter === 'student' && isStaff) continue;
      }
      const deg = String(m?.degree || m?.academy || '').trim();
      if (deg && deg !== '-' && deg !== 'ไม่ระบุ') set.add(deg);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [allEnriched, members, userTypeFilter]);

  const filteredRows = useMemo(
    () =>
      filterComputerUsageLogs(logs, members, {
        searchQuery,
        userType: userTypeFilter,
        degree: degreeFilter,
        startDate,
        endDate
      }),
    [logs, members, searchQuery, userTypeFilter, degreeFilter, startDate, endDate]
  );

  const stats = useMemo(() => {
    let studentCount = 0;
    let staffCount = 0;
    let activeCount = 0;
    const purposeMap = new Map<string, number>();
    const stationMap = new Map<string, number>();
    for (const r of filteredRows) {
      if (r.userType === 'staff') staffCount++;
      else studentCount++;
      if (r.status === 'active') activeCount++;
      purposeMap.set(r.purpose, (purposeMap.get(r.purpose) || 0) + 1);
      stationMap.set(r.stationId, (stationMap.get(r.stationId) || 0) + 1);
    }
    const topPurposes = Array.from(purposeMap.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
    const stationBreakdown = Array.from(stationMap.entries())
      .map(([stationId, count]) => ({ stationId, count }))
      .sort((a, b) => a.stationId.localeCompare(b.stationId));
    return {
      total: filteredRows.length,
      studentCount,
      staffCount,
      activeCount,
      completedCount: filteredRows.length - activeCount,
      topPurposes,
      stationBreakdown
    };
  }, [filteredRows]);

  const hasActiveFilters = Boolean(searchQuery || userTypeFilter || degreeFilter || startDate || endDate);

  const handleResetFilters = () => {
    setSearchQuery('');
    setUserTypeFilter('');
    setDegreeFilter('');
    setStartDate('');
    setEndDate('');
  };

  const handleExportExcel = () => {
    if (filteredRows.length === 0) return;
    const excelRows = filteredRows.map((row, idx) => ({
      ลำดับ: idx + 1,
      หมายเลขเครื่อง: row.stationId,
      รหัสสมาชิก: row.barcode,
      'ชื่อ-สกุล': row.memberName,
      ประเภทผู้ใช้: row.userTypeLabel,
      'ระดับชั้น/หน่วยงาน': row.degree,
      วัตถุประสงค์การใช้งาน: row.purpose,
      เวลาเข้าใช้งาน: formatThaiDateTime(row.startedAt),
      เวลาเลิกใช้งาน: formatThaiDateTime(row.endedAt),
      สถานะ: row.statusLabel
    }));
    const ws = XLSX.utils.json_to_sheet(excelRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'ComputerUsage');

    const summarySheet = XLSX.utils.json_to_sheet([
      { รายการสรุป: 'จำนวนการใช้บริการทั้งหมด (ครั้ง)', จำนวน: stats.total },
      { รายการสรุป: 'นักเรียน (ครั้ง)', จำนวน: stats.studentCount },
      { รายการสรุป: 'บุคลากร (ครั้ง)', จำนวน: stats.staffCount },
      { รายการสรุป: 'กำลังใช้งานอยู่ (เครื่อง)', จำนวน: stats.activeCount },
      { รายการสรุป: 'เสร็จสิ้นแล้ว (ครั้ง)', จำนวน: stats.completedCount }
    ]);
    XLSX.utils.book_append_sheet(wb, summarySheet, 'Summary');

    const stamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `computer_usage_report_${stamp}.xlsx`);
  };

  const handlePrintSummary = () => {
    const filterSummary: string[] = [];
    if (searchQuery.trim()) filterSummary.push(`คำค้นหา: "${searchQuery.trim()}"`);
    if (userTypeFilter) filterSummary.push(`ประเภท: ${userTypeFilter === 'staff' ? 'บุคลากร' : 'นักเรียน'}`);
    if (degreeFilter) filterSummary.push(`ระดับชั้น/หน่วยงาน: ${degreeFilter}`);
    if (startDate || endDate) {
      filterSummary.push(`ช่วงวันที่: ${startDate || 'เริ่มต้น'} ถึง ${endDate || 'ปัจจุบัน'}`);
    }
    filterSummary.push(
      `สรุปรวม ${stats.total.toLocaleString()} ครั้ง (นักเรียน ${stats.studentCount.toLocaleString()} / บุคลากร ${stats.staffCount.toLocaleString()})`
    );

    printReportTableA4({
      reportId: 'rpt_res_computer_usage',
      title: 'รายงานสถิติการใช้งานคอมพิวเตอร์ห้องสมุด',
      group: 'ทรัพยากรสารสนเทศ',
      institutionName: librarySettings?.institutionName,
      taxId: librarySettings?.taxId,
      libraryName: librarySettings?.libraryNameTh,
      librarySubtitle: librarySettings?.libraryNameEn,
      branchName: 'ห้องสมุดกลาง',
      logoUrl: librarySettings?.headerLogoUrl,
      address: librarySettings?.address,
      phone: librarySettings?.phone,
      lineId: librarySettings?.lineId,
      email: librarySettings?.email,
      pdfFontFamily: librarySettings?.pdfFontFamily,
      pdfFontSize: librarySettings?.pdfFontSize,
      filterSummary,
      columns: [
        { label: 'เครื่อง', align: 'center' },
        { label: 'ชื่อ-สกุล', align: 'left' },
        { label: 'ประเภท', align: 'center' },
        { label: 'ระดับชั้น / หน่วยงาน', align: 'left' },
        { label: 'วัตถุประสงค์', align: 'left' },
        { label: 'เวลาเข้าใช้งาน', align: 'center' },
        { label: 'เวลาออก', align: 'center' },
        { label: 'สถานะ', align: 'center' }
      ],
      rows: filteredRows.map(r => [
        r.stationId,
        r.memberName,
        r.userTypeLabel,
        r.degree,
        r.purpose,
        formatThaiDateTime(r.startedAt),
        formatThaiDateTime(r.endedAt),
        r.statusLabel
      ])
    });
  };

  return (
    <div className="space-y-5">
      {/* Header Bar (Shown when opened as standalone page from Computer Sign-In) */}
      {!embeddedInReports && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{backLabel}</span>
              </button>
            )}
            <div className="flex items-center gap-3">
              <div
                className="w-10 h-10 rounded-xl text-white flex items-center justify-center shrink-0"
                style={{ backgroundColor: resolvedAccent }}
              >
                <Monitor className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
                  รายงานสถิติการใช้งานคอมพิวเตอร์
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ตรวจสอบประวัติผู้ลงทะเบียนใช้บริการคอมพิวเตอร์ ค้นหา กรองข้อมูล ส่งออก Excel และพิมพ์สรุปรายงาน
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={isLoading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                <span>รีเฟรช</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={filteredRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>ส่งออก Excel</span>
            </button>
            <button
              type="button"
              onClick={handlePrintSummary}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-bold transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>พิมพ์สรุปรายงาน</span>
            </button>
          </div>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 sm:p-5 space-y-3.5 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <span>ค้นหาและตัวกรองรายงานสถิติการใช้งานคอมพิวเตอร์</span>
          </div>
          {embeddedInReports && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={filteredRows.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>ส่งออก Excel</span>
              </button>
              <button
                type="button"
                onClick={handlePrintSummary}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-bold transition cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>พิมพ์สรุปรายงาน</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          {/* Search Name */}
          <div className="lg:col-span-4">
            <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
              ค้นหาชื่อ / รหัสสมาชิก / วัตถุประสงค์
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="พิมพ์ชื่อ-สกุล รหัส หรือหมายเลขเครื่อง..."
                className="w-full pl-9 pr-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* User Type */}
          <div className="lg:col-span-2">
            <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
              ประเภทผู้ใช้
            </label>
            <select
              value={userTypeFilter}
              onChange={e => {
                setUserTypeFilter(e.target.value as '' | 'student' | 'staff');
                setDegreeFilter('');
              }}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">ทั้งหมด</option>
              <option value="student">นักเรียน</option>
              <option value="staff">บุคลากร</option>
            </select>
          </div>

          {/* Grade / Department */}
          <div className="lg:col-span-2">
            <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
              ระดับชั้น / หน่วยงาน
            </label>
            <select
              value={degreeFilter}
              onChange={e => setDegreeFilter(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">ทั้งหมด</option>
              {degreeOptions.map(deg => (
                <option key={deg} value={deg}>
                  {deg}
                </option>
              ))}
            </select>
          </div>

          {/* Start Date */}
          <div className="lg:col-span-2">
            <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
              วันที่เริ่มต้น
            </label>
            <input
              type="date"
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
              className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* End Date */}
          <div className="lg:col-span-2 flex items-end gap-1.5">
            <div className="flex-1 min-w-0">
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                วันที่สิ้นสุด
              </label>
              <input
                type="date"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                title="ล้างตัวกรองทั้งหมด"
                className="shrink-0 p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">การใช้บริการทั้งหมด</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.total.toLocaleString()} <span className="text-xs font-medium text-slate-500">ครั้ง</span>
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">นักเรียน</div>
          <div className="mt-1.5 text-2xl font-bold text-blue-600 dark:text-blue-400 tabular-nums">
            {stats.studentCount.toLocaleString()} <span className="text-xs font-medium text-slate-500">ครั้ง</span>
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">บุคลากร</div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {stats.staffCount.toLocaleString()} <span className="text-xs font-medium text-slate-500">ครั้ง</span>
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">กำลังใช้งาน / เสร็จสิ้น</div>
          <div className="mt-1.5 text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {stats.activeCount.toLocaleString()}{' '}
            <span className="text-sm font-semibold text-slate-400">/ {stats.completedCount.toLocaleString()}</span>
          </div>
        </div>
      </div>

      {/* Top Purposes & Station Summary */}
      {filteredRows.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs space-y-3">
            <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>วัตถุประสงค์การใช้งานยอดนิยม</span>
            </h3>
            <div className="space-y-2">
              {stats.topPurposes.map(item => {
                const pct = stats.total > 0 ? Math.round((item.count / stats.total) * 100) : 0;
                return (
                  <div key={item.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="text-slate-700 dark:text-slate-200 truncate">{item.label}</span>
                      <span className="font-bold tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                        {item.count.toLocaleString()} ครั้ง ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-blue-600"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs space-y-3">
            <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Monitor className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>สถิติแยกตามหมายเลขเครื่อง</span>
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {stats.stationBreakdown.map(st => (
                <div
                  key={st.stationId}
                  className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-2.5 text-center"
                >
                  <div className="font-mono text-xs font-bold text-slate-700 dark:text-slate-200">
                    {st.stationId}
                  </div>
                  <div className="mt-1 text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {st.count.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">ครั้ง</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Detailed Data Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
            รายการบันทึกการใช้บริการคอมพิวเตอร์ ({filteredRows.length.toLocaleString()} รายการ)
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-4 text-center w-12">#</th>
                <th className="py-2.5 px-4">เครื่อง</th>
                <th className="py-2.5 px-4">ชื่อ-สกุล</th>
                <th className="py-2.5 px-4">ประเภท</th>
                <th className="py-2.5 px-4">ระดับชั้น / หน่วยงาน</th>
                <th className="py-2.5 px-4">วัตถุประสงค์</th>
                <th className="py-2.5 px-4">เวลาเข้าใช้งาน</th>
                <th className="py-2.5 px-4">เวลาเลิกใช้งาน</th>
                <th className="py-2.5 px-4 text-right">สถานะ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400 dark:text-slate-500">
                    ยังไม่มีข้อมูลบันทึกการใช้งานคอมพิวเตอร์ในเงื่อนไขที่เลือก
                  </td>
                </tr>
              ) : (
                filteredRows.map((row, idx) => (
                  <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60">
                    <td className="py-2.5 px-4 text-center tabular-nums text-slate-500">{idx + 1}</td>
                    <td className="py-2.5 px-4 font-mono font-bold text-slate-900 dark:text-slate-100">
                      {row.stationId}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{row.memberName}</div>
                      {row.barcode && row.barcode !== '-' && row.barcode !== row.memberName && (
                        <div className="text-[10px] font-mono text-slate-400 tabular-nums">{row.barcode}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          row.userType === 'staff'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                            : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        }`}
                      >
                        {row.userTypeLabel}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{row.degree}</td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{row.purpose}</td>
                    <td className="py-2.5 px-4 tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      {formatThaiDateTime(row.startedAt)}
                    </td>
                    <td className="py-2.5 px-4 tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatThaiDateTime(row.endedAt)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          row.status === 'active'
                            ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300'
                            : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {row.statusLabel}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

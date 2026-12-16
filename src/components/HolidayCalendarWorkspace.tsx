import React, { useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Plus,
  Search,
  Settings,
  Trash2,
  X
} from 'lucide-react';
import {
  buildMonthGridDays,
  buildWeekDays,
  CalendarGridCell,
  expandHolidaysForYears,
  formatThaiDayMonthShort,
  formatThaiDisplayDate,
  getBangkokToday,
  getHolidayColorTheme,
  HolidayItem,
  parseHolidayDate,
  THAI_MONTHS_FULL,
  THAI_MONTHS_SHORT,
  THAI_WEEKDAYS_FULL,
  THAI_WEEKDAYS_SHORT
} from '../utils/holidayCalendarUtils';

export type { HolidayItem };

type CalendarViewMode = 'month' | 'week' | 'day' | 'list';

interface HolidayCalendarWorkspaceProps {
  holidays: HolidayItem[];
  holidayTypes: string[];
  holidayTypeColors?: Record<string, string>;
  suppressedAnnualMmDd?: string[];
  onAddHoliday: (presetBeDate?: string, presetType?: string) => void;
  onEditHoliday: (holiday: HolidayItem) => void;
  onDeleteHoliday: (holiday: HolidayItem) => void;
  onMoveHoliday: (holiday: HolidayItem, targetBeDate: string) => void;
  onOpenHolidayTypesModal: () => void;
}

export const HolidayCalendarWorkspace: React.FC<HolidayCalendarWorkspaceProps> = ({
  holidays,
  holidayTypes,
  holidayTypeColors,
  suppressedAnnualMmDd = [],
  onAddHoliday,
  onEditHoliday,
  onDeleteHoliday,
  onMoveHoliday,
  onOpenHolidayTypesModal
}) => {
  const bangkokToday = useMemo(() => getBangkokToday(), []);

  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [cursorDate, setCursorDate] = useState<{ yearAD: number; monthIndex: number; day: number }>(() => ({
    yearAD: bangkokToday.yearAD,
    monthIndex: bangkokToday.monthIndex,
    day: bangkokToday.day
  }));
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<string | null>(null);
  const [dragOverAdIso, setDragOverAdIso] = useState<string | null>(null);
  const [listSearch, setListSearch] = useState('');

  const monthGridCells = useMemo(
    () => buildMonthGridDays(cursorDate.yearAD, cursorDate.monthIndex, bangkokToday.adIso),
    [cursorDate.yearAD, cursorDate.monthIndex, bangkokToday.adIso]
  );

  const weekCells = useMemo(
    () => buildWeekDays(cursorDate.yearAD, cursorDate.monthIndex, cursorDate.day, bangkokToday.adIso),
    [cursorDate.yearAD, cursorDate.monthIndex, cursorDate.day, bangkokToday.adIso]
  );

  const activeDayCell: CalendarGridCell = useMemo(() => {
    const d = new Date(Date.UTC(cursorDate.yearAD, cursorDate.monthIndex, cursorDate.day));
    const yAD = d.getUTCFullYear();
    const mIdx = d.getUTCMonth();
    const dayNum = d.getUTCDate();
    const mm = String(mIdx + 1).padStart(2, '0');
    const dd = String(dayNum).padStart(2, '0');
    const adIso = `${yAD}-${mm}-${dd}`;
    const beIso = `${yAD + 543}-${mm}-${dd}`;
    return {
      yearAD: yAD,
      yearBE: yAD + 543,
      monthIndex: mIdx,
      day: dayNum,
      weekday: d.getUTCDay(),
      adIso,
      beIso,
      isCurrentMonth: true,
      isToday: adIso === bangkokToday.adIso
    };
  }, [cursorDate, bangkokToday.adIso]);

  // Expand both custom holidays & recurring annual holidays for visible years (including adjacent month spillover)
  const visibleYearsAD = useMemo(() => {
    const years = new Set<number>([cursorDate.yearAD]);
    for (const c of monthGridCells) years.add(c.yearAD);
    for (const c of weekCells) years.add(c.yearAD);
    return Array.from(years);
  }, [cursorDate.yearAD, monthGridCells, weekCells]);

  const expandedVisibleHolidays = useMemo(
    () => expandHolidaysForYears(holidays, visibleYearsAD, suppressedAnnualMmDd),
    [holidays, visibleYearsAD, suppressedAnnualMmDd]
  );

  // Expanded holidays strictly for the cursor year (used in List view & monthly summary)
  const expandedCursorYearHolidays = useMemo(
    () => expandHolidaysForYears(holidays, [cursorDate.yearAD], suppressedAnnualMmDd),
    [holidays, cursorDate.yearAD, suppressedAnnualMmDd]
  );

  // Monthly holidays list for the Left Sidebar (sorted by day)
  const monthlyHolidays = useMemo(() => {
    return expandedCursorYearHolidays
      .filter(h => {
        if (selectedTypeFilter && h.type !== selectedTypeFilter) return false;
        const p = parseHolidayDate(h.date);
        return Boolean(p && p.yearAD === cursorDate.yearAD && p.monthIndex === cursorDate.monthIndex);
      })
      .sort((a, b) => {
        const pa = parseHolidayDate(a.date)?.day || 0;
        const pb = parseHolidayDate(b.date)?.day || 0;
        return pa - pb;
      });
  }, [expandedCursorYearHolidays, cursorDate.yearAD, cursorDate.monthIndex, selectedTypeFilter]);

  // Index expanded holidays by Gregorian YYYY-MM-DD for calendar cells
  const holidaysByAdIso = useMemo(() => {
    const map = new Map<string, HolidayItem[]>();
    for (const h of expandedVisibleHolidays) {
      if (selectedTypeFilter && h.type !== selectedTypeFilter) continue;
      const parsed = parseHolidayDate(h.date);
      if (!parsed) continue;
      const list = map.get(parsed.adIso) || [];
      list.push(h);
      map.set(parsed.adIso, list);
    }
    return map;
  }, [expandedVisibleHolidays, selectedTypeFilter]);

  const sortedFilteredHolidays = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return [...expandedCursorYearHolidays]
      .filter(h => {
        if (selectedTypeFilter && h.type !== selectedTypeFilter) return false;
        if (!q) return true;
        return (
          String(h.name || '').toLowerCase().includes(q) ||
          String(h.type || '').toLowerCase().includes(q) ||
          String(h.date || '').toLowerCase().includes(q) ||
          String(h.branch || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const pa = parseHolidayDate(a.date)?.adIso || a.date || '';
        const pb = parseHolidayDate(b.date)?.adIso || b.date || '';
        return pa.localeCompare(pb);
      });
  }, [expandedCursorYearHolidays, selectedTypeFilter, listSearch]);

  const handleNavigate = (direction: -1 | 1) => {
    setCursorDate(prev => {
      if (viewMode === 'month') {
        const next = new Date(Date.UTC(prev.yearAD, prev.monthIndex + direction, 1));
        return {
          yearAD: next.getUTCFullYear(),
          monthIndex: next.getUTCMonth(),
          day: 1
        };
      }
      if (viewMode === 'list') {
        const nextYearAD = prev.yearAD + direction;
        return {
          yearAD: nextYearAD,
          monthIndex: prev.monthIndex,
          day: 1
        };
      }
      const deltaDays = viewMode === 'week' ? direction * 7 : direction;
      const next = new Date(Date.UTC(prev.yearAD, prev.monthIndex, prev.day + deltaDays));
      return {
        yearAD: next.getUTCFullYear(),
        monthIndex: next.getUTCMonth(),
        day: next.getUTCDate()
      };
    });
  };

  const handleToday = () => {
    setCursorDate({
      yearAD: bangkokToday.yearAD,
      monthIndex: bangkokToday.monthIndex,
      day: bangkokToday.day
    });
  };

  const periodTitle = useMemo(() => {
    if (viewMode === 'month') {
      return `${THAI_MONTHS_FULL[cursorDate.monthIndex]} ${cursorDate.yearAD + 543}`;
    }
    if (viewMode === 'week' && weekCells.length === 7) {
      const first = weekCells[0];
      const last = weekCells[6];
      if (first.monthIndex === last.monthIndex && first.yearBE === last.yearBE) {
        return `${first.day} – ${last.day} ${THAI_MONTHS_FULL[first.monthIndex]} ${first.yearBE}`;
      }
      return `${first.day} ${THAI_MONTHS_SHORT[first.monthIndex]} – ${last.day} ${THAI_MONTHS_SHORT[last.monthIndex]} ${last.yearBE}`;
    }
    if (viewMode === 'day') {
      return `${THAI_WEEKDAYS_FULL[activeDayCell.weekday]}ที่ ${activeDayCell.day} ${THAI_MONTHS_FULL[activeDayCell.monthIndex]} ${activeDayCell.yearBE}`;
    }
    return `วันหยุดประจำปี พ.ศ. ${cursorDate.yearAD + 543} (${sortedFilteredHolidays.length} วัน)`;
  }, [viewMode, cursorDate, weekCells, activeDayCell, sortedFilteredHolidays.length]);

  const handleDropOnCell = (e: React.DragEvent, cell: CalendarGridCell) => {
    e.preventDefault();
    setDragOverAdIso(null);
    const raw = e.dataTransfer.getData('application/x-iab-holiday');
    if (!raw) return;
    try {
      const payload = JSON.parse(raw);
      if (payload?.kind === 'holiday' && payload?.holiday) {
        onMoveHoliday(payload.holiday as HolidayItem, cell.beIso);
      }
    } catch {
      // ignore malformed drop payload
    }
  };

  const handleDragHolidayStart = (e: React.DragEvent, holiday: HolidayItem) => {
    e.stopPropagation();
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(
      'application/x-iab-holiday',
      JSON.stringify({ kind: 'holiday', holiday })
    );
  };

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      {/* LEFT SIDEBAR: Create CTA + Monthly Holiday List + Type Settings */}
      <aside className="w-full lg:w-72 shrink-0 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
        <button
          type="button"
          onClick={() => onAddHoliday(activeDayCell.beIso)}
          className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer shadow-xs"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>เพิ่มวันหยุดพิเศษ/นักขัตฤกษ์</span>
        </button>

        {/* Monthly Holiday List */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
              วันหยุดประจำเดือน{THAI_MONTHS_FULL[cursorDate.monthIndex]}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {monthlyHolidays.length} วัน
            </span>
          </div>

          {monthlyHolidays.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 px-3 py-4 text-center text-[11px] text-slate-400 dark:text-slate-500">
              ไม่มีวันหยุดในเดือนนี้ · คลิกวันที่บนปฏิทินเพื่อเพิ่ม
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[320px] overflow-y-auto pr-0.5">
              {monthlyHolidays.map(h => {
                const theme = getHolidayColorTheme(h.type, holidayTypes, holidayTypeColors);
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => onEditHoliday(h)}
                    title={`${h.name} · ${h.type}${h.isRecurringAnnual ? ' (ประจำทุกปี)' : ''}`}
                    className={`w-full text-left rounded-lg border px-3 py-2 flex items-start justify-between gap-2 text-xs transition cursor-pointer ${theme.softBoxClass}`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 mt-1 ${theme.dotClass}`} />
                      <div className="min-w-0">
                        <div className="font-semibold leading-snug line-clamp-2">{h.name}</div>
                        <div className="mt-0.5 text-[10px] opacity-80 flex items-center gap-1.5">
                          <span className="font-mono font-bold tabular-nums">
                            {formatThaiDayMonthShort(h.date)}
                          </span>
                          {h.isRecurringAnnual && <span>· ประจำทุกปี</span>}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Compact Holiday Type Filter / Color Legend */}
        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              สีตามประเภทวันหยุด
            </span>
            {selectedTypeFilter && (
              <button
                type="button"
                onClick={() => setSelectedTypeFilter(null)}
                className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-0.5 cursor-pointer"
              >
                <X className="w-3 h-3" />
                <span>ทั้งหมด</span>
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {holidayTypes.map((typeName, idx) => {
              const theme = getHolidayColorTheme(typeName, holidayTypes, holidayTypeColors);
              const isSelected = selectedTypeFilter === typeName;
              return (
                <button
                  key={`${typeName}_${idx}`}
                  type="button"
                  onClick={() => setSelectedTypeFilter(prev => (prev === typeName ? null : typeName))}
                  className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-medium transition cursor-pointer ${
                    isSelected ? theme.softBoxActiveClass : theme.softBoxClass
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full shrink-0 ${theme.dotClass}`} />
                  <span className="truncate max-w-[140px]">{typeName}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onOpenHolidayTypesModal}
            className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Settings className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>ตั้งค่าประเภทวันหยุด</span>
            </span>
            <span className="px-1.5 py-0.5 rounded-md text-[10px] bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-mono font-bold tabular-nums">
              {holidayTypes.length}
            </span>
          </button>
        </div>
      </aside>

      {/* RIGHT PANEL: Full Calendar Workspace */}
      <div className="flex-1 min-w-0 w-full bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        {/* Top Calendar Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Prev / Next + Today */}
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg overflow-hidden border border-indigo-200/70 dark:border-slate-700">
              <button
                type="button"
                onClick={() => handleNavigate(-1)}
                className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1 transition cursor-pointer border-r border-indigo-200/70 dark:border-slate-700"
                title="ก่อนหน้า"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">ก่อนหน้า</span>
              </button>
              <button
                type="button"
                onClick={() => handleNavigate(1)}
                className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1 transition cursor-pointer"
                title="ถัดไป"
              >
                <span className="hidden sm:inline">ถัดไป</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={handleToday}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer"
            >
              วันนี้
            </button>
          </div>

          {/* Center Period Heading */}
          <h3 className="text-base sm:text-lg font-bold text-slate-800 dark:text-slate-100 tracking-tight text-left md:text-center tabular-nums">
            {periodTitle}
          </h3>

          {/* Right View Switcher */}
          <div className="inline-flex rounded-lg overflow-hidden border border-indigo-200/70 dark:border-slate-700 self-start md:self-auto">
            {(
              [
                { id: 'month', label: 'เดือน' },
                { id: 'week', label: 'สัปดาห์' },
                { id: 'day', label: 'วัน' },
                { id: 'list', label: 'รายการ' }
              ] as const
            ).map((tab, idx) => {
              const active = viewMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setViewMode(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                    idx > 0 ? 'border-l border-indigo-200/70 dark:border-slate-700' : ''
                  } ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* MONTH VIEW */}
        {viewMode === 'month' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <div className="min-w-[640px]">
              {/* Day of week header */}
              <div className="grid grid-cols-7 bg-slate-100/90 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800">
                {THAI_WEEKDAYS_SHORT.map((dayName, idx) => (
                  <div
                    key={dayName}
                    className={`py-2.5 px-2 text-center text-xs font-semibold ${
                      idx === 0 || idx === 6
                        ? 'text-slate-600 dark:text-slate-300'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {dayName}
                  </div>
                ))}
              </div>

              {/* 6-week Calendar Grid */}
              <div className="grid grid-cols-7">
                {monthGridCells.map((cell, idx) => {
                  const dayHolidays = holidaysByAdIso.get(cell.adIso) || [];
                  const isDragOver = dragOverAdIso === cell.adIso;
                  const isLastCol = (idx + 1) % 7 === 0;
                  const isLastRow = idx >= 35;

                  return (
                    <div
                      key={cell.adIso}
                      onClick={() => onAddHoliday(cell.beIso)}
                      onDragOver={e => {
                        e.preventDefault();
                        if (dragOverAdIso !== cell.adIso) {
                          setDragOverAdIso(cell.adIso);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverAdIso === cell.adIso) {
                          setDragOverAdIso(null);
                        }
                      }}
                      onDrop={e => handleDropOnCell(e, cell)}
                      className={`group relative min-h-[104px] p-1.5 sm:p-2 flex flex-col gap-1 transition cursor-pointer ${
                        !isLastCol ? 'border-r border-slate-200 dark:border-slate-800' : ''
                      } ${!isLastRow ? 'border-b border-slate-200 dark:border-slate-800' : ''} ${
                        isDragOver
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 ring-2 ring-inset ring-indigo-500'
                          : cell.isToday
                            ? 'bg-indigo-50/75 dark:bg-indigo-950/30 hover:bg-indigo-50 dark:hover:bg-indigo-950/45'
                            : cell.isCurrentMonth
                              ? 'bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                              : 'bg-slate-50/50 dark:bg-slate-950/40 hover:bg-slate-100/60 dark:hover:bg-slate-800/30'
                      }`}
                    >
                      {/* Top Day Number Row */}
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className="opacity-0 group-hover:opacity-100 text-[10px] font-medium text-indigo-600 dark:text-indigo-400 transition px-1"
                          title="เพิ่มวันหยุด"
                        >
                          + เพิ่ม
                        </span>
                        <span
                          className={`text-xs tabular-nums leading-none ${
                            cell.isToday
                              ? 'w-6 h-6 rounded-full bg-indigo-600 text-white font-bold flex items-center justify-center'
                              : cell.isCurrentMonth
                                ? 'font-medium text-slate-700 dark:text-slate-200 pr-0.5 pt-0.5'
                                : 'font-normal text-slate-400 dark:text-slate-600 pr-0.5 pt-0.5'
                          }`}
                        >
                          {cell.day}
                        </span>
                      </div>

                      {/* Holiday Event Bars */}
                      <div className="space-y-1">
                        {dayHolidays.map(h => {
                          const theme = getHolidayColorTheme(h.type, holidayTypes, holidayTypeColors);
                          return (
                            <button
                              key={h.id}
                              type="button"
                              draggable
                              onDragStart={e => handleDragHolidayStart(e, h)}
                              onClick={e => {
                                e.stopPropagation();
                                onEditHoliday(h);
                              }}
                              title={`${h.name} (${h.type}) · ${h.branch || 'ทุกสาขา'} · ${
                                h.skipFine !== false ? 'ยกเว้นค่าปรับอัตโนมัติ' : 'คิดค่าปรับปกติ'
                              }${h.isRecurringAnnual ? ' · ประจำทุกปี' : ''}`}
                              className={`w-full text-left rounded px-2 py-1 text-[11px] font-semibold truncate cursor-pointer transition shadow-2xs ${theme.barClass}`}
                            >
                              {h.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* WEEK VIEW */}
        {viewMode === 'week' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <div className="min-w-[680px] grid grid-cols-7">
              {weekCells.map((cell, idx) => {
                const dayHolidays = holidaysByAdIso.get(cell.adIso) || [];
                const isDragOver = dragOverAdIso === cell.adIso;
                return (
                  <div
                    key={cell.adIso}
                    onClick={() => onAddHoliday(cell.beIso)}
                    onDragOver={e => {
                      e.preventDefault();
                      if (dragOverAdIso !== cell.adIso) setDragOverAdIso(cell.adIso);
                    }}
                    onDragLeave={() => {
                      if (dragOverAdIso === cell.adIso) setDragOverAdIso(null);
                    }}
                    onDrop={e => handleDropOnCell(e, cell)}
                    className={`min-h-[300px] flex flex-col cursor-pointer transition ${
                      idx < 6 ? 'border-r border-slate-200 dark:border-slate-800' : ''
                    } ${
                      isDragOver
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 ring-2 ring-inset ring-indigo-500'
                        : cell.isToday
                          ? 'bg-indigo-50/70 dark:bg-indigo-950/25'
                          : 'bg-white dark:bg-slate-900 hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="px-2 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/70 flex flex-col items-center gap-1">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {THAI_WEEKDAYS_SHORT[cell.weekday]}
                      </span>
                      <span
                        className={`text-xs tabular-nums ${
                          cell.isToday
                            ? 'w-6 h-6 rounded-full bg-indigo-600 text-white font-bold flex items-center justify-center'
                            : 'font-bold text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {cell.day}
                      </span>
                    </div>

                    <div className="p-2 space-y-2 flex-1">
                      {dayHolidays.map(h => {
                        const theme = getHolidayColorTheme(h.type, holidayTypes, holidayTypeColors);
                        return (
                          <div
                            key={h.id}
                            draggable
                            onDragStart={e => handleDragHolidayStart(e, h)}
                            onClick={e => {
                              e.stopPropagation();
                              onEditHoliday(h);
                            }}
                            className={`rounded-lg p-2 text-xs font-semibold cursor-pointer shadow-2xs transition ${theme.barClass}`}
                          >
                            <div className="line-clamp-2 leading-snug">{h.name}</div>
                            <div className="mt-1 text-[10px] opacity-90 font-normal truncate">
                              {h.type}
                            </div>
                          </div>
                        );
                      })}
                      {dayHolidays.length === 0 && (
                        <div className="h-full min-h-[120px] flex items-center justify-center opacity-0 hover:opacity-100 transition">
                          <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                            + เพิ่มวันหยุด
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* DAY VIEW */}
        {viewMode === 'day' && (
          <div
            onDragOver={e => {
              e.preventDefault();
              if (dragOverAdIso !== activeDayCell.adIso) setDragOverAdIso(activeDayCell.adIso);
            }}
            onDragLeave={() => {
              if (dragOverAdIso === activeDayCell.adIso) setDragOverAdIso(null);
            }}
            onDrop={e => handleDropOnCell(e, activeDayCell)}
            className={`rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4 min-h-[280px] transition ${
              dragOverAdIso === activeDayCell.adIso
                ? 'bg-indigo-50/70 dark:bg-indigo-950/40 ring-2 ring-indigo-500'
                : 'bg-slate-50/40 dark:bg-slate-900'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  วันที่ {activeDayCell.beIso}
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {periodTitle}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onAddHoliday(activeDayCell.beIso)}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>เพิ่มวันหยุดในวันนี้</span>
              </button>
            </div>

            {(() => {
              const items = holidaysByAdIso.get(activeDayCell.adIso) || [];
              if (items.length === 0) {
                return (
                  <div className="py-12 text-center space-y-2">
                    <CalendarIcon className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      ยังไม่มีวันหยุดพิเศษหรือนักขัตฤกษ์ในวันที่ {formatThaiDisplayDate(activeDayCell.beIso)}
                    </p>
                  </div>
                );
              }
              return (
                <div className="space-y-2.5">
                  {items.map(h => {
                    const theme = getHolidayColorTheme(h.type, holidayTypes, holidayTypeColors);
                    return (
                      <div
                        key={h.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-white dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <span className={`w-3 h-3 rounded-full mt-1 shrink-0 ${theme.dotClass}`} />
                          <div className="min-w-0 space-y-1">
                            <div className="font-bold text-sm text-slate-900 dark:text-slate-100">
                              {h.name}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                              <span className={`px-2 py-0.5 rounded-md border font-medium ${theme.badgeClass}`}>
                                {h.type}
                              </span>
                              {h.isRecurringAnnual && <span>ประจำทุกปี</span>}
                              <span>สาขา: {h.branch || 'ทุกสาขา'}</span>
                              <span>·</span>
                              <span
                                className={
                                  h.skipFine !== false
                                    ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                                    : 'text-amber-700 dark:text-amber-300 font-semibold'
                                }
                              >
                                {h.skipFine !== false ? 'ยกเว้นค่าปรับอัตโนมัติ' : 'คิดค่าปรับปกติ'}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                          <button
                            type="button"
                            onClick={() => onEditHoliday(h)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-1 transition cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>แก้ไข</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteHoliday(h)}
                            className="px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800/70 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-1 transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ลบ</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        )}

        {/* LIST VIEW (รายการ) */}
        {viewMode === 'list' && (
          <div className="space-y-3">
            <div className="relative max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={listSearch}
                onChange={e => setListSearch(e.target.value)}
                placeholder="ค้นหาชื่อวันหยุด วันที่ หรือประเภท..."
                className="w-full pl-9 pr-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500"
              />
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 font-bold">
                  <tr>
                    <th className="py-3 px-4">วันที่ (พ.ศ.)</th>
                    <th className="py-3 px-4">ชื่อวันหยุด</th>
                    <th className="py-3 px-4">ประเภทวันหยุด</th>
                    <th className="py-3 px-4">สาขาที่ใช้บังคับ</th>
                    <th className="py-3 px-4">การยกเว้นค่าปรับ</th>
                    <th className="py-3 px-4 text-right">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                  {sortedFilteredHolidays.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400 dark:text-slate-500">
                        ไม่พบข้อมูลวันหยุดที่ตรงกับเงื่อนไข
                      </td>
                    </tr>
                  ) : (
                    sortedFilteredHolidays.map(h => {
                      const theme = getHolidayColorTheme(h.type, holidayTypes, holidayTypeColors);
                      return (
                        <tr key={h.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                              {h.date}
                            </div>
                            <div className="text-[11px] text-slate-400 dark:text-slate-500">
                              {formatThaiDisplayDate(h.date)}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {h.name}
                            </div>
                            {h.isRecurringAnnual && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                วันหยุดประจำทุกปี
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${theme.badgeClass}`}
                            >
                              <span className={`w-2 h-2 rounded-full ${theme.dotClass}`} />
                              <span>{h.type}</span>
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                            {h.branch || 'ทุกสาขา'}
                          </td>
                          <td
                            className={`py-3 px-4 font-semibold whitespace-nowrap ${
                              h.skipFine !== false
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : 'text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {h.skipFine !== false ? 'ยกเว้นค่าปรับอัตโนมัติ' : 'คิดค่าปรับปกติ'}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => onEditHoliday(h)}
                                className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition cursor-pointer"
                                title="แก้ไขวันหยุด"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteHoliday(h)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer"
                                title="ลบวันหยุด"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

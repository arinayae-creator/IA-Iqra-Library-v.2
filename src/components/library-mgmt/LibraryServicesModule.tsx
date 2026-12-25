import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Calendar,
  Check,
  Clock,
  DoorOpen,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Info,
  Lock,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Square,
  Trash2,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import {
  DEFAULT_CLASS_PERIODS,
  DEFAULT_LIBRARY_ROOMS,
  DEFAULT_OPAC_SERVICE_PAGES,
  DEFAULT_PC_STATIONS,
  LM_CONFIG_KEYS,
  OpacServicePageItem,
  PcStationConfigItem,
  RoomBookingItem,
  loadLmData,
  saveLmData,
} from '../../types/libraryManagement';
import { getPortalAdminAuthToken } from '../../types/systemAdminPortal';

interface LibraryServicesModuleProps {
  activeSubItemId: string;
  currentOperator: string;
  onNotify?: (msg: string, variant?: 'success' | 'warning' | 'error') => void;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function getAuthHeaders(withJson = false): Record<string, string> {
  const token = getPortalAdminAuthToken();
  const h: Record<string, string> = {};
  if (withJson) h['Content-Type'] = 'application/json';
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

export const LibraryServicesModule: React.FC<LibraryServicesModuleProps> = ({
  activeSubItemId,
  currentOperator,
  onNotify,
}) => {
  if (activeSubItemId === 'svc_room_booking') {
    return <RoomBookingView currentOperator={currentOperator} onNotify={onNotify} />;
  }
  if (activeSubItemId === 'svc_pc_logs') {
    return <PcLogsAdminView onNotify={onNotify} />;
  }
  if (activeSubItemId === 'svc_gate_counter') {
    return <GateCounterView onNotify={onNotify} />;
  }
  return <OpacCmsManagerView onNotify={onNotify} />;
};

// ============================================================================
// 1. OPAC Content / Service Menu CMS (svc_opac_cms)
// ============================================================================
const ICON_OPTIONS: Array<{ key: OpacServicePageItem['iconKey']; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'shield', label: 'ระเบียบ/ข้อปฏิบัติ', Icon: Shield },
  { key: 'book', label: 'คู่มือ/หนังสือ', Icon: BookOpen },
  { key: 'clock', label: 'เวลาให้บริการ', Icon: Clock },
  { key: 'monitor', label: 'คอมพิวเตอร์/สื่อดิจิทัล', Icon: Monitor },
  { key: 'users', label: 'สมาชิก/กลุ่มผู้ใช้', Icon: Users },
  { key: 'calendar', label: 'ปฏิทิน/จองห้อง', Icon: Calendar },
  { key: 'file', label: 'เอกสาร/แบบฟอร์ม', Icon: FileText },
  { key: 'info', label: 'ข้อมูลทั่วไป', Icon: Info },
];

const OpacCmsManagerView: React.FC<{ onNotify?: LibraryServicesModuleProps['onNotify'] }> = ({ onNotify }) => {
  const [pages, setPages] = useState<OpacServicePageItem[]>(DEFAULT_OPAC_SERVICE_PAGES);
  const [selectedId, setSelectedId] = useState<string>(DEFAULT_OPAC_SERVICE_PAGES[0].id);
  const [draft, setDraft] = useState<OpacServicePageItem>(DEFAULT_OPAC_SERVICE_PAGES[0]);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    loadLmData<OpacServicePageItem[]>(LM_CONFIG_KEYS.SVC_OPAC_CMS, DEFAULT_OPAC_SERVICE_PAGES)
      .then(saved => {
        const list = Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_OPAC_SERVICE_PAGES;
        const sorted = [...list].sort((a, b) => a.sortOrder - b.sortOrder);
        setPages(sorted);
        setSelectedId(sorted[0].id);
        setDraft(sorted[0]);
      })
      .catch(() => {});
  }, []);

  const persistPages = async (next: OpacServicePageItem[], msg?: string) => {
    const normalized = next.map((p, idx) => ({ ...p, sortOrder: idx + 1 }));
    setPages(normalized);
    const ok = await saveLmData(LM_CONFIG_KEYS.SVC_OPAC_CMS, normalized, 'iab-opac-cms-updated');
    try {
      window.dispatchEvent(new CustomEvent('iab-opac-cms-updated', { detail: normalized }));
    } catch {}
    if (ok && msg) onNotify?.(msg, 'success');
  };

  const handleSelectPage = (p: OpacServicePageItem) => {
    setIsCreating(false);
    setSelectedId(p.id);
    setDraft({ ...p });
  };

  const handleStartNew = () => {
    const blank: OpacServicePageItem = {
      id: `svc_page_${Date.now()}`,
      slug: `service-${Date.now().toString().slice(-4)}`,
      titleTh: '',
      titleEn: '',
      summary: '',
      content: '',
      iconKey: 'file',
      isVisible: true,
      sortOrder: pages.length + 1,
      updatedAt: new Date().toISOString(),
    };
    setIsCreating(true);
    setSelectedId(blank.id);
    setDraft(blank);
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.titleTh.trim()) {
      onNotify?.('กรุณาระบุชื่อเมนูบริการภาษาไทย', 'warning');
      return;
    }
    const cleanSlug =
      draft.slug
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '') || `svc-${Date.now().toString().slice(-4)}`;

    const updatedItem: OpacServicePageItem = {
      ...draft,
      slug: cleanSlug,
      titleTh: draft.titleTh.trim(),
      titleEn: draft.titleEn.trim(),
      summary: draft.summary.trim(),
      updatedAt: new Date().toISOString(),
    };

    const next = isCreating
      ? [...pages, updatedItem]
      : pages.map(p => (p.id === updatedItem.id ? updatedItem : p));

    setIsCreating(false);
    setSelectedId(updatedItem.id);
    setDraft(updatedItem);
    await persistPages(next, `บันทึกหน้าบริการ "${updatedItem.titleTh}" และอัปเดตเมนู OPAC แล้ว`);
  };

  const handleToggleVisible = async (id: string) => {
    const next = pages.map(p => (p.id === id ? { ...p, isVisible: !p.isVisible } : p));
    await persistPages(next, 'อัปเดตการแสดงผลบนหน้าเว็บ OPAC แล้ว');
    if (draft.id === id) setDraft(d => ({ ...d, isVisible: !d.isVisible }));
  };

  const handleMove = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= pages.length) return;
    const copy = [...pages];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    await persistPages(copy);
  };

  const handleDelete = async (id: string) => {
    const next = pages.filter(p => p.id !== id);
    await persistPages(next, 'ลบเมนูบริการหน้าเว็บแล้ว');
    if (next.length > 0) {
      setSelectedId(next[0].id);
      setDraft(next[0]);
      setIsCreating(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
            <Globe className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            จัดการข้อมูลแท็บเมนูบริการหน้าเว็บ (OPAC Content / CMS)
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            เพิ่ม แก้ไข เรียงลำดับ หรือเปิด-ปิดแท็บย่อยในเมนู &quot;บริการ&quot; บนหน้าแรก OPAC (เช่น ระเบียบการใช้ห้องสมุด คู่มือการยืม-คืน เวลาเปิดบริการ)
          </p>
        </div>
        <button
          type="button"
          onClick={handleStartNew}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
        >
          <Plus className="w-4 h-4" /> เพิ่มเมนูบริการหน้าเว็บ
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left List */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
          <div className="text-xs font-bold text-slate-700 dark:text-slate-300 px-1 mb-2">
            รายการเมนูบริการบน OPAC ({pages.filter(p => p.isVisible).length}/{pages.length} แสดงผล)
          </div>
          {pages.map((p, idx) => {
            const IconObj = ICON_OPTIONS.find(o => o.key === p.iconKey) || ICON_OPTIONS[0];
            const Icon = IconObj.Icon;
            const active = !isCreating && selectedId === p.id;
            return (
              <div
                key={p.id}
                className={`p-3 rounded-lg border flex items-center gap-2.5 transition-all ${
                  active
                    ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleSelectPage(p)}
                  className="flex-1 min-w-0 text-left flex items-center gap-2.5"
                >
                  <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{p.titleTh}</div>
                    <div className="text-[11px] text-slate-500 truncate">/{p.slug} · {p.isVisible ? 'แสดงบน OPAC' : 'ซ่อนอยู่'}</div>
                  </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleMove(idx, -1)}
                    disabled={idx === 0}
                    className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMove(idx, 1)}
                    disabled={idx === pages.length - 1}
                    className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleVisible(p.id)}
                    className="p-1 text-slate-500 hover:text-blue-600"
                    title={p.isVisible ? 'ซ่อนจาก OPAC' : 'แสดงบน OPAC'}
                  >
                    {p.isVisible ? <Eye className="w-3.5 h-3.5 text-emerald-600" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(p.id)}
                    className="p-1 text-slate-400 hover:text-red-600"
                    title="ลบหน้านี้"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Editor */}
        <form
          onSubmit={handleSaveDraft}
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isCreating ? 'สร้างหน้าข้อมูลบริการใหม่' : `แก้ไขหน้า: ${draft.titleTh || 'ไม่มีชื่อ'}`}
            </h3>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.isVisible}
                onChange={e => setDraft({ ...draft, isVisible: e.target.checked })}
                className="rounded border-slate-300 text-blue-600"
              />
              แสดงผลบนเมนู &quot;บริการ&quot; หน้า OPAC
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ชื่อเมนูบริการ (ภาษาไทย) *</label>
              <input
                type="text"
                required
                value={draft.titleTh}
                onChange={e => setDraft({ ...draft, titleTh: e.target.value })}
                placeholder="เช่น ระเบียบการใช้ห้องสมุด"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ชื่อภาษาอังกฤษ</label>
              <input
                type="text"
                value={draft.titleEn}
                onChange={e => setDraft({ ...draft, titleEn: e.target.value })}
                placeholder="Library Regulations"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">รหัสหน้า (Slug)</label>
              <input
                type="text"
                value={draft.slug}
                onChange={e => setDraft({ ...draft, slug: e.target.value })}
                placeholder="rules, borrowing-guide"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ไอคอนประจำเมนู</label>
              <select
                value={draft.iconKey}
                onChange={e => setDraft({ ...draft, iconKey: e.target.value as any })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                {ICON_OPTIONS.map(o => (
                  <option key={o.key} value={o.key}>{o.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">คำอธิบายสั้น (แสดงใต้หัวข้อบนหน้าเว็บ)</label>
            <input
              type="text"
              value={draft.summary}
              onChange={e => setDraft({ ...draft, summary: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">เนื้อหารายละเอียด *</label>
            <textarea
              rows={9}
              required
              value={draft.content}
              onChange={e => setDraft({ ...draft, content: e.target.value })}
              placeholder="พิมพ์เนื้อหา ระเบียบ ขั้นตอน หรือข้อมูลบริการที่จะให้แสดงบนหน้าเว็บ OPAC..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white leading-relaxed"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
            >
              <Check className="w-4 h-4" /> บันทึกและเผยแพร่ขึ้น OPAC
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// 2. Room & Class Period Booking (svc_room_booking)
// ============================================================================
const RoomBookingView: React.FC<{
  currentOperator: string;
  onNotify?: LibraryServicesModuleProps['onNotify'];
}> = ({ currentOperator, onNotify }) => {
  const [bookings, setBookings] = useState<RoomBookingItem[]>([]);
  const [selectedDate, setSelectedDate] = useState(getTodayIso());
  const [form, setForm] = useState({
    roomName: DEFAULT_LIBRARY_ROOMS[0],
    bookingDate: getTodayIso(),
    periodIdx: 0,
    requesterName: currentOperator || '',
    requesterRole: 'teacher' as RoomBookingItem['requesterRole'],
    classOrDepartment: '',
    subjectOrPurpose: '',
    attendeeCount: 35,
    lockWholeLibrary: true,
    notes: '',
  });

  useEffect(() => {
    loadLmData<RoomBookingItem[]>(LM_CONFIG_KEYS.SVC_ROOM_BOOKINGS, [])
      .then(saved => {
        if (Array.isArray(saved)) setBookings(saved);
      })
      .catch(() => {});
  }, []);

  const persistBookings = async (next: RoomBookingItem[], msg?: string) => {
    setBookings(next);
    const ok = await saveLmData(LM_CONFIG_KEYS.SVC_ROOM_BOOKINGS, next);
    if (ok && msg) onNotify?.(msg, 'success');
  };

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    const period = DEFAULT_CLASS_PERIODS[form.periodIdx] || DEFAULT_CLASS_PERIODS[0];
    if (!form.requesterName.trim() || !form.subjectOrPurpose.trim()) {
      onNotify?.('กรุณาระบุชื่อผู้จองและรายวิชา/วัตถุประสงค์', 'warning');
      return;
    }

    // Conflict check against active bookings on same date & period
    const activeSameSlot = bookings.filter(
      b =>
        b.status !== 'cancelled' &&
        b.bookingDate === form.bookingDate &&
        b.periodLabel === period.label
    );

    const wholeLibConflict = activeSameSlot.find(b => b.lockWholeLibrary);
    if (wholeLibConflict) {
      onNotify?.(
        `ไม่สามารถจองซ้อนได้: ${period.label} ถูกล็อคทั้งห้องสมุดโดย "${wholeLibConflict.requesterName}" (${wholeLibConflict.subjectOrPurpose})`,
        'error'
      );
      return;
    }
    if (form.lockWholeLibrary && activeSameSlot.length > 0) {
      onNotify?.(
        `ไม่สามารถล็อคทั้งห้องสมุดได้ เนื่องจากมีการจองพื้นที่อื่นใน ${period.label} อยู่แล้ว (${activeSameSlot[0].roomName})`,
        'error'
      );
      return;
    }
    const roomConflict = activeSameSlot.find(b => b.roomName === form.roomName);
    if (roomConflict) {
      onNotify?.(
        `พื้นที่ "${form.roomName}" ถูกจองแล้วใน ${period.label} โดย ${roomConflict.requesterName}`,
        'error'
      );
      return;
    }

    const item: RoomBookingItem = {
      id: `rmb_${Date.now()}`,
      roomName: form.roomName,
      bookingDate: form.bookingDate,
      periodLabel: period.label,
      startTime: period.start,
      endTime: period.end,
      requesterName: form.requesterName.trim(),
      requesterRole: form.requesterRole,
      classOrDepartment: form.classOrDepartment.trim() || '-',
      subjectOrPurpose: form.subjectOrPurpose.trim(),
      attendeeCount: Math.max(1, Number(form.attendeeCount) || 1),
      lockWholeLibrary: form.lockWholeLibrary,
      status: 'approved',
      notes: form.notes.trim(),
      createdAt: new Date().toISOString(),
    };
    await persistBookings([item, ...bookings], `บันทึกการจอง "${item.periodLabel}" เรียบร้อยแล้ว`);
    setSelectedDate(form.bookingDate);
    setForm(f => ({ ...f, subjectOrPurpose: '', notes: '' }));
  };

  const dayBookings = useMemo(
    () => bookings.filter(b => b.bookingDate === selectedDate && b.status !== 'cancelled'),
    [bookings, selectedDate]
  );

  const updateStatus = (id: string, status: RoomBookingItem['status']) => {
    void persistBookings(
      bookings.map(b => (b.id === id ? { ...b, status } : b)),
      status === 'cancelled' ? 'ยกเลิกการจองเรียบร้อยแล้ว' : 'อัปเดตสถานะการจองแล้ว'
    );
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
            <DoorOpen className="w-5 h-5 text-teal-600 dark:text-teal-400" />
            จองใช้ห้องสมุดและคาบเรียน (Room &amp; Class Booking)
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ระบบตารางจองพื้นที่ห้องสมุดสำหรับครูและนักเรียน พร้อมตรวจการจองชนคาบอัตโนมัติและโหมดล็อคห้องสมุดทั้งพื้นที่
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500">ดูตารางวันที่:</span>
          <input
            type="date"
            value={selectedDate}
            onChange={e => setSelectedDate(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Booking Form */}
        <form
          onSubmit={handleCreateBooking}
          className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5"
        >
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">บันทึกการจองพื้นที่ / คาบเรียน</h3>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">พื้นที่ / ห้องที่ต้องการจอง</label>
            <select
              value={form.roomName}
              onChange={e => setForm({ ...form, roomName: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            >
              {DEFAULT_LIBRARY_ROOMS.map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">วันที่ใช้พื้นที่</label>
              <input
                type="date"
                value={form.bookingDate}
                onChange={e => setForm({ ...form, bookingDate: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">คาบเรียน / ช่วงเวลา</label>
              <select
                value={form.periodIdx}
                onChange={e => setForm({ ...form, periodIdx: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                {DEFAULT_CLASS_PERIODS.map((p, idx) => (
                  <option key={p.label} value={idx}>{p.label}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ชื่อผู้จอง (ครู/เจ้าหน้าที่) *</label>
              <input
                type="text"
                required
                value={form.requesterName}
                onChange={e => setForm({ ...form, requesterName: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ชั้นเรียน / กลุ่มสาระ</label>
              <input
                type="text"
                value={form.classOrDepartment}
                onChange={e => setForm({ ...form, classOrDepartment: e.target.value })}
                placeholder="เช่น ม.2/1, กลุ่มสาระภาษาไทย"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">รายวิชา / กิจกรรม *</label>
              <input
                type="text"
                required
                value={form.subjectOrPurpose}
                onChange={e => setForm({ ...form, subjectOrPurpose: e.target.value })}
                placeholder="เช่น วิชาค้นคว้าอิสระ IS, อ่านนอกเวลา"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">จำนวนคน</label>
              <input
                type="number"
                min={1}
                value={form.attendeeCount}
                onChange={e => setForm({ ...form, attendeeCount: Number(e.target.value) || 1 })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/50 text-xs text-amber-800 dark:text-amber-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.lockWholeLibrary}
              onChange={e => setForm({ ...form, lockWholeLibrary: e.target.checked })}
              className="rounded border-amber-400 text-amber-600"
            />
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>ล็อคพื้นที่ทั้งห้องสมุดสำหรับคาบเรียนนี้ (ป้องกันการจองซ้อนโซนอื่น)</span>
          </label>
          <button
            type="submit"
            className="w-full py-2.5 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 text-white"
          >
            + ยืนยันการจองพื้นที่
          </button>
        </form>

        {/* Right: Daily Period Timetable */}
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              ตารางการใช้พื้นที่ห้องสมุด วันที่ {selectedDate}
            </h3>
            <span className="text-xs text-slate-500 tabular-nums">จองแล้ว {dayBookings.length} คาบ</span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            {DEFAULT_CLASS_PERIODS.map(p => {
              const slotBookings = dayBookings.filter(b => b.periodLabel === p.label);
              return (
                <div key={p.label} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="font-semibold text-slate-700 dark:text-slate-300 w-44 shrink-0 tabular-nums">{p.label}</div>
                  <div className="flex-1">
                    {slotBookings.length === 0 ? (
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium">ว่าง — สามารถจองใช้พื้นที่ได้</span>
                    ) : (
                      <div className="space-y-1.5">
                        {slotBookings.map(b => (
                          <div
                            key={b.id}
                            className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                              b.lockWholeLibrary
                                ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800'
                                : 'bg-teal-50/60 dark:bg-teal-950/20 border-teal-200 dark:border-teal-800'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                                {b.lockWholeLibrary && <Lock className="w-3 h-3 text-amber-600 shrink-0" />}
                                {b.subjectOrPurpose} ({b.classOrDepartment})
                              </div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-400">
                                {b.roomName} · ผู้จอง: {b.requesterName} · {b.attendeeCount} คน
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => updateStatus(b.id, 'cancelled')}
                              className="text-[11px] font-semibold text-red-600 hover:underline shrink-0"
                            >
                              ยกเลิก
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 3. PC & Internet Logs Admin Console (svc_pc_logs)
// ============================================================================
const PcLogsAdminView: React.FC<{ onNotify?: LibraryServicesModuleProps['onNotify'] }> = ({ onNotify }) => {
  const [stations, setStations] = useState<PcStationConfigItem[]>(DEFAULT_PC_STATIONS);
  const [logs, setLogs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [newStation, setNewStation] = useState({ code: '', name: '', zone: 'โซนคอมพิวเตอร์' });
  const [quickStart, setQuickStart] = useState({
    stationId: 'PC-01',
    barcode: '',
    memberName: '',
    durationMinutes: 60,
    purpose: 'สืบค้นข้อมูล / ทำรายงาน',
  });

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [cfgStations, usageResp] = await Promise.all([
        loadLmData<PcStationConfigItem[]>(LM_CONFIG_KEYS.SVC_PC_STATIONS, DEFAULT_PC_STATIONS),
        fetch('/api/computer-usage', { headers: getAuthHeaders(), credentials: 'include' })
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      const stList = Array.isArray(cfgStations) && cfgStations.length > 0 ? cfgStations : DEFAULT_PC_STATIONS;
      setStations(stList);
      setLogs(Array.isArray(usageResp?.logs) ? usageResp.logs : []);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeByStation = useMemo(() => {
    const map = new Map<string, any>();
    logs.forEach(l => {
      if (l?.status === 'active' && l?.stationId && !map.has(l.stationId)) {
        map.set(l.stationId, l);
      }
    });
    return map;
  }, [logs]);

  const handleStartSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickStart.barcode.trim() && !quickStart.memberName.trim()) {
      onNotify?.('กรุณาระบุรหัสสมาชิกหรือชื่อผู้ใช้งาน', 'warning');
      return;
    }
    try {
      const resp = await fetch('/api/computer-usage', {
        method: 'POST',
        headers: getAuthHeaders(true),
        credentials: 'include',
        body: JSON.stringify(quickStart),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.success) {
        onNotify?.(data?.error || 'เปิดใช้งานเครื่องไม่สำเร็จ', 'error');
        return;
      }
      if (Array.isArray(data.logs)) setLogs(data.logs);
      setQuickStart(s => ({ ...s, barcode: '', memberName: '' }));
      onNotify?.(`เปิดใช้งานเครื่อง ${quickStart.stationId} เรียบร้อยแล้ว`, 'success');
    } catch {
      onNotify?.('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้', 'error');
    }
  };

  const handleCheckoutSession = async (session: any) => {
    try {
      const resp = await fetch(`/api/computer-usage/${encodeURIComponent(session.id)}/checkout`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        credentials: 'include',
        body: JSON.stringify({ clientDeviceId: session.clientDeviceId || '' }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.success) {
        onNotify?.(data?.error || 'ปิดการใช้งานเครื่องไม่สำเร็จ', 'error');
        return;
      }
      if (Array.isArray(data.logs)) setLogs(data.logs);
      onNotify?.(`คืนเครื่อง ${session.stationId} เรียบร้อยแล้ว`, 'success');
    } catch {
      onNotify?.('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้', 'error');
    }
  };

  const handleAddStation = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = newStation.code.trim().toUpperCase();
    if (!code) return;
    if (stations.some(s => s.code === code)) {
      onNotify?.(`มีรหัสเครื่อง ${code} อยู่แล้ว`, 'warning');
      return;
    }
    const next: PcStationConfigItem[] = [
      ...stations,
      { id: code, code, name: newStation.name.trim() || `เครื่อง ${code}`, zone: newStation.zone.trim() || 'โซนคอมพิวเตอร์', status: 'available' },
    ];
    setStations(next);
    await saveLmData(LM_CONFIG_KEYS.SVC_PC_STATIONS, next);
    setNewStation({ code: '', name: '', zone: 'โซนคอมพิวเตอร์' });
    onNotify?.(`เพิ่มเครื่อง ${code} ในระบบแล้ว`, 'success');
  };

  const toggleMaintenance = async (id: string) => {
    const next: PcStationConfigItem[] = stations.map(s =>
      s.id === id ? { ...s, status: s.status === 'maintenance' ? 'available' : 'maintenance' } : s
    );
    setStations(next);
    await saveLmData(LM_CONFIG_KEYS.SVC_PC_STATIONS, next);
  };

  const removeStation = async (id: string) => {
    const next = stations.filter(s => s.id !== id);
    setStations(next);
    await saveLmData(LM_CONFIG_KEYS.SVC_PC_STATIONS, next);
    onNotify?.(`ลบเครื่อง ${id} ออกจากรายการแล้ว`, 'success');
  };

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(l =>
      `${l.stationId || ''} ${l.memberName || ''} ${l.barcode || ''} ${l.purpose || ''}`.toLowerCase().includes(q)
    );
  }, [logs, searchQuery]);

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
            <Monitor className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            จัดการระบบคอมพิวเตอร์และอินเทอร์เน็ต (PC &amp; Internet Logs)
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ตรวจสอบสถานะเครื่องคอมพิวเตอร์ลูกข่ายแบบเรียลไทม์ เปิด-ปิดรอบการใช้งานให้สมาชิก และดูประวัติย้อนหลังเชื่อมต่อกับระบบลงทะเบียนหน้าเว็บ
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} /> รีเฟรชสถานะเครื่อง
        </button>
      </div>

      {/* Live Station Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {stations.map(st => {
          const activeSession = activeByStation.get(st.code);
          const isMaint = st.status === 'maintenance';
          return (
            <div
              key={st.id}
              className={`bg-white dark:bg-slate-900 rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                activeSession
                  ? 'border-blue-400 dark:border-blue-700'
                  : isMaint
                    ? 'border-amber-300 dark:border-amber-800 opacity-85'
                    : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Monitor className={`w-4 h-4 ${activeSession ? 'text-blue-600' : isMaint ? 'text-amber-500' : 'text-emerald-600'}`} />
                    {st.code}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">{st.name} · {st.zone}</div>
                </div>
                <span
                  className={`text-[11px] font-bold ${
                    activeSession
                      ? 'text-blue-600 dark:text-blue-400'
                      : isMaint
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {activeSession ? 'กำลังใช้งาน' : isMaint ? 'ปิดปรับปรุง' : 'ว่างพร้อมใช้'}
                </span>
              </div>

              {activeSession ? (
                <div className="p-2.5 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 text-xs space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-white">{activeSession.memberName}</div>
                  <div className="text-[11px] text-slate-500">
                    รหัส {activeSession.barcode} · เริ่ม {new Date(activeSession.startedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น. ({activeSession.durationMinutes || 30} นาที)
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCheckoutSession(activeSession)}
                    className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-rose-600 hover:bg-rose-700 text-white"
                  >
                    <Square className="w-3 h-3" /> จบการใช้งาน / คืนเครื่อง
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <button
                    type="button"
                    onClick={() => toggleMaintenance(st.id)}
                    className="inline-flex items-center gap-1 text-slate-500 hover:text-amber-600"
                  >
                    <Wrench className="w-3.5 h-3.5" /> {isMaint ? 'เปิดใช้งานปกติ' : 'แจ้งซ่อม/ปิดเครื่อง'}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeStation(st.id)}
                    className="text-slate-400 hover:text-red-600"
                    title="ลบเครื่อง"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Admin Quick-Start Session + Add Station */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleStartSession}
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
        >
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">เปิดใช้งานเครื่องคอมพิวเตอร์แทนผู้ใช้ (เคาน์เตอร์เจ้าหน้าที่)</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              value={quickStart.stationId}
              onChange={e => setQuickStart({ ...quickStart, stationId: e.target.value })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            >
              {stations.filter(s => s.status === 'available').map(s => (
                <option key={s.code} value={s.code}>{s.code} ({s.name})</option>
              ))}
            </select>
            <input
              type="text"
              value={quickStart.barcode}
              onChange={e => setQuickStart({ ...quickStart, barcode: e.target.value })}
              placeholder="สแกนรหัสสมาชิก / บาร์โค้ด"
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={quickStart.memberName}
              onChange={e => setQuickStart({ ...quickStart, memberName: e.target.value })}
              placeholder="หรือระบุชื่อผู้ใช้ (กรณีทั่วไป)"
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={quickStart.purpose}
              onChange={e => setQuickStart({ ...quickStart, purpose: e.target.value })}
              placeholder="วัตถุประสงค์การใช้งาน"
              className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
            >
              <Play className="w-3.5 h-3.5" /> เริ่มใช้งานเครื่อง
            </button>
          </div>
        </form>

        <form
          onSubmit={handleAddStation}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
        >
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">เพิ่มเครื่องคอมพิวเตอร์ลูกข่ายใหม่</h3>
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={newStation.code}
              onChange={e => setNewStation({ ...newStation, code: e.target.value })}
              placeholder="รหัส เช่น PC-07"
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={newStation.zone}
              onChange={e => setNewStation({ ...newStation, zone: e.target.value })}
              placeholder="โซนที่ตั้ง"
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newStation.name}
              onChange={e => setNewStation({ ...newStation, name: e.target.value })}
              placeholder="ชื่อเรียกเครื่อง เช่น เครื่องที่ 7 (สืบค้น)"
              className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
            >
              + เพิ่ม
            </button>
          </div>
        </form>
      </div>

      {/* Usage History Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">ประวัติการใช้เครื่องคอมพิวเตอร์และอินเทอร์เน็ต ({logs.length})</h3>
          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="ค้นหาชื่อ, รหัส, เครื่อง..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5 font-semibold">เครื่อง</th>
                <th className="px-4 py-2.5 font-semibold">ผู้ใช้งาน</th>
                <th className="px-4 py-2.5 font-semibold">วัตถุประสงค์</th>
                <th className="px-4 py-2.5 font-semibold">เวลาเริ่ม</th>
                <th className="px-4 py-2.5 font-semibold">เวลาสิ้นสุด</th>
                <th className="px-4 py-2.5 font-semibold">สถานะ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">ยังไม่มีประวัติการใช้งานคอมพิวเตอร์</td>
                </tr>
              ) : (
                filteredLogs.slice(0, 60).map((l: any) => (
                  <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 font-bold text-slate-900 dark:text-white">{l.stationId}</td>
                    <td className="px-4 py-2.5">
                      <span className="font-semibold text-slate-900 dark:text-white">{l.memberName}</span>
                      <span className="text-slate-400 ml-1.5">({l.barcode})</span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{l.purpose}</td>
                    <td className="px-4 py-2.5 text-slate-500 tabular-nums whitespace-nowrap">
                      {l.startedAt ? new Date(l.startedAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '-'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 tabular-nums whitespace-nowrap">
                      {l.endedAt ? new Date(l.endedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' น.' : '-'}
                    </td>
                    <td className="px-4 py-2.5 font-semibold">
                      {l.status === 'active' ? (
                        <span className="text-blue-600 dark:text-blue-400">กำลังใช้งาน</span>
                      ) : (
                        <span className="text-emerald-600 dark:text-emerald-400">คืนเครื่องแล้ว</span>
                      )}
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

// ============================================================================
// 4. Gate Counter / Library Check-in Statistics (svc_gate_counter)
// ============================================================================
const GateCounterView: React.FC<{ onNotify?: LibraryServicesModuleProps['onNotify'] }> = ({ onNotify }) => {
  const [logs, setLogs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [purpose, setPurpose] = useState('อ่านหนังสือ / ค้นคว้า');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadAttendance = useCallback(async () => {
    setIsLoading(true);
    try {
      const resp = await fetch('/api/attendance', { headers: getAuthHeaders(), credentials: 'include' });
      const data = await resp.json().catch(() => null);
      setLogs(Array.isArray(data?.logs) ? data.logs : []);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAttendance();
  }, [loadAttendance]);

  const recordCheckIn = async (code: string, customPurpose?: string) => {
    if (!code.trim()) return;
    setIsSubmitting(true);
    try {
      const resp = await fetch('/api/attendance', {
        method: 'POST',
        headers: getAuthHeaders(true),
        credentials: 'include',
        body: JSON.stringify({ barcode: code.trim(), purpose: customPurpose || purpose }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.success) {
        onNotify?.(data?.error || 'บันทึกการเข้าใช้บริการไม่สำเร็จ', 'error');
        return;
      }
      if (Array.isArray(data.logs)) setLogs(data.logs);
      setBarcodeInput('');
      onNotify?.(`บันทึกเข้าห้องสมุด: ${data.entry?.memberName || code}`, 'success');
    } catch {
      onNotify?.('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteLog = async (id: string) => {
    try {
      const resp = await fetch(`/api/attendance/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        credentials: 'include',
      });
      const data = await resp.json().catch(() => null);
      if (Array.isArray(data?.logs)) setLogs(data.logs);
      onNotify?.('ลบรายการบันทึกเข้าห้องสมุดแล้ว', 'success');
    } catch {}
  };

  const todayStr = getTodayIso();
  const monthPrefix = todayStr.slice(0, 7);

  const stats = useMemo(() => {
    const todayLogs = logs.filter(l => String(l.checkedInAt || '').slice(0, 10) === todayStr);
    const monthLogs = logs.filter(l => String(l.checkedInAt || '').slice(0, 7) === monthPrefix);
    const byGroup = new Map<string, number>();
    todayLogs.forEach(l => {
      const grp = String(l.degree || l.memberClass || 'ทั่วไป').trim() || 'ทั่วไป';
      byGroup.set(grp, (byGroup.get(grp) || 0) + 1);
    });
    const breakdown = Array.from(byGroup.entries()).sort((a, b) => b[1] - a[1]);
    return { todayCount: todayLogs.length, monthCount: monthLogs.length, totalCount: logs.length, breakdown };
  }, [logs, todayStr, monthPrefix]);

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
            <UserCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            สถิติผู้เข้าใช้บริการห้องสมุด (Gate Counter / Check-in)
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            สแกนบัตรสมาชิกเข้าห้องสมุดหรือกดนับจำนวนผู้เข้าใช้แบบด่วน เชื่อมฐานข้อมูลเดียวกับหน้าเช็กอิน OPAC
          </p>
        </div>
        <button
          type="button"
          onClick={loadAttendance}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} /> รีเฟรชสถิติ
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">ผู้เข้าใช้บริการวันนี้ ({todayStr})</div>
          <div className="text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            {stats.todayCount.toLocaleString('th-TH')}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">คน-ครั้ง</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">ผู้เข้าใช้เดือนนี้ ({monthPrefix})</div>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
            {stats.monthCount.toLocaleString('th-TH')}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">คน-ครั้ง</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">บันทึกสะสมในระบบ</div>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
            {stats.totalCount.toLocaleString('th-TH')}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">รายการล่าสุด</div>
        </div>
      </div>

      {/* Barcode Scanner & Quick Walk-in Counter */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">สแกนบัตรสมาชิกเข้าห้องสมุด (Barcode Check-in)</h3>
          <form
            onSubmit={e => {
              e.preventDefault();
              void recordCheckIn(barcodeInput);
            }}
            className="flex flex-col sm:flex-row gap-2.5"
          >
            <input
              type="text"
              value={barcodeInput}
              onChange={e => setBarcodeInput(e.target.value)}
              placeholder="สแกนบาร์โค้ด หรือพิมพ์รหัสสมาชิก/ชื่อ แล้วกด Enter..."
              className="flex-1 px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
            <select
              value={purpose}
              onChange={e => setPurpose(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            >
              <option value="อ่านหนังสือ / ค้นคว้า">อ่านหนังสือ / ค้นคว้า</option>
              <option value="ยืม-คืนหนังสือ">ยืม-คืนหนังสือ</option>
              <option value="ใช้คอมพิวเตอร์/อินเทอร์เน็ต">ใช้คอมพิวเตอร์/อินเทอร์เน็ต</option>
              <option value="เข้าเรียนตามคาบเรียน">เข้าเรียนตามคาบเรียน</option>
              <option value="ร่วมกิจกรรมห้องสมุด">ร่วมกิจกรรมห้องสมุด</option>
            </select>
            <button
              type="submit"
              disabled={isSubmitting || !barcodeInput.trim()}
              className="px-5 py-2.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-40"
            >
              เช็กอิน
            </button>
          </form>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
              ปุ่มนับจำนวนแบบด่วน (+1 Walk-in ไม่ต้องสแกนบัตร)
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                { label: '+1 ประถมศึกษา', code: 'WALKIN-ประถม' },
                { label: '+1 มัธยมต้น', code: 'WALKIN-ม.ต้น' },
                { label: '+1 มัธยมปลาย', code: 'WALKIN-ม.ปลาย' },
                { label: '+1 ครู / บุคลากร', code: 'WALKIN-ครูบุคลากร' },
                { label: '+1 บุคคลภายนอก', code: 'WALKIN-บุคคลทั่วไป' },
              ].map(btn => (
                <button
                  key={btn.code}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => recordCheckIn(btn.code, 'Walk-in Gate Counter')}
                  className="px-3 py-2 text-xs font-semibold rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Today Breakdown */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">สรุปกลุ่มผู้เข้าใช้บริการวันนี้</h3>
          {stats.breakdown.length === 0 ? (
            <div className="text-xs text-slate-400 py-8 text-center">ยังไม่มีข้อมูลผู้เข้าใช้บริการวันนี้</div>
          ) : (
            <div className="space-y-2.5">
              {stats.breakdown.slice(0, 6).map(([grp, count]) => {
                const pct = stats.todayCount > 0 ? Math.round((count / stats.todayCount) * 100) : 0;
                return (
                  <div key={grp} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700 dark:text-slate-300 truncate">{grp}</span>
                      <span className="font-bold text-slate-900 dark:text-white tabular-nums">{count} คน ({pct}%)</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Attendance Log */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">บันทึกเวลาเข้าห้องสมุดล่าสุด</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5 font-semibold">วัน-เวลา</th>
                <th className="px-4 py-2.5 font-semibold">ชื่อผู้เข้าใช้บริการ</th>
                <th className="px-4 py-2.5 font-semibold">ชั้น / กลุ่ม</th>
                <th className="px-4 py-2.5 font-semibold">วัตถุประสงค์</th>
                <th className="px-4 py-2.5 font-semibold text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">ยังไม่มีประวัติการเข้าใช้บริการ</td>
                </tr>
              ) : (
                logs.slice(0, 60).map((l: any) => (
                  <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 text-slate-500 tabular-nums whitespace-nowrap">
                      {l.checkedInAt ? new Date(l.checkedInAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '-'}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                      {l.memberName} <span className="text-slate-400 font-normal">({l.barcode})</span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{l.degree || l.memberClass || '-'}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{l.purpose}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteLog(l.id)}
                        className="text-slate-400 hover:text-red-600"
                        title="ลบรายการ"
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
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

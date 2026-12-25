import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  Check,
  CheckCircle2,
  Crown,
  Gift,
  Medal,
  Plus,
  Printer,
  Search,
  Sparkles,
  Star,
  Trash2,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  ActivityParticipant,
  CertificateBatchRecord,
  CertificateThemeId,
  DEFAULT_READING_POINTS_STORE,
  LM_CONFIG_KEYS,
  LibraryActivityItem,
  ReadingPointEntry,
  ReadingPointsStore,
  ReadingRewardItem,
  loadLmData,
  saveLmData,
} from '../../types/libraryManagement';
import { getPortalAdminAuthToken } from '../../types/systemAdminPortal';

interface ReadingPromotionModuleProps {
  activeSubItemId: string;
  onSelectSubItemId?: (id: string) => void;
  currentOperator: string;
  librarySettings?: {
    libraryNameTh?: string;
    institutionName?: string;
  };
  onNotify?: (msg: string, variant?: 'success' | 'warning' | 'error') => void;
}

interface SimpleMember {
  mbrid: number;
  barcode_nmbr: string;
  full_name?: string;
  first_name?: string;
  last_name?: string;
  department?: string;
  grade?: string;
}

function getMemberFullName(m: SimpleMember): string {
  return (m.full_name || `${m.first_name || ''} ${m.last_name || ''}`).trim() || `สมาชิก #${m.mbrid}`;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function getDefaultTermLabel(): string {
  const now = new Date();
  const thaiYear = now.getFullYear() + 543;
  const term = now.getMonth() >= 4 && now.getMonth() <= 9 ? 1 : 2;
  return `ภาคเรียนที่ ${term}/${thaiYear}`;
}

function formatThaiDateLong(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  const months = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
  ];
  return `วันที่ ${d.getDate()} ${months[d.getMonth()]} พ.ศ. ${d.getFullYear() + 543}`;
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function printHtmlViaIframe(htmlDoc: string) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(htmlDoc);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 2000);
    }
  }, 350);
}

const SOURCE_LABELS: Record<ReadingPointEntry['sourceType'], string> = {
  borrow: 'ยืมอ่านหนังสือ',
  book_review: 'บันทึกรักการอ่าน',
  activity: 'เข้าร่วมกิจกรรม',
  bonus: 'แต้มโบนัสพิเศษ',
  redeem: 'แลกของรางวัล',
};

const ACTIVITY_STATUS_LABELS: Record<LibraryActivityItem['status'], string> = {
  planned: 'วางแผน',
  open: 'เปิดรับสมัคร',
  completed: 'จัดกิจกรรมแล้ว',
  cancelled: 'ยกเลิก',
};

const CERT_THEMES: Record<
  CertificateThemeId,
  {
    label: string;
    outerBorder: string;
    innerBorder: string;
    accent: string;
    bg: string;
    ribbonBg: string;
  }
> = {
  royal_gold: {
    label: 'กรอบทองราชพิธี',
    outerBorder: '#b45309',
    innerBorder: '#eab308',
    accent: '#92400e',
    bg: '#fffdf7',
    ribbonBg: '#fef3c7',
  },
  modern_indigo: {
    label: 'น้ำเงินโมเดิร์น',
    outerBorder: '#1e3a8a',
    innerBorder: '#3b82f6',
    accent: '#1e40af',
    bg: '#ffffff',
    ribbonBg: '#eff6ff',
  },
  emerald_classic: {
    label: 'เขียวมรกตวิชาการ',
    outerBorder: '#065f46',
    innerBorder: '#10b981',
    accent: '#047857',
    bg: '#fafffd',
    ribbonBg: '#ecfdf5',
  },
};

export const ReadingPromotionModule: React.FC<ReadingPromotionModuleProps> = ({
  activeSubItemId,
  onSelectSubItemId,
  currentOperator,
  librarySettings,
  onNotify,
}) => {
  const [members, setMembers] = useState<SimpleMember[]>([]);
  const [activities, setActivities] = useState<LibraryActivityItem[]>([]);
  const [pointsStore, setPointsStore] = useState<ReadingPointsStore>(DEFAULT_READING_POINTS_STORE);
  const [certLogs, setCertLogs] = useState<CertificateBatchRecord[]>([]);

  // Shared prefill handoff to Certificate Studio
  const [certPrefillNames, setCertPrefillNames] = useState<string>('');
  const [certPrefillEvent, setCertPrefillEvent] = useState<string>('');

  const loadAll = useCallback(async () => {
    const token = getPortalAdminAuthToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;

    const [acts, pts, logs, mbrResp] = await Promise.all([
      loadLmData<LibraryActivityItem[]>(LM_CONFIG_KEYS.PROMO_ACTIVITIES, []),
      loadLmData<ReadingPointsStore>(LM_CONFIG_KEYS.PROMO_POINTS, DEFAULT_READING_POINTS_STORE),
      loadLmData<CertificateBatchRecord[]>(LM_CONFIG_KEYS.PROMO_CERTIFICATES, []),
      fetch('/api/members?limit=500', { headers, credentials: 'include' })
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);
    setActivities(Array.isArray(acts) ? acts : []);
    setPointsStore({
      entries: Array.isArray(pts?.entries) ? pts.entries : [],
      rewards: Array.isArray(pts?.rewards) && pts.rewards.length > 0 ? pts.rewards : DEFAULT_READING_POINTS_STORE.rewards,
    });
    setCertLogs(Array.isArray(logs) ? logs : []);
    const mbrRows: SimpleMember[] = Array.isArray(mbrResp)
      ? mbrResp
      : Array.isArray(mbrResp?.members)
        ? mbrResp.members
        : [];
    setMembers(mbrRows);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const persistActivities = async (next: LibraryActivityItem[], msg?: string) => {
    setActivities(next);
    const ok = await saveLmData(LM_CONFIG_KEYS.PROMO_ACTIVITIES, next);
    if (ok && msg) onNotify?.(msg, 'success');
  };

  const persistPointsStore = async (next: ReadingPointsStore, msg?: string) => {
    setPointsStore(next);
    const ok = await saveLmData(LM_CONFIG_KEYS.PROMO_POINTS, next);
    if (ok && msg) onNotify?.(msg, 'success');
  };

  const persistCertLogs = async (next: CertificateBatchRecord[]) => {
    setCertLogs(next);
    await saveLmData(LM_CONFIG_KEYS.PROMO_CERTIFICATES, next);
  };

  const handoffToCertificates = (namesText: string, eventTitle: string) => {
    setCertPrefillNames(namesText);
    setCertPrefillEvent(eventTitle);
    onSelectSubItemId?.('promo_certificates');
    onNotify?.('ส่งรายชื่อไปยังระบบออกเกียรติบัตรเรียบร้อยแล้ว', 'success');
  };

  if (activeSubItemId === 'promo_reading_points') {
    return (
      <ReadingPointsView
        members={members}
        store={pointsStore}
        currentOperator={currentOperator}
        onSaveStore={persistPointsStore}
        onNotify={onNotify}
      />
    );
  }

  if (activeSubItemId === 'promo_leaderboard') {
    return (
      <LeaderboardView
        entries={pointsStore.entries}
        librarySettings={librarySettings}
        onExportCertificates={handoffToCertificates}
      />
    );
  }

  if (activeSubItemId === 'promo_certificates') {
    return (
      <CertificatesStudioView
        activities={activities}
        entries={pointsStore.entries}
        certLogs={certLogs}
        currentOperator={currentOperator}
        librarySettings={librarySettings}
        prefillNames={certPrefillNames}
        prefillEvent={certPrefillEvent}
        onSaveLogs={persistCertLogs}
        onNotify={onNotify}
      />
    );
  }

  return (
    <ActivitiesCalendarView
      activities={activities}
      members={members}
      pointsStore={pointsStore}
      currentOperator={currentOperator}
      onSaveActivities={persistActivities}
      onSavePointsStore={persistPointsStore}
      onSendToCertificates={handoffToCertificates}
      onNotify={onNotify}
    />
  );
};

// ============================================================================
// 1. Activities Calendar & Participation
// ============================================================================
const ActivitiesCalendarView: React.FC<{
  activities: LibraryActivityItem[];
  members: SimpleMember[];
  pointsStore: ReadingPointsStore;
  currentOperator: string;
  onSaveActivities: (next: LibraryActivityItem[], msg?: string) => Promise<void>;
  onSavePointsStore: (next: ReadingPointsStore, msg?: string) => Promise<void>;
  onSendToCertificates: (namesText: string, eventTitle: string) => void;
  onNotify?: ReadingPromotionModuleProps['onNotify'];
}> = ({
  activities,
  members,
  pointsStore,
  currentOperator,
  onSaveActivities,
  onSavePointsStore,
  onSendToCertificates,
  onNotify,
}) => {
  const [showForm, setShowForm] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [memberSearch, setMemberSearch] = useState('');
  const [manualBarcode, setManualBarcode] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualDept, setManualDept] = useState('');

  const [form, setForm] = useState({
    title: '',
    category: 'ส่งเสริมการอ่าน',
    startDate: getTodayIso(),
    endDate: getTodayIso(),
    startTime: '09:00',
    endTime: '12:00',
    location: 'ห้องสมุดโรงเรียน',
    targetGroup: 'นักเรียนทุกระดับชั้น',
    maxParticipants: 60,
    rewardPoints: 15,
    status: 'open' as LibraryActivityItem['status'],
    description: '',
    summaryOutcome: '',
  });

  const selectedActivity = useMemo(
    () => activities.find(a => a.id === selectedId) || activities[0] || null,
    [activities, selectedId]
  );

  const handleCreateActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      onNotify?.('กรุณาระบุชื่อกิจกรรม', 'warning');
      return;
    }
    const item: LibraryActivityItem = {
      id: `act_${Date.now()}`,
      ...form,
      title: form.title.trim(),
      participants: [],
      createdBy: currentOperator,
      createdAt: new Date().toISOString(),
    };
    await onSaveActivities([item, ...activities], `สร้างกิจกรรม "${item.title}" เรียบร้อยแล้ว`);
    setSelectedId(item.id);
    setShowForm(false);
    setForm(f => ({ ...f, title: '', description: '', summaryOutcome: '' }));
  };

  const handleAddParticipant = async (member?: SimpleMember) => {
    if (!selectedActivity) return;
    const barcode = member ? String(member.barcode_nmbr || member.mbrid) : manualBarcode.trim() || `GUEST-${Date.now().toString().slice(-4)}`;
    const memberName = member ? getMemberFullName(member) : manualName.trim();
    const department = member ? member.department || member.grade || '-' : manualDept.trim() || '-';
    if (!memberName) {
      onNotify?.('กรุณาระบุชื่อผู้เข้าร่วมกิจกรรม', 'warning');
      return;
    }
    if (selectedActivity.participants.some(p => p.barcode === barcode && p.memberName === memberName)) {
      onNotify?.('มีรายชื่อผู้เข้าร่วมคนนี้อยู่ในกิจกรรมแล้ว', 'warning');
      return;
    }
    const nextPart: ActivityParticipant = {
      id: `pt_${Date.now()}`,
      mbrid: member?.mbrid,
      barcode,
      memberName,
      department,
      registeredAt: new Date().toISOString(),
      attended: true,
      pointsAwarded: selectedActivity.rewardPoints,
    };
    const nextActs = activities.map(a =>
      a.id === selectedActivity.id ? { ...a, participants: [nextPart, ...a.participants] } : a
    );
    await onSaveActivities(nextActs, `ลงทะเบียนผู้เข้าร่วม "${memberName}" แล้ว`);

    if (selectedActivity.rewardPoints > 0) {
      const pointEntry: ReadingPointEntry = {
        id: `rp_${Date.now()}`,
        mbrid: member?.mbrid,
        barcode,
        memberName,
        department,
        points: selectedActivity.rewardPoints,
        sourceType: 'activity',
        reason: `เข้าร่วมกิจกรรม: ${selectedActivity.title}`,
        termLabel: getDefaultTermLabel(),
        recordedAt: new Date().toISOString(),
        recordedBy: currentOperator,
      };
      await onSavePointsStore({ ...pointsStore, entries: [pointEntry, ...pointsStore.entries] });
    }
    setManualBarcode('');
    setManualName('');
    setManualDept('');
    setMemberSearch('');
  };

  const toggleAttendance = async (partId: string) => {
    if (!selectedActivity) return;
    const nextActs = activities.map(a => {
      if (a.id !== selectedActivity.id) return a;
      return {
        ...a,
        participants: a.participants.map(p => (p.id === partId ? { ...p, attended: !p.attended } : p)),
      };
    });
    await onSaveActivities(nextActs);
  };

  const removeParticipant = async (partId: string) => {
    if (!selectedActivity) return;
    const nextActs = activities.map(a =>
      a.id === selectedActivity.id
        ? { ...a, participants: a.participants.filter(p => p.id !== partId) }
        : a
    );
    await onSaveActivities(nextActs, 'ลบผู้เข้าร่วมออกจากกิจกรรมแล้ว');
  };

  const updateActivityField = async (patch: Partial<LibraryActivityItem>) => {
    if (!selectedActivity) return;
    const nextActs = activities.map(a => (a.id === selectedActivity.id ? { ...a, ...patch } : a));
    await onSaveActivities(nextActs, 'อัปเดตข้อมูลกิจกรรมแล้ว');
  };

  const deleteActivity = async (id: string) => {
    await onSaveActivities(activities.filter(a => a.id !== id), 'ลบกิจกรรมแล้ว');
  };

  const matchedMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return [];
    return members
      .filter(m => {
        const name = getMemberFullName(m).toLowerCase();
        return (
          name.includes(q) ||
          String(m.barcode_nmbr || '').toLowerCase().includes(q) ||
          String(m.department || m.grade || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 6);
  }, [members, memberSearch]);

  const stats = useMemo(() => {
    const total = activities.length;
    const open = activities.filter(a => a.status === 'open').length;
    const completed = activities.filter(a => a.status === 'completed').length;
    const totalParticipants = activities.reduce((sum, a) => sum + a.participants.length, 0);
    return { total, open, completed, totalParticipants };
  }, [activities]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div>
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
            <Calendar className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            ปฏิทินและจัดการกิจกรรมส่งเสริมการอ่าน
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            วางแผนตารางกิจกรรมห้องสมุด ลงทะเบียนผู้เข้าร่วม สะสมแต้มอัตโนมัติ สรุปผล และส่งชื่อไปออกเกียรติบัตรได้ทันที
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(v => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white"
        >
          <Plus className="w-4 h-4" />
          {showForm ? 'ปิดฟอร์มสร้างกิจกรรม' : 'สร้างกิจกรรมใหม่'}
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'กิจกรรมทั้งหมด', value: stats.total, sub: 'รายการในระบบ' },
          { label: 'กำลังเปิดรับสมัคร', value: stats.open, sub: 'กิจกรรม' },
          { label: 'ดำเนินการเสร็จสิ้น', value: stats.completed, sub: 'กิจกรรม' },
          { label: 'ผู้เข้าร่วมสะสม', value: stats.totalParticipants, sub: 'คน-ครั้ง' },
        ].map(k => (
          <div key={k.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">{k.label}</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">{k.value.toLocaleString('th-TH')}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">{k.sub}</div>
          </div>
        ))}
      </div>

      {/* Create Activity Form */}
      {showForm && (
        <form onSubmit={handleCreateActivity} className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">เพิ่มกิจกรรมส่งเสริมการอ่านใหม่</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ชื่อกิจกรรม *</label>
              <input
                type="text"
                required
                value={form.title}
                onChange={e => setForm({ ...form, title: e.target.value })}
                placeholder="เช่น สัปดาห์รักการอ่าน, ประกวดเล่านิทาน, ตอบปัญหาสารานุกรม"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ประเภทกิจกรรม</label>
              <select
                value={form.category}
                onChange={e => setForm({ ...form, category: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                <option value="ส่งเสริมการอ่าน">ส่งเสริมการอ่าน</option>
                <option value="ประกวด/แข่งขัน">ประกวด/แข่งขัน</option>
                <option value="นิทรรศการหนังสือ">นิทรรศการหนังสือ</option>
                <option value="อบรมสืบค้นสารสนเทศ">อบรมสืบค้นสารสนเทศ</option>
                <option value="อาสายุวบรรณารักษ์">อาสายุวบรรณารักษ์</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">วันที่เริ่ม</label>
              <input
                type="date"
                value={form.startDate}
                onChange={e => setForm({ ...form, startDate: e.target.value, endDate: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">วันที่สิ้นสุด</label>
              <input
                type="date"
                value={form.endDate}
                onChange={e => setForm({ ...form, endDate: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">เวลา</label>
              <div className="flex items-center gap-1">
                <input
                  type="time"
                  value={form.startTime}
                  onChange={e => setForm({ ...form, startTime: e.target.value })}
                  className="w-full px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
                <span className="text-xs text-slate-400">-</span>
                <input
                  type="time"
                  value={form.endTime}
                  onChange={e => setForm({ ...form, endTime: e.target.value })}
                  className="w-full px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">รับสูงสุด (คน)</label>
              <input
                type="number"
                min={1}
                value={form.maxParticipants}
                onChange={e => setForm({ ...form, maxParticipants: Number(e.target.value) || 50 })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">แต้มสะสมที่ได้รับ</label>
              <input
                type="number"
                min={0}
                value={form.rewardPoints}
                onChange={e => setForm({ ...form, rewardPoints: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">สถานที่จัดกิจกรรม</label>
              <input
                type="text"
                value={form.location}
                onChange={e => setForm({ ...form, location: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">กลุ่มเป้าหมาย</label>
              <input
                type="text"
                value={form.targetGroup}
                onChange={e => setForm({ ...form, targetGroup: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">รายละเอียดกิจกรรม</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={e => setForm({ ...form, description: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              บันทึกกิจกรรม
            </button>
          </div>
        </form>
      )}

      {/* Split Workspace: Activity List & Participant / Outcome Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white px-1">ตารางกิจกรรมทั้งหมด ({activities.length})</h3>
          {activities.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              ยังไม่มีกิจกรรมในระบบ กดปุ่ม &quot;สร้างกิจกรรมใหม่&quot; ด้านบนเพื่อเริ่มต้น
            </div>
          ) : (
            <div className="space-y-2 max-h-[600px] overflow-y-auto">
              {activities.map(act => {
                const isSelected = selectedActivity?.id === act.id;
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => setSelectedId(act.id)}
                    className={`w-full text-left p-3.5 rounded-lg border transition-all ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-bold text-slate-900 dark:text-white line-clamp-1">{act.title}</div>
                      <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 shrink-0">
                        {ACTIVITY_STATUS_LABELS[act.status]}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                      {act.startDate} ({act.startTime}-{act.endTime}) · {act.location}
                    </div>
                    <div className="flex items-center justify-between mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{act.category} · +{act.rewardPoints} แต้ม</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                        ผู้เข้าร่วม {act.participants.length}/{act.maxParticipants}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Activity Detail */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          {!selectedActivity ? (
            <div className="p-10 text-center text-xs text-slate-500">เลือกกิจกรรมจากรายการด้านซ้ายเพื่อจัดการผู้เข้าร่วมและสรุปผล</div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{selectedActivity.title}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {selectedActivity.startDate} · {selectedActivity.startTime}-{selectedActivity.endTime} · {selectedActivity.location} · แต้มกิจกรรม +{selectedActivity.rewardPoints}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={selectedActivity.status}
                    onChange={e => updateActivityField({ status: e.target.value as any })}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  >
                    <option value="planned">วางแผน</option>
                    <option value="open">เปิดรับสมัคร</option>
                    <option value="completed">จัดกิจกรรมแล้ว</option>
                    <option value="cancelled">ยกเลิก</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const attendedList = selectedActivity.participants
                        .filter(p => p.attended)
                        .map(p => `${p.memberName} | ${p.department}`)
                        .join('\n');
                      onSendToCertificates(
                        attendedList || selectedActivity.participants.map(p => `${p.memberName} | ${p.department}`).join('\n'),
                        selectedActivity.title
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-500 hover:bg-amber-600 text-white"
                  >
                    <Award className="w-3.5 h-3.5" />
                    ออกเกียรติบัตร
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteActivity(selectedActivity.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600"
                    title="ลบกิจกรรม"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Register Participant */}
              <div className="space-y-2.5">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5 text-indigo-600" />
                  ลงทะเบียนผู้เข้าร่วมกิจกรรม (ให้ +{selectedActivity.rewardPoints} แต้มอัตโนมัติ)
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={e => setMemberSearch(e.target.value)}
                    placeholder="ค้นหาสมาชิกจากฐานข้อมูลด้วยชื่อ หรือสแกนรหัสสมาชิก..."
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                  {matchedMembers.length > 0 && (
                    <div className="absolute z-20 mt-1 w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg divide-y divide-slate-100 dark:divide-slate-800">
                      {matchedMembers.map(m => (
                        <button
                          key={m.mbrid}
                          type="button"
                          onClick={() => handleAddParticipant(m)}
                          className="w-full px-3 py-2 text-left text-xs hover:bg-indigo-50 dark:hover:bg-indigo-950/40 flex items-center justify-between"
                        >
                          <span className="font-semibold text-slate-900 dark:text-white">{getMemberFullName(m)}</span>
                          <span className="text-slate-500 tabular-nums">{m.barcode_nmbr} · {m.department || m.grade || '-'}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Or manual quick add */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={manualBarcode}
                    onChange={e => setManualBarcode(e.target.value)}
                    placeholder="รหัสสมาชิก (ถ้ามี)"
                    className="sm:col-span-3 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={manualName}
                    onChange={e => setManualName(e.target.value)}
                    placeholder="หรือพิมพ์ชื่อ-สกุลผู้เข้าร่วม..."
                    className="sm:col-span-4 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={manualDept}
                    onChange={e => setManualDept(e.target.value)}
                    placeholder="ชั้น/ห้อง/แผนก"
                    className="sm:col-span-3 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddParticipant()}
                    className="sm:col-span-2 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90"
                  >
                    + เพิ่มชื่อ
                  </button>
                </div>
              </div>

              {/* Participant List */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                  <span>รายชื่อผู้เข้าร่วม ({selectedActivity.participants.length} คน)</span>
                  <span className="tabular-nums">
                    เช็กชื่อแล้ว {selectedActivity.participants.filter(p => p.attended).length} คน
                  </span>
                </div>
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {selectedActivity.participants.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">ยังไม่มีผู้ลงทะเบียนในกิจกรรมนี้</div>
                  ) : (
                    selectedActivity.participants.map((p, idx) => (
                      <div key={p.id} className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="text-slate-400 mr-2 tabular-nums">{idx + 1}.</span>
                          <span className="font-semibold text-slate-900 dark:text-white">{p.memberName}</span>
                          <span className="text-slate-500 ml-2">{p.department} · {p.barcode}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleAttendance(p.id)}
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              p.attended
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {p.attended ? 'เข้าร่วมแล้ว' : 'ยังไม่เช็กชื่อ'}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeParticipant(p.id)}
                            className="text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Post-Activity Summary Outcome */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  สรุปผลการดำเนินกิจกรรม / ข้อเสนอแนะ
                </label>
                <textarea
                  rows={3}
                  value={selectedActivity.summaryOutcome || ''}
                  onChange={e =>
                    onSaveActivities(
                      activities.map(a =>
                        a.id === selectedActivity.id ? { ...a, summaryOutcome: e.target.value } : a
                      )
                    )
                  }
                  placeholder="บันทึกผลการดำเนินกิจกรรม ความพึงพอใจ ข้อค้นพบ และสิ่งที่ควรปรับปรุง..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. Reading Points & Rewards Redemption
// ============================================================================
const ReadingPointsView: React.FC<{
  members: SimpleMember[];
  store: ReadingPointsStore;
  currentOperator: string;
  onSaveStore: (next: ReadingPointsStore, msg?: string) => Promise<void>;
  onNotify?: ReadingPromotionModuleProps['onNotify'];
}> = ({ members, store, currentOperator, onSaveStore, onNotify }) => {
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedMember, setSelectedMember] = useState<{
    mbrid?: number;
    barcode: string;
    name: string;
    department: string;
  }>({ barcode: '', name: '', department: '' });
  const [pointsVal, setPointsVal] = useState<number>(10);
  const [sourceType, setSourceType] = useState<ReadingPointEntry['sourceType']>('borrow');
  const [reason, setReason] = useState('');
  const [termLabel, setTermLabel] = useState(getDefaultTermLabel());

  // New reward form
  const [showRewardForm, setShowRewardForm] = useState(false);
  const [newReward, setNewReward] = useState({ name: '', pointsCost: 30, stock: 20, category: 'เครื่องเขียน', description: '' });

  const balanceByBarcode = useMemo(() => {
    const map = new Map<string, number>();
    store.entries.forEach(e => {
      const k = e.barcode || e.memberName;
      map.set(k, (map.get(k) || 0) + Number(e.points || 0));
    });
    return map;
  }, [store.entries]);

  const currentMemberBalance = useMemo(() => {
    const k = selectedMember.barcode || selectedMember.name;
    return k ? balanceByBarcode.get(k) || 0 : 0;
  }, [balanceByBarcode, selectedMember]);

  const matchedMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return [];
    return members
      .filter(m => {
        const name = getMemberFullName(m).toLowerCase();
        return name.includes(q) || String(m.barcode_nmbr || '').toLowerCase().includes(q);
      })
      .slice(0, 6);
  }, [members, memberSearch]);

  const handleEarnPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember.name.trim()) {
      onNotify?.('กรุณาเลือกหรือกรอกชื่อสมาชิกก่อนบันทึกแต้ม', 'warning');
      return;
    }
    if (pointsVal <= 0) {
      onNotify?.('กรุณาระบุจำนวนแต้มมากกว่า 0', 'warning');
      return;
    }
    const entry: ReadingPointEntry = {
      id: `rp_${Date.now()}`,
      mbrid: selectedMember.mbrid,
      barcode: selectedMember.barcode || selectedMember.name.trim(),
      memberName: selectedMember.name.trim(),
      department: selectedMember.department.trim() || '-',
      points: Math.abs(pointsVal),
      sourceType,
      reason: reason.trim() || SOURCE_LABELS[sourceType],
      termLabel: termLabel.trim() || getDefaultTermLabel(),
      recordedAt: new Date().toISOString(),
      recordedBy: currentOperator,
    };
    await onSaveStore(
      { ...store, entries: [entry, ...store.entries] },
      `เพิ่ม +${entry.points} แต้ม ให้ ${entry.memberName} เรียบร้อยแล้ว`
    );
    setReason('');
  };

  const handleRedeemReward = async (reward: ReadingRewardItem) => {
    if (!selectedMember.name.trim()) {
      onNotify?.('กรุณาเลือกสมาชิกด้านซ้ายก่อนกดแลกของรางวัล', 'warning');
      return;
    }
    if (reward.stock <= 0) {
      onNotify?.(`ของรางวัล "${reward.name}" หมดสต็อกแล้ว`, 'warning');
      return;
    }
    if (currentMemberBalance < reward.pointsCost) {
      onNotify?.(
        `แต้มคงเหลือของ ${selectedMember.name} (${currentMemberBalance} แต้ม) ไม่เพียงพอสำหรับแลก "${reward.name}" (${reward.pointsCost} แต้ม)`,
        'error'
      );
      return;
    }
    const entry: ReadingPointEntry = {
      id: `rp_${Date.now()}`,
      mbrid: selectedMember.mbrid,
      barcode: selectedMember.barcode || selectedMember.name.trim(),
      memberName: selectedMember.name.trim(),
      department: selectedMember.department.trim() || '-',
      points: -Math.abs(reward.pointsCost),
      sourceType: 'redeem',
      reason: `แลกของรางวัล: ${reward.name}`,
      termLabel: termLabel.trim() || getDefaultTermLabel(),
      recordedAt: new Date().toISOString(),
      recordedBy: currentOperator,
    };
    const nextRewards = store.rewards.map(r => (r.id === reward.id ? { ...r, stock: Math.max(0, r.stock - 1) } : r));
    await onSaveStore(
      { entries: [entry, ...store.entries], rewards: nextRewards },
      `แลก "${reward.name}" สำเร็จ หัก ${reward.pointsCost} แต้ม จาก ${selectedMember.name}`
    );
  };

  const handleAddReward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReward.name.trim()) return;
    const item: ReadingRewardItem = {
      id: `rwd_${Date.now()}`,
      name: newReward.name.trim(),
      pointsCost: Math.max(1, Number(newReward.pointsCost) || 10),
      stock: Math.max(0, Number(newReward.stock) || 0),
      category: newReward.category.trim() || 'ของรางวัล',
      description: newReward.description.trim(),
      isActive: true,
    };
    await onSaveStore({ ...store, rewards: [item, ...store.rewards] }, `เพิ่มของรางวัล "${item.name}" แล้ว`);
    setNewReward({ name: '', pointsCost: 30, stock: 20, category: 'เครื่องเขียน', description: '' });
    setShowRewardForm(false);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
            <Star className="w-5 h-5 text-amber-500" />
            บันทึกแต้มสะสมการอ่าน และแลกของรางวัล
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            สะสมคะแนนจากการยืมอ่านหนังสือ บันทึกรักการอ่าน หรือร่วมกิจกรรม พร้อมระบบแลกของรางวัลและหักแต้มอัตโนมัติ
          </p>
        </div>
        <div className="text-right">
          <div className="text-xs text-slate-500">รายการบันทึกทั้งหมด</div>
          <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">{store.entries.length} รายการ</div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Member Selection & Earn Points */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">1. เลือกสมาชิกและบันทึกแต้มสะสม</h3>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={memberSearch}
              onChange={e => setMemberSearch(e.target.value)}
              placeholder="ค้นหาชื่อสมาชิกหรือสแกนบาร์โค้ด..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
            {matchedMembers.length > 0 && (
              <div className="absolute z-20 mt-1 w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg divide-y divide-slate-100 dark:divide-slate-800">
                {matchedMembers.map(m => {
                  const bal = balanceByBarcode.get(String(m.barcode_nmbr || m.mbrid)) || 0;
                  return (
                    <button
                      key={m.mbrid}
                      type="button"
                      onClick={() => {
                        setSelectedMember({
                          mbrid: m.mbrid,
                          barcode: String(m.barcode_nmbr || m.mbrid),
                          name: getMemberFullName(m),
                          department: m.department || m.grade || '-',
                        });
                        setMemberSearch('');
                      }}
                      className="w-full px-3 py-2 text-left text-xs hover:bg-amber-50 dark:hover:bg-amber-950/30 flex items-center justify-between"
                    >
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{getMemberFullName(m)}</div>
                        <div className="text-[11px] text-slate-500">{m.barcode_nmbr} · {m.department || m.grade || '-'}</div>
                      </div>
                      <span className="font-bold text-amber-600 tabular-nums">{bal} แต้ม</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {selectedMember.name && (
            <div className="p-3.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/50 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">{selectedMember.name}</div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400">
                  รหัส {selectedMember.barcode || '-'} · {selectedMember.department || '-'}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-amber-700 dark:text-amber-400">แต้มคงเหลือ</div>
                <div className="text-xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">{currentMemberBalance}</div>
              </div>
            </div>
          )}

          <form onSubmit={handleEarnPoints} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">รหัสสมาชิก</label>
                <input
                  type="text"
                  value={selectedMember.barcode}
                  onChange={e => setSelectedMember(s => ({ ...s, barcode: e.target.value }))}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ชื่อ-สกุล *</label>
                <input
                  type="text"
                  required
                  value={selectedMember.name}
                  onChange={e => setSelectedMember(s => ({ ...s, name: e.target.value }))}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ประเภทการรับแต้ม</label>
                <select
                  value={sourceType}
                  onChange={e => setSourceType(e.target.value as any)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  <option value="borrow">ยืมอ่านหนังสือ</option>
                  <option value="book_review">ส่งบันทึกรักการอ่าน</option>
                  <option value="activity">เข้าร่วมกิจกรรมห้องสมุด</option>
                  <option value="bonus">แต้มโบนัสพิเศษ</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">จำนวนแต้ม (+)</label>
                <input
                  type="number"
                  min={1}
                  value={pointsVal}
                  onChange={e => setPointsVal(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ภาคเรียน / รอบ</label>
                <input
                  type="text"
                  value={termLabel}
                  onChange={e => setTermLabel(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ชั้น/แผนก</label>
                <input
                  type="text"
                  value={selectedMember.department}
                  onChange={e => setSelectedMember(s => ({ ...s, department: e.target.value }))}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">รายละเอียด / ชื่อหนังสือที่อ่าน</label>
              <input
                type="text"
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="เช่น ส่งสมุดบันทึกรักการอ่านครบ 5 เล่ม"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 text-xs font-semibold rounded-lg bg-amber-500 hover:bg-amber-600 text-white"
            >
              + บันทึกเพิ่มแต้มสะสม
            </button>
          </form>
        </div>

        {/* Right: Rewards Catalog & Redeem */}
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Gift className="w-4 h-4 text-rose-500" />
                2. รายการของรางวัลสำหรับแลกแต้ม
              </h3>
              <p className="text-xs text-slate-500">เลือกสมาชิกด้านซ้าย แล้วกดปุ่ม &quot;แลกของรางวัล&quot; เพื่อหักแต้มและตัดสต็อกทันที</p>
            </div>
            <button
              type="button"
              onClick={() => setShowRewardForm(v => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Plus className="w-3.5 h-3.5" /> เพิ่มของรางวัล
            </button>
          </div>

          {showRewardForm && (
            <form onSubmit={handleAddReward} className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">ชื่อของรางวัล</label>
                <input
                  type="text"
                  required
                  value={newReward.name}
                  onChange={e => setNewReward({ ...newReward, name: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">ใช้แต้ม</label>
                <input
                  type="number"
                  min={1}
                  value={newReward.pointsCost}
                  onChange={e => setNewReward({ ...newReward, pointsCost: Number(e.target.value) || 10 })}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">สต็อก</label>
                <input
                  type="number"
                  min={0}
                  value={newReward.stock}
                  onChange={e => setNewReward({ ...newReward, stock: Number(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
                />
              </div>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  className="w-full py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
                >
                  บันทึกของรางวัล
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {store.rewards.map(r => {
              const canRedeem = Boolean(selectedMember.name) && currentMemberBalance >= r.pointsCost && r.stock > 0;
              return (
                <div key={r.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-2.5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-bold text-slate-900 dark:text-white">{r.name}</div>
                      <span className="text-xs font-extrabold text-amber-600 dark:text-amber-400 tabular-nums shrink-0">
                        {r.pointsCost} แต้ม
                      </span>
                    </div>
                    {r.description && <p className="text-xs text-slate-500 mt-0.5">{r.description}</p>}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-[11px] text-slate-500 tabular-nums">คงเหลือ {r.stock} ชิ้น</span>
                    <button
                      type="button"
                      disabled={!canRedeem}
                      onClick={() => handleRedeemReward(r)}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      แลกของรางวัล
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Recent Ledger Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">ประวัติการรับ-แลกแต้มล่าสุด</h3>
          <span className="text-xs text-slate-500 tabular-nums">แสดง {Math.min(50, store.entries.length)} จาก {store.entries.length} รายการ</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5 font-semibold">วันเวลา</th>
                <th className="px-4 py-2.5 font-semibold">สมาชิก</th>
                <th className="px-4 py-2.5 font-semibold">ชั้น/แผนก</th>
                <th className="px-4 py-2.5 font-semibold">ประเภท</th>
                <th className="px-4 py-2.5 font-semibold">รายละเอียด</th>
                <th className="px-4 py-2.5 font-semibold text-right">แต้ม</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {store.entries.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    ยังไม่มีรายการบันทึกแต้มสะสมการอ่าน
                  </td>
                </tr>
              ) : (
                store.entries.slice(0, 50).map(e => (
                  <tr key={e.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 text-slate-500 tabular-nums whitespace-nowrap">
                      {new Date(e.recordedAt).toLocaleDateString('th-TH')}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                      {e.memberName} <span className="text-slate-400 font-normal">({e.barcode})</span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{e.department}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{SOURCE_LABELS[e.sourceType]}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{e.reason}</td>
                    <td className={`px-4 py-2.5 text-right font-bold tabular-nums ${e.points >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {e.points >= 0 ? `+${e.points}` : e.points}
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
// 3. Leaderboard (Top Readers Ranking)
// ============================================================================
const LeaderboardView: React.FC<{
  entries: ReadingPointEntry[];
  librarySettings?: ReadingPromotionModuleProps['librarySettings'];
  onExportCertificates: (namesText: string, eventTitle: string) => void;
}> = ({ entries, librarySettings, onExportCertificates }) => {
  const [termFilter, setTermFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');

  const terms = useMemo(() => {
    const set = new Set<string>();
    entries.forEach(e => {
      if (e.termLabel) set.add(e.termLabel);
    });
    return Array.from(set);
  }, [entries]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    entries.forEach(e => {
      if (e.department && e.department !== '-') set.add(e.department);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [entries]);

  const rankings = useMemo(() => {
    const map = new Map<
      string,
      {
        barcode: string;
        memberName: string;
        department: string;
        totalEarned: number;
        totalRedeemed: number;
        netBalance: number;
        txCount: number;
      }
    >();

    entries.forEach(e => {
      if (termFilter !== 'ALL' && e.termLabel !== termFilter) return;
      if (deptFilter !== 'ALL' && e.department !== deptFilter) return;
      const key = e.barcode || e.memberName;
      const cur = map.get(key) || {
        barcode: e.barcode,
        memberName: e.memberName,
        department: e.department || '-',
        totalEarned: 0,
        totalRedeemed: 0,
        netBalance: 0,
        txCount: 0,
      };
      if (e.points >= 0) {
        cur.totalEarned += e.points;
        cur.txCount += 1;
      } else {
        cur.totalRedeemed += Math.abs(e.points);
      }
      cur.netBalance += e.points;
      map.set(key, cur);
    });

    return Array.from(map.values()).sort((a, b) => b.totalEarned - a.totalEarned || b.txCount - a.txCount);
  }, [entries, termFilter, deptFilter]);

  const handlePrintHonorRoll = () => {
    const libName = librarySettings?.libraryNameTh || 'ห้องสมุดโรงเรียน';
    const rowsHtml = rankings
      .slice(0, 30)
      .map(
        (r, i) => `<tr>
          <td style="text-align:center;font-weight:700;">${i + 1}</td>
          <td>${escapeHtml(r.memberName)}</td>
          <td>${escapeHtml(r.barcode)}</td>
          <td>${escapeHtml(r.department)}</td>
          <td style="text-align:right;font-weight:700;color:#b45309;">${r.totalEarned}</td>
          <td style="text-align:right;">${r.netBalance}</td>
        </tr>`
      )
      .join('');
    printHtmlViaIframe(`<!doctype html><html lang="th"><head><meta charset="utf-8"/><title>ทำเนียบยอดนักอ่าน</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
<style>body{font-family:'Sarabun',sans-serif;padding:16mm;color:#0f172a;} h1{text-align:center;margin:0 0 4px;} p{text-align:center;margin:0 0 16px;color:#475569;font-size:13px;} table{width:100%;border-collapse:collapse;font-size:13px;} th,td{border:1px solid #cbd5e1;padding:7px 10px;} th{background:#f1f5f9;}</style>
</head><body>
<h1>ทำเนียบยอดนักอ่านประจำ${termFilter === 'ALL' ? 'ปีการศึกษา' : escapeHtml(termFilter)}</h1>
<p>${escapeHtml(libName)} ${deptFilter !== 'ALL' ? `· ${escapeHtml(deptFilter)}` : ''}</p>
<table><thead><tr><th>อันดับ</th><th>ชื่อ-นามสกุล</th><th>รหัสสมาชิก</th><th>ชั้น/แผนก</th><th style="text-align:right;">แต้มสะสมรวม</th><th style="text-align:right;">แต้มคงเหลือ</th></tr></thead><tbody>${rowsHtml}</tbody></table>
</body></html>`);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
            <Trophy className="w-5 h-5 text-amber-500" />
            จัดอันดับสะสมแต้มยอดนักอ่าน (Leaderboard)
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            สรุปผลคะแนนสะสมการอ่านรายภาคเรียนและแยกตามระดับชั้น พร้อมส่งรายชื่อ Top 10 ออกเกียรติบัตรได้ทันที
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={rankings.length === 0}
            onClick={handlePrintHonorRoll}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <Printer className="w-3.5 h-3.5" /> พิมพ์ทำเนียบยอดนักอ่าน
          </button>
          <button
            type="button"
            disabled={rankings.length === 0}
            onClick={() => {
              const topText = rankings
                .slice(0, 10)
                .map((r, i) => `${r.memberName} | ${r.department} (อันดับ ${i + 1})`)
                .join('\n');
              onExportCertificates(
                topText,
                `รางวัลยอดนักอ่านดีเด่น ประจำ${termFilter === 'ALL' ? getDefaultTermLabel() : termFilter}`
              );
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-500 hover:bg-amber-600 text-white disabled:opacity-40"
          >
            <Award className="w-4 h-4" /> ออกเกียรติบัตรให้ Top 10
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <select
          value={termFilter}
          onChange={e => setTermFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
        >
          <option value="ALL">ทุกภาคเรียน / ตลอดปี</option>
          {terms.map(t => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <select
          value={deptFilter}
          onChange={e => setDeptFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
        >
          <option value="ALL">ทุกชั้นเรียน / แผนก</option>
          {departments.map(d => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      </div>

      {/* Top 3 Podium */}
      {rankings.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {rankings.slice(0, 3).map((r, idx) => {
            const icons = [Crown, Medal, Award];
            const Icon = icons[idx];
            const accentColors = [
              'text-amber-600 dark:text-amber-400 border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/20',
              'text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900',
              'text-orange-700 dark:text-orange-400 border-orange-200 dark:border-orange-800 bg-orange-50/40 dark:bg-orange-950/20',
            ];
            return (
              <div key={r.barcode} className={`rounded-xl border p-5 flex items-center gap-4 ${accentColors[idx]}`}>
                <div className="w-12 h-12 rounded-xl bg-white dark:bg-slate-900 border border-current/20 flex flex-col items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" />
                  <span className="text-[11px] font-extrabold tabular-nums">#{idx + 1}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{r.memberName}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{r.department} · {r.barcode}</div>
                  <div className="text-lg font-extrabold mt-1 tabular-nums">{r.totalEarned.toLocaleString('th-TH')} แต้ม</div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold w-16 text-center">อันดับ</th>
                <th className="px-4 py-3 font-semibold">ชื่อ-สกุล</th>
                <th className="px-4 py-3 font-semibold">รหัสสมาชิก</th>
                <th className="px-4 py-3 font-semibold">ชั้น/แผนก</th>
                <th className="px-4 py-3 font-semibold text-right">จำนวนครั้ง</th>
                <th className="px-4 py-3 font-semibold text-right">แต้มสะสมรวม</th>
                <th className="px-4 py-3 font-semibold text-right">คงเหลือใช้แลก</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rankings.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    ยังไม่มีข้อมูลแต้มสะสมการอ่าน กรุณาบันทึกแต้มในเมนู &quot;บันทึกแต้มสะสมการอ่าน&quot; หรือลงทะเบียนกิจกรรม
                  </td>
                </tr>
              ) : (
                rankings.map((r, idx) => (
                  <tr key={r.barcode} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-3 text-center font-bold tabular-nums text-slate-700 dark:text-slate-300">
                      {idx + 1}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{r.memberName}</td>
                    <td className="px-4 py-3 text-slate-500 tabular-nums">{r.barcode}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{r.department}</td>
                    <td className="px-4 py-3 text-right text-slate-600 dark:text-slate-300 tabular-nums">{r.txCount}</td>
                    <td className="px-4 py-3 text-right font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                      {r.totalEarned.toLocaleString('th-TH')}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300 tabular-nums">
                      {r.netBalance.toLocaleString('th-TH')}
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
// 4. Batch A4 Landscape Certificate Generator
// ============================================================================
const CertificatesStudioView: React.FC<{
  activities: LibraryActivityItem[];
  entries: ReadingPointEntry[];
  certLogs: CertificateBatchRecord[];
  currentOperator: string;
  librarySettings?: ReadingPromotionModuleProps['librarySettings'];
  prefillNames?: string;
  prefillEvent?: string;
  onSaveLogs: (next: CertificateBatchRecord[]) => Promise<void>;
  onNotify?: ReadingPromotionModuleProps['onNotify'];
}> = ({
  activities,
  entries,
  certLogs,
  currentOperator,
  librarySettings,
  prefillNames,
  prefillEvent,
  onSaveLogs,
  onNotify,
}) => {
  const [themeId, setThemeId] = useState<CertificateThemeId>('royal_gold');
  const [orgTitle, setOrgTitle] = useState(
    librarySettings?.institutionName || librarySettings?.libraryNameTh || 'ห้องสมุดโรงเรียน (IAB IQRA LIBRARY)'
  );
  const [certHeading, setCertHeading] = useState('เกียรติบัตร');
  const [certSubHeading, setCertSubHeading] = useState('ขอมอบเกียรติบัตรฉบับนี้เพื่อแสดงว่า');
  const [eventBody, setEventBody] = useState(
    prefillEvent || 'เป็นผู้ได้รับรางวัลยอดนักอ่านดีเด่น ประจำภาคเรียนที่ 2 ปีการศึกษา 2569'
  );
  const [wishText, setWishText] = useState('ขออำนวยพรให้มีความเจริญก้าวหน้าด้านการศึกษาและรักการอ่านตลอดไป');
  const [issuedDate, setIssuedDate] = useState(getTodayIso());
  const [signerName, setSignerName] = useState('ผู้อำนวยการสถานศึกษา');
  const [signerPosition, setSignerPosition] = useState('ผู้อำนวยการโรงเรียน');
  const [serialPrefix, setSerialPrefix] = useState(`LIB-${new Date().getFullYear() + 543}-`);
  const [serialStart, setSerialStart] = useState(1);
  const [recipientsText, setRecipientsText] = useState(
    prefillNames || 'เด็กหญิงอารีนา แยนา | ชั้นมัธยมศึกษาปีที่ 3/1\nเด็กชายสุลัยมาน เจะโซะ | ชั้นประถมศึกษาปีที่ 5/1'
  );

  useEffect(() => {
    if (prefillNames) setRecipientsText(prefillNames);
    if (prefillEvent) setEventBody(prefillEvent);
  }, [prefillNames, prefillEvent]);

  const parsedRecipients = useMemo(() => {
    return recipientsText
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean)
      .map(line => {
        const [name, subtitle] = line.split('|').map(s => s.trim());
        return { name, subtitle: subtitle || '' };
      });
  }, [recipientsText]);

  const loadFromActivity = (actId: string) => {
    const act = activities.find(a => a.id === actId);
    if (!act) return;
    const text = act.participants.map(p => `${p.memberName} | ${p.department}`).join('\n');
    if (text) setRecipientsText(text);
    setEventBody(`ได้เข้าร่วมกิจกรรม "${act.title}" ณ ${act.location}`);
    onNotify?.(`ดึงรายชื่อจากกิจกรรม "${act.title}" (${act.participants.length} คน) แล้ว`, 'success');
  };

  const loadTop10FromPoints = () => {
    const map = new Map<string, { name: string; dept: string; pts: number }>();
    entries.forEach(e => {
      if (e.points <= 0) return;
      const k = e.barcode || e.memberName;
      const cur = map.get(k) || { name: e.memberName, dept: e.department, pts: 0 };
      cur.pts += e.points;
      map.set(k, cur);
    });
    const top = Array.from(map.values())
      .sort((a, b) => b.pts - a.pts)
      .slice(0, 10);
    if (top.length === 0) {
      onNotify?.('ยังไม่มีข้อมูลแต้มสะสมการอ่านในระบบ', 'warning');
      return;
    }
    setRecipientsText(top.map((r, i) => `${r.name} | ${r.dept} (อันดับ ${i + 1})`).join('\n'));
    setEventBody(`ได้รับรางวัลยอดนักอ่านดีเด่น ประจำ${getDefaultTermLabel()}`);
    onNotify?.(`ดึงรายชื่อ Top ${top.length} จากตารางจัดอันดับแล้ว`, 'success');
  };

  const theme = CERT_THEMES[themeId];
  const sampleRecipient = parsedRecipients[0] || { name: 'ชื่อ-นามสกุลผู้รับเกียรติบัตร', subtitle: 'ระดับชั้น / แผนก' };

  const handleBatchPrint = async () => {
    if (parsedRecipients.length === 0) {
      onNotify?.('กรุณากรอกรายชื่อผู้รับเกียรติบัตรอย่างน้อย 1 รายชื่อ', 'warning');
      return;
    }

    const pagesHtml = parsedRecipients
      .map((r, idx) => {
        const serialNo = `${serialPrefix}${String(serialStart + idx).padStart(3, '0')}`;
        return `<div class="cert-page" style="background:${theme.bg};">
          <div class="outer-frame" style="border-color:${theme.outerBorder};">
            <div class="inner-frame" style="border-color:${theme.innerBorder};">
              <div class="serial-no">เลขที่ ${escapeHtml(serialNo)}</div>
              <div class="org-name" style="color:${theme.accent};">${escapeHtml(orgTitle)}</div>
              <div class="heading" style="color:${theme.outerBorder};">${escapeHtml(certHeading)}</div>
              <div class="sub-heading">${escapeHtml(certSubHeading)}</div>
              <div class="recipient-name" style="color:#0f172a;">${escapeHtml(r.name)}</div>
              ${r.subtitle ? `<div class="recipient-sub" style="background:${theme.ribbonBg};color:${theme.accent};">${escapeHtml(r.subtitle)}</div>` : ''}
              <div class="event-body">${escapeHtml(eventBody)}</div>
              <div class="wish-text">${escapeHtml(wishText)}</div>
              <div class="issue-date">ให้ไว้ ณ ${escapeHtml(formatThaiDateLong(issuedDate))}</div>
              <div class="signature-block">
                <div class="sig-line"></div>
                <div class="sig-name">(${escapeHtml(signerName)})</div>
                <div class="sig-pos">${escapeHtml(signerPosition)}</div>
              </div>
            </div>
          </div>
        </div>`;
      })
      .join('');

    printHtmlViaIframe(`<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8"/>
<title>เกียรติบัตร (${parsedRecipients.length} ฉบับ)</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
  @page { size: A4 landscape; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body { margin: 0; font-family: 'Sarabun', sans-serif; color: #0f172a; }
  .cert-page { width: 297mm; height: 210mm; padding: 12mm; page-break-after: always; break-after: page; display: flex; }
  .cert-page:last-child { page-break-after: auto; break-after: auto; }
  .outer-frame { flex: 1; border: 3mm double #b45309; padding: 4mm; display: flex; }
  .inner-frame { flex: 1; border: 0.8mm solid #eab308; padding: 12mm 18mm; display: flex; flex-direction: column; align-items: center; justify-content: space-between; text-align: center; position: relative; }
  .serial-no { position: absolute; top: 6mm; right: 10mm; font-size: 11pt; color: #64748b; font-weight: 600; }
  .org-name { font-size: 18pt; font-weight: 700; margin-top: 2mm; }
  .heading { font-size: 40pt; font-weight: 800; letter-spacing: 0.04em; line-height: 1.05; }
  .sub-heading { font-size: 15pt; color: #475569; }
  .recipient-name { font-size: 32pt; font-weight: 800; line-height: 1.2; padding: 2mm 0; }
  .recipient-sub { font-size: 14pt; font-weight: 700; padding: 1.5mm 8mm; border-radius: 999px; }
  .event-body { font-size: 18pt; font-weight: 700; color: #1e293b; max-width: 220mm; line-height: 1.4; }
  .wish-text { font-size: 13pt; color: #475569; }
  .issue-date { font-size: 13pt; font-weight: 600; color: #334155; }
  .signature-block { margin-top: 4mm; display: flex; flex-direction: column; align-items: center; }
  .sig-line { width: 65mm; border-bottom: 0.4mm dotted #475569; margin-bottom: 2mm; height: 10mm; }
  .sig-name { font-size: 14pt; font-weight: 700; }
  .sig-pos { font-size: 12pt; color: #475569; }
</style>
</head>
<body>${pagesHtml}</body>
</html>`);

    const logItem: CertificateBatchRecord = {
      id: `cert_${Date.now()}`,
      batchTitle: `${certHeading} (${parsedRecipients.length} ฉบับ)`,
      eventTitle: eventBody,
      recipientCount: parsedRecipients.length,
      issuedDate,
      createdBy: currentOperator,
    };
    await onSaveLogs([logItem, ...certLogs].slice(0, 50));
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
            <Award className="w-5 h-5 text-amber-500" />
            ระบบออกแบบและออกเกียรติบัตร (Batch A4 แนวนอน)
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            สร้างและพิมพ์เกียรติบัตรทีละหลายฉบับพร้อมรันเลขที่อัตโนมัติ ดึงรายชื่อได้ทันทีจากกิจกรรมหรือตารางยอดนักอ่าน
          </p>
        </div>
        <button
          type="button"
          onClick={handleBatchPrint}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-500 hover:bg-amber-600 text-white"
        >
          <Printer className="w-4 h-4" />
          สั่งพิมพ์เกียรติบัตร ({parsedRecipients.length} ฉบับ)
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Live Certificate Preview + Text Controls */}
        <div className="xl:col-span-7 space-y-4">
          {/* WYSIWYG Preview */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs font-semibold text-slate-500 mb-3 flex items-center justify-between">
              <span>ตัวอย่างเกียรติบัตรฉบับที่ 1 (ขนาด A4 แนวนอน)</span>
              <span className="tabular-nums">เลขที่ {serialPrefix}{String(serialStart).padStart(3, '0')}</span>
            </div>
            <div
              className="w-full aspect-[297/210] rounded-lg p-3 shadow-inner flex text-slate-900"
              style={{ background: theme.bg }}
            >
              <div className="flex-1 border-4 border-double p-2 flex" style={{ borderColor: theme.outerBorder }}>
                <div
                  className="flex-1 border p-4 sm:p-6 flex flex-col items-center justify-between text-center relative"
                  style={{ borderColor: theme.innerBorder }}
                >
                  <div className="text-[10px] text-slate-400 absolute top-2 right-3 tabular-nums">
                    เลขที่ {serialPrefix}{String(serialStart).padStart(3, '0')}
                  </div>
                  <div className="text-xs sm:text-sm font-bold" style={{ color: theme.accent }}>{orgTitle}</div>
                  <div className="text-2xl sm:text-3xl font-extrabold tracking-wide" style={{ color: theme.outerBorder }}>
                    {certHeading}
                  </div>
                  <div className="text-[11px] sm:text-xs text-slate-600">{certSubHeading}</div>
                  <div className="text-lg sm:text-2xl font-extrabold text-slate-900">{sampleRecipient.name}</div>
                  {sampleRecipient.subtitle && (
                    <div
                      className="text-[11px] font-semibold px-3 py-0.5 rounded-full"
                      style={{ background: theme.ribbonBg, color: theme.accent }}
                    >
                      {sampleRecipient.subtitle}
                    </div>
                  )}
                  <div className="text-xs sm:text-sm font-semibold text-slate-800 max-w-md">{eventBody}</div>
                  <div className="text-[10px] sm:text-xs text-slate-500">{wishText}</div>
                  <div className="text-[11px] font-medium text-slate-600">ให้ไว้ ณ {formatThaiDateLong(issuedDate)}</div>
                  <div className="pt-2">
                    <div className="w-32 border-b border-dotted border-slate-400 mx-auto mb-1" />
                    <div className="text-xs font-bold">({signerName})</div>
                    <div className="text-[10px] text-slate-500">{signerPosition}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Fields */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(CERT_THEMES) as CertificateThemeId[]).map(tid => (
                <button
                  key={tid}
                  type="button"
                  onClick={() => setThemeId(tid)}
                  className={`p-2.5 rounded-lg border text-xs font-semibold text-center ${
                    themeId === tid
                      ? 'border-amber-500 bg-amber-50/50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {CERT_THEMES[tid].label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ชื่อหน่วยงาน / โรงเรียน</label>
                <input
                  type="text"
                  value={orgTitle}
                  onChange={e => setOrgTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">หัวข้อเกียรติบัตร</label>
                <input
                  type="text"
                  value={certHeading}
                  onChange={e => setCertHeading(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ข้อความแสดงผลงาน / ชื่อกิจกรรม</label>
              <input
                type="text"
                value={eventBody}
                onChange={e => setEventBody(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ผู้ลงนาม</label>
                <input
                  type="text"
                  value={signerName}
                  onChange={e => setSignerName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ตำแหน่งผู้ลงนาม</label>
                <input
                  type="text"
                  value={signerPosition}
                  onChange={e => setSignerPosition(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">วันที่ออกเกียรติบัตร</label>
                <input
                  type="date"
                  value={issuedDate}
                  onChange={e => setIssuedDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">คำนำหน้าเลขที่เกียรติบัตร</label>
                <input
                  type="text"
                  value={serialPrefix}
                  onChange={e => setSerialPrefix(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">เลขเริ่มต้น</label>
                <input
                  type="number"
                  min={1}
                  value={serialStart}
                  onChange={e => setSerialStart(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right: Recipients & Quick Import */}
        <div className="xl:col-span-5 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">รายชื่อผู้รับเกียรติบัตร ({parsedRecipients.length} คน)</h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={loadTop10FromPoints}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30"
              >
                <Trophy className="w-3.5 h-3.5" /> ดึง Top 10 ยอดนักอ่าน
              </button>
              {activities.length > 0 && (
                <select
                  defaultValue=""
                  onChange={e => {
                    if (e.target.value) loadFromActivity(e.target.value);
                  }}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white max-w-[200px]"
                >
                  <option value="">ดึงจากกิจกรรม...</option>
                  {activities.map(a => (
                    <option key={a.id} value={a.id}>
                      {a.title} ({a.participants.length})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              กรอก 1 รายชื่อต่อ 1 บรรทัด (ใช้เครื่องหมาย | คั่นระหว่างชื่อกับชั้นเรียน/รางวัล เช่น &quot;ด.ญ.อารีนา | ชั้น ม.3/1&quot;)
            </p>
            <textarea
              rows={11}
              value={recipientsText}
              onChange={e => setRecipientsText(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono leading-relaxed"
            />
          </div>

          {/* Print History */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
            <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300">ประวัติการออกเกียรติบัตรล่าสุด</h4>
            {certLogs.length === 0 ? (
              <div className="text-xs text-slate-400 py-3 text-center">ยังไม่มีประวัติการพิมพ์เกียรติบัตร</div>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {certLogs.slice(0, 10).map(log => (
                  <div key={log.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 text-xs flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white truncate">{log.eventTitle}</div>
                      <div className="text-[11px] text-slate-500">{log.issuedDate} · โดย {log.createdBy}</div>
                    </div>
                    <span className="font-bold text-amber-600 tabular-nums shrink-0">{log.recipientCount} ฉบับ</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

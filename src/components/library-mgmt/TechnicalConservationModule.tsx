import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  Palette,
  Plus,
  ScanLine,
  Search,
  Trash2,
  Upload,
  Wrench,
  X
} from 'lucide-react';
import {
  BookRepairRecord,
  CoverDesignProject,
  CoverPresetSize,
  LM_CONFIG_KEYS,
  RepairStatus,
  StocktakingSession,
  loadLmData,
  saveLmData
} from '../../types/libraryManagement';
import { getPortalAdminAuthToken } from '../../types/systemAdminPortal';

interface TechnicalConservationModuleProps {
  mode: 'tech_repair_weeding' | 'tech_cover_design' | 'tech_stocktaking';
  books: any[];
  storageLocations?: any[];
  currentOperator: string;
  onNotify: (msg: string, variant?: 'success' | 'warning' | 'error') => void;
}

const REPAIR_STATUS_MAP: Record<RepairStatus, { label: string; bookStatusValue: string; color: string }> = {
  damaged: { label: 'ชำรุด', bookStatusValue: 'ชำรุด', color: 'text-rose-600 dark:text-rose-400' },
  waiting_repair: { label: 'รอซ่อมบำรุง', bookStatusValue: 'ซ่อมแซม', color: 'text-amber-600 dark:text-amber-400' },
  in_repair: { label: 'กำลังดำเนินการซ่อม', bookStatusValue: 'ซ่อมแซม', color: 'text-sky-600 dark:text-sky-400' },
  repaired: { label: 'ซ่อมเสร็จ / พร้อมบริการ', bookStatusValue: 'พร้อมให้บริการ', color: 'text-emerald-600 dark:text-emerald-400' },
  weeded: { label: 'จำหน่ายออก (Weeding)', bookStatusValue: 'จำหน่ายออก', color: 'text-slate-600 dark:text-slate-400' },
};

const COVER_PRESETS: Record<
  CoverPresetSize,
  { label: string; widthMm: number; heightMm: number; canvaUrl: string; desc: string }
> = {
  a4: {
    label: 'ขนาด A4 (210 × 297 มม.)',
    widthMm: 210,
    heightMm: 297,
    canvaUrl: 'https://www.canva.com/create/book-covers/',
    desc: 'เหมาะสำหรับหนังสือเรียน รายงาน เอกสารวิชาการ และหนังสือภาพขนาดใหญ่',
  },
  a5: {
    label: 'ขนาด A5 (148 × 210 มม.)',
    widthMm: 148,
    heightMm: 210,
    canvaUrl: 'https://www.canva.com/create/book-covers/',
    desc: 'ขนาดมาตรฐานหนังสือห้องสมุดทั่วไปและวรรณกรรมเยาวชน',
  },
  pocket: {
    label: 'พ็อกเก็ตบุ๊ก (145 × 210 มม.)',
    widthMm: 145,
    heightMm: 210,
    canvaUrl: 'https://www.canva.com/templates/?query=book+cover',
    desc: 'ขนาดพ็อกเก็ตบุ๊กมาตรฐาน 8 หน้ายกพิเศษ สำหรับนิยายและหนังสืออ่านนอกเวลา',
  },
  square: {
    label: 'นิทานสี่เหลี่ยมจัตุรัส (200 × 200 มม.)',
    widthMm: 200,
    heightMm: 200,
    canvaUrl: 'https://www.canva.com/templates/?query=children+book+cover',
    desc: 'เหมาะสำหรับหนังสือนิทานภาพสำหรับเด็กปฐมวัย',
  },
  spine: {
    label: 'ซ่อมสันปก (30 × 210 มม.)',
    widthMm: 30,
    heightMm: 210,
    canvaUrl: 'https://www.canva.com/create/book-covers/',
    desc: 'แถบสันปกสำหรับพิมพ์ปะซ่อมแซมสันหนังสือที่ฉีกขาด',
  },
};

export const TechnicalConservationModule: React.FC<TechnicalConservationModuleProps> = ({
  mode,
  books,
  storageLocations = [],
  currentOperator,
  onNotify,
}) => {
  // ---- Repair & Weeding State ----
  const [repairs, setRepairs] = useState<BookRepairRecord[]>([]);
  const [repairSearch, setRepairSearch] = useState('');
  const [repairFilter, setRepairFilter] = useState<string>('all');
  const [bookLookup, setBookLookup] = useState('');
  const [selectedBook, setSelectedBook] = useState<any | null>(null);
  const [repairForm, setRepairForm] = useState({
    damageType: 'สันปกฉีกขาด / หน้าหลุด',
    status: 'waiting_repair' as RepairStatus,
    repairMethod: 'อัดกาวสันปกและเสริมเทปผ้า',
    repairCost: '0',
    notes: '',
  });
  const [isUpdatingBookStatus, setIsUpdatingBookStatus] = useState(false);

  // ---- Cover Design (Canva) State ----
  const [covers, setCovers] = useState<CoverDesignProject[]>([]);
  const [coverForm, setCoverForm] = useState({
    title: '',
    barcode: '',
    bookId: '',
    presetSize: 'a5' as CoverPresetSize,
    canvaDesignUrl: '',
    previewImageUrl: '',
    notes: '',
  });

  // ---- Stocktaking State ----
  const [sessions, setSessions] = useState<StocktakingSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [scanInput, setScanInput] = useState('');
  const [stockTab, setStockTab] = useState<'missing' | 'found' | 'out_of_scope'>('missing');
  const [showNewSession, setShowNewSession] = useState(false);
  const [newSessionName, setNewSessionName] = useState(`สำรวจสต็อกประจำปี ${new Date().getFullYear() + 543}`);
  const [newSessionScope, setNewSessionScope] = useState('ALL');
  const scanRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    if (mode === 'tech_repair_weeding') {
      loadLmData<BookRepairRecord[]>(LM_CONFIG_KEYS.TECH_REPAIR, []).then((d) => {
        if (active && Array.isArray(d)) setRepairs(d);
      });
    } else if (mode === 'tech_cover_design') {
      loadLmData<CoverDesignProject[]>(LM_CONFIG_KEYS.TECH_COVERS, []).then((d) => {
        if (active && Array.isArray(d)) setCovers(d);
      });
    } else if (mode === 'tech_stocktaking') {
      loadLmData<StocktakingSession[]>(LM_CONFIG_KEYS.TECH_STOCKTAKING, []).then((d) => {
        if (active && Array.isArray(d)) {
          setSessions(d);
          if (d.length > 0) setActiveSessionId((prev) => prev || d[0].id);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [mode]);

  const matchingBooks = useMemo(() => {
    const q = bookLookup.trim().toLowerCase();
    if (!q) return [];
    return books
      .filter((b) => {
        const title = String(b?.title || '').toLowerCase();
        const barcode = String(b?.accession_no || b?.barcode || '').toLowerCase();
        const callNo = String(b?.call_number || '').toLowerCase();
        return title.includes(q) || barcode.includes(q) || callNo.includes(q);
      })
      .slice(0, 8);
  }, [books, bookLookup]);

  const syncBookStatusOnServer = async (bookId: string, nextStatusDesc: string) => {
    try {
      const token = getPortalAdminAuthToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      await fetch(`/api/books/${encodeURIComponent(bookId)}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ status: nextStatusDesc }),
      });
    } catch {
      // Non-fatal fallback
    }
  };

  // ---- Repair Handlers ----
  const handleAddRepair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBook) {
      onNotify('กรุณาค้นหาและเลือกหนังสือจากคลังก่อนบันทึก', 'warning');
      return;
    }
    setIsUpdatingBookStatus(true);
    try {
      const statusInfo = REPAIR_STATUS_MAP[repairForm.status];
      await syncBookStatusOnServer(String(selectedBook.id), statusInfo.bookStatusValue);
      const today = new Date().toISOString().slice(0, 10);
      const rec: BookRepairRecord = {
        id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        bookId: String(selectedBook.id),
        barcode: String(selectedBook.accession_no || selectedBook.barcode || selectedBook.id),
        title: String(selectedBook.title || 'ไม่ระบุชื่อเรื่อง'),
        callNumber: String(selectedBook.call_number || '-'),
        damageType: repairForm.damageType.trim() || 'ชำรุดทั่วไป',
        status: repairForm.status,
        repairMethod: repairForm.repairMethod.trim(),
        repairCost: Math.max(0, Number(repairForm.repairCost) || 0),
        repairedBy: currentOperator,
        reportedDate: today,
        completedDate: repairForm.status === 'repaired' || repairForm.status === 'weeded' ? today : undefined,
        notes: repairForm.notes.trim(),
      };
      const next = [rec, ...repairs];
      setRepairs(next);
      await saveLmData(LM_CONFIG_KEYS.TECH_REPAIR, next);
      onNotify(`บันทึกประวัติซ่อมบำรุงและอัปเดตสถานะเป็น "${statusInfo.label}" แล้ว`, 'success');
      setSelectedBook(null);
      setBookLookup('');
    } finally {
      setIsUpdatingBookStatus(false);
    }
  };

  const handleChangeRepairStatus = async (rec: BookRepairRecord, nextStatus: RepairStatus) => {
    const info = REPAIR_STATUS_MAP[nextStatus];
    await syncBookStatusOnServer(rec.bookId, info.bookStatusValue);
    const today = new Date().toISOString().slice(0, 10);
    const next = repairs.map((r) =>
      r.id === rec.id
        ? {
            ...r,
            status: nextStatus,
            completedDate: nextStatus === 'repaired' || nextStatus === 'weeded' ? today : r.completedDate,
          }
        : r
    );
    setRepairs(next);
    await saveLmData(LM_CONFIG_KEYS.TECH_REPAIR, next);
    onNotify(`ปรับสถานะ "${rec.title}" เป็น "${info.label}" เรียบร้อยแล้ว`, 'success');
  };

  const handleDeleteRepair = async (id: string) => {
    const next = repairs.filter((r) => r.id !== id);
    setRepairs(next);
    await saveLmData(LM_CONFIG_KEYS.TECH_REPAIR, next);
    onNotify('ลบรายการประวัติซ่อมบำรุงแล้ว', 'success');
  };

  // ---- Cover Design Handlers ----
  const handleUploadCoverPreview = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      onNotify('กรุณาเลือกไฟล์รูปภาพขนาดไม่เกิน 2MB', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setCoverForm((prev) => ({ ...prev, previewImageUrl: String(reader.result || '') }));
    };
    reader.readAsDataURL(file);
  };

  const handleSaveCoverProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!coverForm.title.trim()) {
      onNotify('กรุณาระบุชื่อโปรเจกต์หรือชื่อหนังสือ', 'warning');
      return;
    }
    const preset = COVER_PRESETS[coverForm.presetSize];
    const proj: CoverDesignProject = {
      id: `cov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: coverForm.title.trim(),
      bookId: coverForm.bookId || undefined,
      barcode: coverForm.barcode.trim() || undefined,
      presetSize: coverForm.presetSize,
      widthMm: preset.widthMm,
      heightMm: preset.heightMm,
      canvaTemplateUrl: preset.canvaUrl,
      canvaDesignUrl: coverForm.canvaDesignUrl.trim() || preset.canvaUrl,
      previewImageUrl: coverForm.previewImageUrl || undefined,
      notes: coverForm.notes.trim(),
      updatedAt: new Date().toISOString(),
      createdBy: currentOperator,
    };
    const next = [proj, ...covers];
    setCovers(next);
    await saveLmData(LM_CONFIG_KEYS.TECH_COVERS, next);

    // If linked to a real book and image uploaded, also update book cover!
    if (proj.bookId && proj.previewImageUrl) {
      try {
        const token = getPortalAdminAuthToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        await fetch(`/api/books/${encodeURIComponent(proj.bookId)}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({ cover_image: proj.previewImageUrl }),
        });
      } catch {}
    }

    onNotify('บันทึกงานออกแบบปกหนังสือเรียบร้อยแล้ว', 'success');
    setCoverForm({
      title: '',
      barcode: '',
      bookId: '',
      presetSize: 'a5',
      canvaDesignUrl: '',
      previewImageUrl: '',
      notes: '',
    });
  };

  const handleDeleteCover = async (id: string) => {
    const next = covers.filter((c) => c.id !== id);
    setCovers(next);
    await saveLmData(LM_CONFIG_KEYS.TECH_COVERS, next);
    onNotify('ลบรายการออกแบบปกแล้ว', 'success');
  };

  // ---- Stocktaking Handlers ----
  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) || sessions[0] || null,
    [sessions, activeSessionId]
  );

  const scopeBooks = useMemo(() => {
    if (!activeSession) return [];
    if (activeSession.scopeLocation === 'ALL') return books;
    const locLower = activeSession.scopeLocation.toLowerCase();
    return books.filter(
      (b) =>
        String(b?.storage_location || '').toLowerCase() === locLower ||
        String(b?.category || '').toLowerCase() === locLower
    );
  }, [activeSession, books]);

  const scannedBarcodeSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of activeSession?.scannedItems || []) {
      set.add(item.barcode.toLowerCase());
    }
    return set;
  }, [activeSession]);

  const missingBooks = useMemo(() => {
    if (!activeSession) return [];
    return scopeBooks.filter((b) => {
      const bc = String(b?.accession_no || b?.barcode || b?.id || '').trim().toLowerCase();
      return bc && !scannedBarcodeSet.has(bc);
    });
  }, [activeSession, scopeBooks, scannedBarcodeSet]);

  const handleCreateStockSession = async () => {
    if (!newSessionName.trim()) return;
    const sess: StocktakingSession = {
      id: `stk_${Date.now()}`,
      name: newSessionName.trim(),
      fiscalYear: String(new Date().getFullYear() + 543),
      scopeLocation: newSessionScope,
      status: 'active',
      startedAt: new Date().toISOString(),
      createdBy: currentOperator,
      scannedItems: [],
    };
    const next = [sess, ...sessions];
    setSessions(next);
    setActiveSessionId(sess.id);
    setShowNewSession(false);
    await saveLmData(LM_CONFIG_KEYS.TECH_STOCKTAKING, next);
    onNotify(`สร้างรอบสำรวจ "${sess.name}" เรียบร้อยแล้ว`, 'success');
  };

  const handleScanBarcode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !scanInput.trim()) return;
    const code = scanInput.trim();
    const codeLower = code.toLowerCase();
    const digitsOnly = code.replace(/\D/g, '');
    const padded = digitsOnly ? digitsOnly.padStart(6, '0') : codeLower;

    const foundBook = books.find((b) => {
      const acc = String(b?.accession_no || '').trim().toLowerCase();
      const bar = String(b?.barcode || '').trim().toLowerCase();
      return (
        acc === codeLower ||
        bar === codeLower ||
        (digitsOnly && (acc.replace(/^0+/, '') === digitsOnly.replace(/^0+/, '') || acc === padded || bar === padded))
      );
    });

    const canonicalBarcode = foundBook
      ? String(foundBook.accession_no || foundBook.barcode || foundBook.id).trim()
      : code;

    if (activeSession.scannedItems.some((i) => i.barcode.toLowerCase() === canonicalBarcode.toLowerCase())) {
      onNotify(`เลขทะเบียน ${canonicalBarcode} ถูกสแกนตรวจนับไปแล้วในรอบนี้`, 'warning');
      setScanInput('');
      scanRef.current?.focus();
      return;
    }

    const inScope =
      activeSession.scopeLocation === 'ALL' ||
      (foundBook &&
        (String(foundBook.storage_location || '').toLowerCase() === activeSession.scopeLocation.toLowerCase() ||
          String(foundBook.category || '').toLowerCase() === activeSession.scopeLocation.toLowerCase()));

    const scannedEntry = {
      bookId: foundBook ? String(foundBook.id) : '',
      barcode: canonicalBarcode,
      title: foundBook ? String(foundBook.title || 'ไม่ระบุชื่อเรื่อง') : `ไม่พบในทะเบียนคลัง (${code})`,
      callNumber: foundBook ? String(foundBook.call_number || '-') : '-',
      scannedAt: new Date().toISOString(),
      scannedBy: currentOperator,
      outOfScope: !foundBook || !inScope,
    };

    const next = sessions.map((s) =>
      s.id === activeSession.id ? { ...s, scannedItems: [scannedEntry, ...s.scannedItems] } : s
    );
    setSessions(next);
    await saveLmData(LM_CONFIG_KEYS.TECH_STOCKTAKING, next);
    onNotify(
      foundBook
        ? `ตรวจพบ: ${scannedEntry.title} (${canonicalBarcode})${scannedEntry.outOfScope ? ' [นอกหมวดเป้าหมาย]' : ''}`
        : `ไม่พบบาร์โค้ด ${code} ในฐานข้อมูลหนังสือ`,
      foundBook ? (scannedEntry.outOfScope ? 'warning' : 'success') : 'warning'
    );
    setScanInput('');
    scanRef.current?.focus();
  };

  const handleExportMissingCsv = () => {
    if (!activeSession) return;
    const rows = [
      ['ลำดับ', 'เลขทะเบียน/บาร์โค้ด', 'ชื่อเรื่อง', 'เลขเรียกหนังสือ', 'สถานที่จัดเก็บ', 'สถานะปัจจุบัน'],
      ...missingBooks.map((b, idx) => [
        String(idx + 1),
        String(b?.accession_no || b?.barcode || b?.id || ''),
        String(b?.title || '').replace(/"/g, '""'),
        String(b?.call_number || '-'),
        String(b?.storage_location || b?.category || '-'),
        String(b?.status || '-'),
      ]),
    ];
    const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stocktaking-missing-${activeSession.fiscalYear}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`ส่งออกรายชื่อหนังสือที่ยังไม่พบจำนวน ${missingBooks.length} รายการเรียบร้อยแล้ว`, 'success');
  };

  // ============================================================================
  // RENDER 1: Repair & Weeding
  // ============================================================================
  if (mode === 'tech_repair_weeding') {
    const filteredRepairs = repairs.filter((r) => {
      if (repairFilter !== 'all' && r.status !== repairFilter) return false;
      const q = repairSearch.trim().toLowerCase();
      if (!q) return true;
      return r.title.toLowerCase().includes(q) || r.barcode.toLowerCase().includes(q) || r.damageType.toLowerCase().includes(q);
    });

    return (
      <div className="space-y-5">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            จัดการหนังสือชำรุด / ซ่อมบำรุง และจำหน่ายออก (Repair & Weeding)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            เปลี่ยนสถานะทรัพยากรจริงในฐานข้อมูล (ชำรุด, รอซ่อม, ซ่อมเสร็จ, จำหน่ายออก) พร้อมบันทึกประวัติและค่าใช้จ่ายการซ่อมแซม
          </p>
        </div>

        {/* Add Repair Form */}
        <form
          onSubmit={handleAddRepair}
          className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
            แจ้งซ่อมบำรุง / ปรับสถานะหนังสือชำรุด
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
            <div className="md:col-span-2 relative">
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                ค้นหาหนังสือ (ชื่อเรื่อง / เลขทะเบียน / เลขเรียก) *
              </label>
              <input
                type="text"
                value={bookLookup}
                onChange={(e) => {
                  setBookLookup(e.target.value);
                  if (!e.target.value) setSelectedBook(null);
                }}
                placeholder="พิมพ์ชื่อหนังสือหรือสแกนเลขทะเบียน..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              {matchingBooks.length > 0 && !selectedBook && (
                <div className="absolute z-20 left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {matchingBooks.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        setSelectedBook(b);
                        setBookLookup(`${b.accession_no || b.barcode || ''} - ${b.title}`);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{b.title}</div>
                      <div className="text-[11px] text-slate-500">
                        ทะเบียน {b.accession_no || b.barcode || '-'} · เลขเรียก {b.call_number || '-'} · สถานะ: {b.status || '-'}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">สถานะที่ต้องการเปลี่ยน</label>
              <select
                value={repairForm.status}
                onChange={(e) => setRepairForm({ ...repairForm, status: e.target.value as RepairStatus })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {Object.entries(REPAIR_STATUS_MAP).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">ลักษณะการชำรุด</label>
              <input
                type="text"
                value={repairForm.damageType}
                onChange={(e) => setRepairForm({ ...repairForm, damageType: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">วิธีการซ่อมบำรุง / การจัดการ</label>
              <input
                type="text"
                value={repairForm.repairMethod}
                onChange={(e) => setRepairForm({ ...repairForm, repairMethod: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">ค่าใช้จ่ายการซ่อม (บาท)</label>
              <input
                type="number"
                min={0}
                value={repairForm.repairCost}
                onChange={(e) => setRepairForm({ ...repairForm, repairCost: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isUpdatingBookStatus}
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>บันทึกประวัติและอัปเดตสถานะหนังสือ</span>
            </button>
          </div>
        </form>

        {/* Repair History Table */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={repairSearch}
                onChange={(e) => setRepairSearch(e.target.value)}
                placeholder="ค้นหาชื่อหนังสือ, เลขทะเบียน, อาการชำรุด..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
              {[
                { id: 'all', label: 'ทั้งหมด' },
                { id: 'damaged', label: 'ชำรุด' },
                { id: 'waiting_repair', label: 'รอซ่อม' },
                { id: 'repaired', label: 'ซ่อมเสร็จ' },
                { id: 'weeded', label: 'จำหน่ายออก' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setRepairFilter(t.id)}
                  className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                    repairFilter === t.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            {filteredRepairs.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">ยังไม่มีประวัติการซ่อมบำรุงในหมวดนี้</div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 font-semibold text-slate-600 dark:text-slate-300">
                    <th className="py-3 px-4">หนังสือ / เลขทะเบียน</th>
                    <th className="py-3 px-4">อาการชำรุด & วิธีซ่อม</th>
                    <th className="py-3 px-4">วันที่ / ผู้บันทึก</th>
                    <th className="py-3 px-4">สถานะปัจจุบัน</th>
                    <th className="py-3 px-4 text-right">ปรับสถานะด่วน</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredRepairs.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{r.title}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {r.barcode} · {r.callNumber}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800 dark:text-slate-200">{r.damageType}</div>
                        <div className="text-[11px] text-slate-500">
                          {r.repairMethod}
                          {r.repairCost > 0 ? ` · ค่าใช้จ่าย ฿${r.repairCost.toLocaleString()}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400 tabular-nums">
                        <div>{r.reportedDate}</div>
                        <div className="text-[11px]">{r.repairedBy}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`font-semibold ${REPAIR_STATUS_MAP[r.status]?.color || ''}`}>
                          {REPAIR_STATUS_MAP[r.status]?.label || r.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {r.status !== 'repaired' && (
                            <button
                              type="button"
                              onClick={() => handleChangeRepairStatus(r, 'repaired')}
                              className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              ซ่อมเสร็จ
                            </button>
                          )}
                          {r.status !== 'weeded' && (
                            <button
                              type="button"
                              onClick={() => handleChangeRepairStatus(r, 'weeded')}
                              className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-semibold cursor-pointer"
                            >
                              จำหน่ายออก
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteRepair(r.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // RENDER 2: Cover Design & Conservation (Canva)
  // ============================================================================
  if (mode === 'tech_cover_design') {
    const activePreset = COVER_PRESETS[coverForm.presetSize];
    return (
      <div className="space-y-5">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              ออกแบบปกและซ่อมแซมสื่อ (Cover Design - Canva)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              สร้างเทมเพลตปกหนังสือตามขนาดมาตรฐาน (A4, A5, พ็อกเก็ตบุ๊ก, สันปก) เปิดออกแบบผ่าน Canva และอัปโหลดปกใหม่ลงฐานข้อมูลหนังสือ
            </p>
          </div>
          <a
            href={activePreset.canvaUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2 rounded-lg bg-[#00C4CC] hover:bg-[#00b0b8] text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 transition whitespace-nowrap"
          >
            <Palette className="w-4 h-4" />
            <span>เปิดออกแบบปกใหม่บน Canva</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        {/* Size Preset Selector + Form */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleSaveCoverProject}
            className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              เลือกขนาดเทมเพลตปกและบันทึกงานออกแบบ
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(Object.keys(COVER_PRESETS) as CoverPresetSize[]).map((key) => {
                const p = COVER_PRESETS[key];
                const isSelected = coverForm.presetSize === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCoverForm({ ...coverForm, presetSize: key })}
                    className={`p-3 rounded-lg border text-left transition cursor-pointer ${
                      isSelected
                        ? 'border-slate-900 dark:border-indigo-400 bg-slate-50 dark:bg-indigo-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">{p.label}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{p.desc}</div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ชื่อหนังสือ / ชื่องานออกแบบปก *
                </label>
                <input
                  type="text"
                  required
                  value={coverForm.title}
                  onChange={(e) => setCoverForm({ ...coverForm, title: e.target.value })}
                  placeholder="เช่น ปกซ่อมแซมหนังสือ: ประวัติศาสตร์ท้องถิ่น"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">เลขทะเบียนหนังสือ (ถ้ามี)</label>
                <input
                  type="text"
                  value={coverForm.barcode}
                  onChange={(e) => {
                    const val = e.target.value;
                    const found = books.find(
                      (b) => String(b?.accession_no || b?.barcode || '').trim() === val.trim()
                    );
                    setCoverForm({
                      ...coverForm,
                      barcode: val,
                      bookId: found ? String(found.id) : '',
                      title: found && !coverForm.title ? String(found.title || '') : coverForm.title,
                    });
                  }}
                  placeholder="00000001"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ลิงก์งานออกแบบ Canva (URL)
                </label>
                <input
                  type="url"
                  value={coverForm.canvaDesignUrl}
                  onChange={(e) => setCoverForm({ ...coverForm, canvaDesignUrl: e.target.value })}
                  placeholder="https://www.canva.com/design/..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  อัปโหลดภาพปกที่ออกแบบเสร็จแล้ว (บันทึกทับปกหนังสือให้อัตโนมัติเมื่อระบุเลขทะเบียน)
                </label>
                <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer text-slate-600 dark:text-slate-300">
                  <Upload className="w-4 h-4" />
                  <span>{coverForm.previewImageUrl ? 'เปลี่ยนไฟล์รูปปก' : 'เลือกไฟล์ภาพปก (.jpg / .png ไม่เกิน 2MB)'}</span>
                  <input type="file" accept="image/*" onChange={handleUploadCoverPreview} className="hidden" />
                </label>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
              >
                บันทึกโปรเจกต์ปกหนังสือ
              </button>
            </div>
          </form>

          {/* Proportional Dimension Preview */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col items-center justify-center gap-4">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              ตัวอย่างสัดส่วนขนาดพิมพ์จริง: {activePreset.widthMm} × {activePreset.heightMm} มม.
            </div>
            <div
              className="rounded-md border-2 border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 shadow-sm overflow-hidden flex items-center justify-center relative"
              style={{
                width: `${Math.min(220, Math.max(70, (activePreset.widthMm / activePreset.heightMm) * 260))}px`,
                height: '260px',
              }}
            >
              {coverForm.previewImageUrl ? (
                <img
                  src={coverForm.previewImageUrl}
                  alt={coverForm.title || 'ตัวอย่างปกหนังสือ'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="p-4 text-center space-y-2">
                  <Palette className="w-7 h-7 text-slate-400 mx-auto" />
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200 line-clamp-3">
                    {coverForm.title || activePreset.label}
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {activePreset.widthMm} × {activePreset.heightMm} mm
                  </div>
                </div>
              )}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
              แนะนำตั้งค่า Custom Size ใน Canva เป็น {activePreset.widthMm} × {activePreset.heightMm} mm (เผื่อตัดตก 3 mm)
            </div>
          </div>
        </div>

        {/* Saved Cover Projects */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            คลังงานออกแบบปกที่บันทึกไว้ ({covers.length})
          </h3>
          {covers.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">ยังไม่มีรายการงานออกแบบปก</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {covers.map((c) => (
                <div
                  key={c.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-start gap-3"
                >
                  <div className="w-14 h-20 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center">
                    {c.previewImageUrl ? (
                      <img src={c.previewImageUrl} alt={c.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    ) : (
                      <Palette className="w-5 h-5 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 text-xs">
                    <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{c.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {c.widthMm}×{c.heightMm} มม.{c.barcode ? ` · ทะเบียน ${c.barcode}` : ''}
                    </div>
                    <div className="flex items-center gap-2 mt-2">
                      <a
                        href={c.canvaDesignUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1"
                      >
                        <span>เปิดใน Canva</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() => handleDeleteCover(c.id)}
                        className="ml-auto text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // RENDER 3: Inventory / Stocktaking
  // ============================================================================
  const foundInScopeCount = activeSession
    ? activeSession.scannedItems.filter((i) => !i.outOfScope).length
    : 0;
  const outOfScopeItems = activeSession
    ? activeSession.scannedItems.filter((i) => i.outOfScope)
    : [];
  const progressPct =
    scopeBooks.length > 0 ? Math.min(100, Math.round((foundInScopeCount / scopeBooks.length) * 100)) : 0;

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            สำรวจและตรวจนับทรัพยากรประจำปี (Inventory / Stocktaking)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            สแกนบาร์โค้ดหนังสือบนชั้นเพื่อตรวจเช็กสต็อก เปรียบเทียบกับทะเบียนคลัง และระบุหนังสือที่ตรวจไม่พบ/สูญหาย
          </p>
        </div>
        <div className="flex items-center gap-2">
          {activeSession && (
            <button
              type="button"
              onClick={handleExportMissingCsv}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>ส่งออกรายการยังไม่พบ (CSV)</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowNewSession((v) => !v)}
            className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>เปิดรอบตรวจนับใหม่</span>
          </button>
        </div>
      </div>

      {showNewSession && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-900 dark:text-slate-100">สร้างรอบสำรวจและตรวจนับใหม่</span>
            <button type="button" onClick={() => setShowNewSession(false)} className="cursor-pointer">
              <X className="w-4 h-4 text-slate-400" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">ชื่อรอบการตรวจนับ</label>
              <input
                type="text"
                value={newSessionName}
                onChange={(e) => setNewSessionName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">ขอบเขตสถานที่จัดเก็บ / หมวดหมู่</label>
              <select
                value={newSessionScope}
                onChange={(e) => setNewSessionScope(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="ALL">หนังสือทั้งหมดในห้องสมุด ({books.length.toLocaleString()} เล่ม)</option>
                {storageLocations.map((loc: any) => (
                  <option key={loc.code || loc.description} value={loc.description || loc.name}>
                    {loc.description || loc.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleCreateStockSession}
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white font-semibold cursor-pointer"
            >
              เริ่มรอบตรวจนับ
            </button>
          </div>
        </div>
      )}

      {!activeSession ? (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 py-14 px-4 text-center space-y-2">
          <ClipboardCheck className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
          <div className="text-sm font-semibold text-slate-700 dark:text-slate-300">ยังไม่มีรอบการสำรวจสต็อกหนังสือ</div>
          <p className="text-xs text-slate-500">กดปุ่ม &ldquo;เปิดรอบตรวจนับใหม่&rdquo; เพื่อเริ่มยิงบาร์โค้ดเช็กสต็อกประจำปี</p>
        </div>
      ) : (
        <>
          {/* Session Selector + Scanner Bar */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-slate-600 dark:text-slate-400">รอบตรวจนับ:</span>
                <select
                  value={activeSession.id}
                  onChange={(e) => setActiveSessionId(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.scopeLocation === 'ALL' ? 'ทั้งหมด' : s.scopeLocation})
                    </option>
                  ))}
                </select>
              </div>
              <div className="text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                ตรวจพบแล้ว {foundInScopeCount.toLocaleString()} / {scopeBooks.length.toLocaleString()} เล่ม ({progressPct}%)
              </div>
            </div>

            <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <form onSubmit={handleScanBarcode} className="flex gap-2">
              <div className="relative flex-1">
                <ScanLine className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={scanRef}
                  type="text"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  placeholder="ยิงบาร์โค้ดหรือพิมพ์เลขทะเบียนหนังสือแล้วกด Enter..."
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                บันทึกตรวจนับ
              </button>
            </form>
          </div>

          {/* Results Tabs */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1">
              {[
                { id: 'missing', label: `ยังไม่พบ / เสี่ยงสูญหาย (${missingBooks.length.toLocaleString()})` },
                { id: 'found', label: `ตรวจพบแล้ว (${foundInScopeCount.toLocaleString()})` },
                { id: 'out_of_scope', label: `นอกหมวด / ไม่พบทะเบียน (${outOfScopeItems.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setStockTab(t.id as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    stockTab === t.id
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              {stockTab === 'missing' ? (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 font-semibold text-slate-600 dark:text-slate-300">
                      <th className="py-2.5 px-4">เลขทะเบียน</th>
                      <th className="py-2.5 px-4">ชื่อเรื่อง</th>
                      <th className="py-2.5 px-4">เลขเรียก</th>
                      <th className="py-2.5 px-4">สถานะในระบบ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {missingBooks.slice(0, 100).map((b) => (
                      <tr key={b.id}>
                        <td className="py-2.5 px-4 font-mono">{b.accession_no || b.barcode || '-'}</td>
                        <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">{b.title}</td>
                        <td className="py-2.5 px-4">{b.call_number || '-'}</td>
                        <td className="py-2.5 px-4 text-slate-500">{b.status || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 font-semibold text-slate-600 dark:text-slate-300">
                      <th className="py-2.5 px-4">เลขทะเบียน</th>
                      <th className="py-2.5 px-4">ชื่อเรื่อง</th>
                      <th className="py-2.5 px-4">เวลาสแกน</th>
                      <th className="py-2.5 px-4">ผู้ตรวจนับ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(stockTab === 'found'
                      ? activeSession.scannedItems.filter((i) => !i.outOfScope)
                      : outOfScopeItems
                    ).map((it, idx) => (
                      <tr key={`${it.barcode}-${idx}`}>
                        <td className="py-2.5 px-4 font-mono">{it.barcode}</td>
                        <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          {!it.outOfScope && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                          <span>{it.title}</span>
                        </td>
                        <td className="py-2.5 px-4 tabular-nums text-slate-500">
                          {new Date(it.scannedAt).toLocaleString('th-TH')}
                        </td>
                        <td className="py-2.5 px-4 text-slate-500">{it.scannedBy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

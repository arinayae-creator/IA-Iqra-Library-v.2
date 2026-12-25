import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Boxes,
  Check,
  Download,
  Eye,
  FileArchive,
  FileText,
  FolderOpen,
  Package,
  Paperclip,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_FORM_TEMPLATES,
  DEFAULT_SUPPLIES_EQUIPMENT_STORE,
  EquipmentAssetItem,
  LM_CONFIG_KEYS,
  LibraryFormTemplate,
  OfficeSupplyItem,
  OfficialDocumentRecord,
  SuppliesEquipmentStore,
  SupplyTransaction,
  loadLmData,
  saveLmData,
} from '../../types/libraryManagement';

interface DocumentsAdminModuleProps {
  activeSubItemId: string;
  onSelectSubItemId?: (id: string) => void;
  currentOperator: string;
  librarySettings?: {
    libraryNameTh?: string;
    institutionName?: string;
  };
  onNotify?: (msg: string, variant?: 'success' | 'warning' | 'error') => void;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function getThaiYear(): number {
  return new Date().getFullYear() + 543;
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

export const DocumentsAdminModule: React.FC<DocumentsAdminModuleProps> = ({
  activeSubItemId,
  onSelectSubItemId,
  currentOperator,
  librarySettings,
  onNotify,
}) => {
  if (activeSubItemId === 'doc_templates') {
    return (
      <FormTemplatesView
        currentOperator={currentOperator}
        librarySettings={librarySettings}
        onSelectSubItemId={onSelectSubItemId}
        onNotify={onNotify}
      />
    );
  }
  if (activeSubItemId === 'doc_inventory') {
    return (
      <SuppliesEquipmentView
        currentOperator={currentOperator}
        librarySettings={librarySettings}
        onNotify={onNotify}
      />
    );
  }
  return <OfficialDocRegistryView currentOperator={currentOperator} onNotify={onNotify} />;
};

// ============================================================================
// 1. Incoming / Outgoing Official Document Registry (doc_registry)
// ============================================================================
const URGENCY_LABELS: Record<OfficialDocumentRecord['urgency'], string> = {
  normal: 'ปกติ',
  urgent: 'ด่วน',
  very_urgent: 'ด่วนที่สุด',
};

const DOC_STATUS_LABELS: Record<OfficialDocumentRecord['status'], string> = {
  received: 'ลงทะเบียนแล้ว',
  in_progress: 'กำลังดำเนินการ',
  completed: 'เสร็จสิ้น',
  archived: 'จัดเก็บเข้าแฟ้ม',
};

const OfficialDocRegistryView: React.FC<{
  currentOperator: string;
  onNotify?: DocumentsAdminModuleProps['onNotify'];
}> = ({ currentOperator, onNotify }) => {
  const [docs, setDocs] = useState<OfficialDocumentRecord[]>([]);
  const [directionTab, setDirectionTab] = useState<'incoming' | 'outgoing'>('incoming');
  const [searchQuery, setSearchQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<OfficialDocumentRecord | null>(null);

  const [form, setForm] = useState({
    docNumber: '',
    docDate: getTodayIso(),
    registeredDate: getTodayIso(),
    fromOrg: '',
    toOrg: '',
    subject: '',
    actionTaken: '',
    urgency: 'normal' as OfficialDocumentRecord['urgency'],
    status: 'received' as OfficialDocumentRecord['status'],
    fileName: '',
    fileDataUrl: '',
  });

  useEffect(() => {
    loadLmData<OfficialDocumentRecord[]>(LM_CONFIG_KEYS.DOC_REGISTRY, [])
      .then(saved => {
        if (Array.isArray(saved)) setDocs(saved);
      })
      .catch(() => {});
  }, []);

  const persistDocs = async (next: OfficialDocumentRecord[], msg?: string) => {
    setDocs(next);
    const ok = await saveLmData(LM_CONFIG_KEYS.DOC_REGISTRY, next);
    if (ok && msg) onNotify?.(msg, 'success');
  };

  const nextRegNumber = useMemo(() => {
    const year = getThaiYear();
    const sameDirCount = docs.filter(d => d.direction === directionTab && d.regNumber.endsWith(`/${year}`)).length;
    return `${String(sameDirCount + 1).padStart(3, '0')}/${year}`;
  }, [docs, directionTab]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      onNotify?.('ไฟล์แนบต้องมีขนาดไม่เกิน 3 MB', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setForm(f => ({ ...f, fileName: file.name, fileDataUrl: String(reader.result || '') }));
    };
    reader.readAsDataURL(file);
  };

  const handleSaveDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.subject.trim()) {
      onNotify?.('กรุณาระบุชื่อเรื่องหนังสือ', 'warning');
      return;
    }
    const item: OfficialDocumentRecord = {
      id: `doc_${Date.now()}`,
      direction: directionTab,
      regNumber: nextRegNumber,
      docNumber: form.docNumber.trim() || '-',
      docDate: form.docDate,
      registeredDate: form.registeredDate,
      fromOrg: form.fromOrg.trim() || (directionTab === 'outgoing' ? 'งานห้องสมุดโรงเรียน' : '-'),
      toOrg: form.toOrg.trim() || (directionTab === 'incoming' ? 'งานห้องสมุดโรงเรียน' : '-'),
      subject: form.subject.trim(),
      actionTaken: form.actionTaken.trim(),
      urgency: form.urgency,
      status: form.status,
      fileName: form.fileName || undefined,
      fileDataUrl: form.fileDataUrl || undefined,
      recordedBy: currentOperator,
    };
    await persistDocs([item, ...docs], `ลงทะเบียนหนังสือ${directionTab === 'incoming' ? 'รับ' : 'ส่ง'} เลขที่ ${item.regNumber} เรียบร้อยแล้ว`);
    setShowForm(false);
    setForm({
      docNumber: '',
      docDate: getTodayIso(),
      registeredDate: getTodayIso(),
      fromOrg: '',
      toOrg: '',
      subject: '',
      actionTaken: '',
      urgency: 'normal',
      status: 'received',
      fileName: '',
      fileDataUrl: '',
    });
  };

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return docs.filter(d => {
      if (d.direction !== directionTab) return false;
      if (!q) return true;
      return `${d.regNumber} ${d.docNumber} ${d.subject} ${d.fromOrg} ${d.toOrg} ${d.actionTaken}`
        .toLowerCase()
        .includes(q);
    });
  }, [docs, directionTab, searchQuery]);

  const incomingCount = docs.filter(d => d.direction === 'incoming').length;
  const outgoingCount = docs.filter(d => d.direction === 'outgoing').length;

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
            <FileArchive className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            ทะเบียนหนังสือรับ-ส่ง (งานสารบรรณห้องสมุด)
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ออกเลขทะเบียนหนังสือรับ-ส่งอัตโนมัติตามปี พ.ศ. แนบไฟล์สแกน PDF/รูปภาพ และสืบค้นเอกสารราชการย้อนหลังได้ทันที
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(v => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white"
        >
          <Plus className="w-4 h-4" />
          {showForm ? 'ปิดฟอร์มลงทะเบียน' : `ลงทะเบียนหนังสือ${directionTab === 'incoming' ? 'รับ' : 'ส่ง'} (${nextRegNumber})`}
        </button>
      </div>

      {/* Direction Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
          <button
            type="button"
            onClick={() => setDirectionTab('incoming')}
            className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              directionTab === 'incoming'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            ทะเบียนหนังสือรับ ({incomingCount})
          </button>
          <button
            type="button"
            onClick={() => setDirectionTab('outgoing')}
            className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              directionTab === 'outgoing'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            ทะเบียนหนังสือส่ง ({outgoingCount})
          </button>
        </div>
        <div className="relative w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="ค้นหาเลขทะเบียน, เลขที่หนังสือ, เรื่อง..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
          />
        </div>
      </div>

      {/* Create Form */}
      {showForm && (
        <form onSubmit={handleSaveDoc} className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              ลงทะเบียนหนังสือ{directionTab === 'incoming' ? 'รับ' : 'ส่ง'} · เลขทะเบียนอัตโนมัติ: {nextRegNumber}
            </h3>
            <button type="button" onClick={() => setShowForm(false)} className="text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">เลขที่หนังสือราชการ</label>
              <input
                type="text"
                value={form.docNumber}
                onChange={e => setForm({ ...form, docNumber: e.target.value })}
                placeholder="เช่น ศธ 04001/ว 125"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ลงวันที่หนังสือ</label>
              <input
                type="date"
                value={form.docDate}
                onChange={e => setForm({ ...form, docDate: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">จากหน่วยงาน</label>
              <input
                type="text"
                value={form.fromOrg}
                onChange={e => setForm({ ...form, fromOrg: e.target.value })}
                placeholder={directionTab === 'outgoing' ? 'งานห้องสมุดโรงเรียน' : 'ฝ่ายวิชาการ / หน่วยงานภายนอก'}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ถึงหน่วยงาน</label>
              <input
                type="text"
                value={form.toOrg}
                onChange={e => setForm({ ...form, toOrg: e.target.value })}
                placeholder={directionTab === 'incoming' ? 'งานห้องสมุดโรงเรียน' : 'ผู้อำนวยการโรงเรียน / หน่วยงาน'}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-6">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">เรื่อง *</label>
              <input
                type="text"
                required
                value={form.subject}
                onChange={e => setForm({ ...form, subject: e.target.value })}
                placeholder="ระบุหัวข้อเรื่องหนังสือราชการ / บันทึกข้อความ"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ชั้นความเร็ว</label>
              <select
                value={form.urgency}
                onChange={e => setForm({ ...form, urgency: e.target.value as any })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                <option value="normal">ปกติ</option>
                <option value="urgent">ด่วน</option>
                <option value="very_urgent">ด่วนที่สุด</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">แนบไฟล์สแกน (PDF / รูปภาพ)</label>
              <label className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-dashed border-slate-300 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300">
                <Upload className="w-3.5 h-3.5" />
                <span className="truncate">{form.fileName || 'เลือกไฟล์ (≤ 3MB)'}</span>
                <input type="file" accept=".pdf,image/*" onChange={handleFileChange} className="hidden" />
              </label>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">การปฏิบัติ / หมายเหตุ</label>
            <input
              type="text"
              value={form.actionTaken}
              onChange={e => setForm({ ...form, actionTaken: e.target.value })}
              placeholder="เช่น เสนอผู้อำนวยการลงนามแล้ว / แจ้งเวียนครูบรรณารักษ์"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
              ยกเลิก
            </button>
            <button type="submit" className="px-5 py-2 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white">
              บันทึกลงทะเบียน
            </button>
          </div>
        </form>
      )}

      {/* Registry Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">เลขทะเบียน</th>
                <th className="px-4 py-3 font-semibold">เลขที่หนังสือ / ลงวันที่</th>
                <th className="px-4 py-3 font-semibold">{directionTab === 'incoming' ? 'จาก → ถึง' : 'ถึงหน่วยงาน'}</th>
                <th className="px-4 py-3 font-semibold">เรื่อง</th>
                <th className="px-4 py-3 font-semibold">สถานะ</th>
                <th className="px-4 py-3 font-semibold text-right">ไฟล์แนบ / จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    ยังไม่มีรายการในทะเบียนหนังสือ{directionTab === 'incoming' ? 'รับ' : 'ส่ง'}
                  </td>
                </tr>
              ) : (
                filteredDocs.map(d => (
                  <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-3 font-bold text-indigo-600 dark:text-indigo-400 tabular-nums whitespace-nowrap">
                      {d.regNumber}
                      {d.urgency !== 'normal' && (
                        <div className="text-[10px] text-rose-600 font-semibold">{URGENCY_LABELS[d.urgency]}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">{d.docNumber}</div>
                      <div className="text-[11px] text-slate-500 tabular-nums">{d.docDate}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {directionTab === 'incoming' ? `${d.fromOrg} → ${d.toOrg}` : d.toOrg}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-white">{d.subject}</div>
                      {d.actionTaken && <div className="text-[11px] text-slate-500 mt-0.5">{d.actionTaken}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={d.status}
                        onChange={e =>
                          void persistDocs(
                            docs.map(item => (item.id === d.id ? { ...item, status: e.target.value as any } : item))
                          )
                        }
                        className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                      >
                        {Object.entries(DOC_STATUS_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>{lbl}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {d.fileDataUrl && (
                          <>
                            <button
                              type="button"
                              onClick={() => setPreviewDoc(d)}
                              className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                            >
                              <Eye className="w-3.5 h-3.5" /> ดูไฟล์
                            </button>
                            <a
                              href={d.fileDataUrl}
                              download={d.fileName || `${d.regNumber}.pdf`}
                              className="text-slate-500 hover:text-slate-800"
                              title="ดาวน์โหลดไฟล์แนบ"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void persistDocs(docs.filter(x => x.id !== d.id), 'ลบรายการหนังสือแล้ว')}
                          className="text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline File Preview Modal */}
      {previewDoc && previewDoc.fileDataUrl && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {previewDoc.regNumber} · {previewDoc.subject} ({previewDoc.fileName})
              </div>
              <button type="button" onClick={() => setPreviewDoc(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-slate-100 dark:bg-slate-950 flex items-center justify-center">
              {previewDoc.fileDataUrl.startsWith('data:image/') ? (
                <img src={previewDoc.fileDataUrl} alt={previewDoc.subject} className="max-w-full max-h-[75vh] object-contain rounded" />
              ) : (
                <iframe src={previewDoc.fileDataUrl} title={previewDoc.subject} className="w-full h-[75vh] rounded bg-white" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 2. Form Templates & Download Library (doc_templates)
// ============================================================================
const FormTemplatesView: React.FC<{
  currentOperator: string;
  librarySettings?: DocumentsAdminModuleProps['librarySettings'];
  onSelectSubItemId?: (id: string) => void;
  onNotify?: DocumentsAdminModuleProps['onNotify'];
}> = ({ currentOperator, librarySettings, onSelectSubItemId, onNotify }) => {
  const [templates, setTemplates] = useState<LibraryFormTemplate[]>(DEFAULT_FORM_TEMPLATES);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    code: '',
    title: '',
    category: 'สารบรรณทั่วไป' as LibraryFormTemplate['category'],
    description: '',
    printableBody: '',
    fileName: '',
    fileDataUrl: '',
  });

  useEffect(() => {
    loadLmData<LibraryFormTemplate[]>(LM_CONFIG_KEYS.DOC_TEMPLATES, DEFAULT_FORM_TEMPLATES)
      .then(saved => {
        if (Array.isArray(saved) && saved.length > 0) setTemplates(saved);
      })
      .catch(() => {});
  }, []);

  const persistTemplates = async (next: LibraryFormTemplate[], msg?: string) => {
    setTemplates(next);
    const ok = await saveLmData(LM_CONFIG_KEYS.DOC_TEMPLATES, next);
    if (ok && msg) onNotify?.(msg, 'success');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      onNotify?.('ขนาดไฟล์แบบฟอร์มต้องไม่เกิน 3 MB', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setForm(f => ({ ...f, fileName: file.name, fileDataUrl: String(reader.result || '') }));
    };
    reader.readAsDataURL(file);
  };

  const handleAddTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    const item: LibraryFormTemplate = {
      id: `frm_${Date.now()}`,
      code: form.code.trim() || `LIB-F${String(templates.length + 1).padStart(2, '0')}`,
      title: form.title.trim(),
      category: form.category,
      description: form.description.trim(),
      printableBody: form.printableBody.trim(),
      fileName: form.fileName || undefined,
      fileDataUrl: form.fileDataUrl || undefined,
      updatedAt: new Date().toISOString(),
      updatedBy: currentOperator,
    };
    await persistTemplates([item, ...templates], `เพิ่มแบบฟอร์ม "${item.title}" เข้าคลังแล้ว`);
    setShowForm(false);
    setForm({ code: '', title: '', category: 'สารบรรณทั่วไป', description: '', printableBody: '', fileName: '', fileDataUrl: '' });
  };

  const handlePrintTemplate = (tpl: LibraryFormTemplate) => {
    const libName = librarySettings?.libraryNameTh || 'ห้องสมุดโรงเรียน (IAB IQRA LIBRARY)';
    const instName = librarySettings?.institutionName || '';
    const lines = (tpl.printableBody || tpl.description)
      .split(/\r?\n/)
      .map(l => `<p style="margin:0 0 10px;">${escapeHtml(l)}</p>`)
      .join('');
    printHtmlViaIframe(`<!doctype html><html lang="th"><head><meta charset="utf-8"/><title>${escapeHtml(tpl.code)} - ${escapeHtml(tpl.title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
<style>@page{size:A4 portrait;margin:18mm;} body{font-family:'Sarabun',sans-serif;color:#0f172a;font-size:15pt;line-height:1.7;} .hdr{text-align:center;border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:20px;} .code{font-size:11pt;color:#475569;text-align:right;} .sig{margin-top:48px;display:flex;justify-content:space-between;} .sig-col{width:45%;text-align:center;font-size:13pt;}</style>
</head><body>
<div class="code">รหัสแบบฟอร์ม: ${escapeHtml(tpl.code)}</div>
<div class="hdr"><div style="font-size:17pt;font-weight:700;">${escapeHtml(libName)}</div>${instName ? `<div style="font-size:13pt;">${escapeHtml(instName)}</div>` : ''}<div style="font-size:16pt;font-weight:700;margin-top:6px;">${escapeHtml(tpl.title)}</div></div>
<div>${lines}</div>
<div class="sig">
  <div class="sig-col">ลงชื่อ.....................................................<br/>(.....................................................)<br/>ผู้ยื่นคำร้อง / ผู้เสนอ</div>
  <div class="sig-col">ลงชื่อ.....................................................<br/>(.....................................................)<br/>เจ้าหน้าที่ห้องสมุด / ผู้ตรวจสอบ</div>
</div>
</body></html>`);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
            <FolderOpen className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            คลังแบบฟอร์มและเอกสารดาวน์โหลดห้องสมุด
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            รวมแบบฟอร์มมาตรฐานของห้องสมุด (เสนอซื้อหนังสือ จองพื้นที่ รับบริจาค ฯลฯ) สั่งพิมพ์ A4 หรืออัปโหลดไฟล์ต้นฉบับไว้ให้ดาวน์โหลด
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onSelectSubItemId && (
            <button
              type="button"
              onClick={() => onSelectSubItemId('acq_budget_docs')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <FileText className="w-3.5 h-3.5" /> เอกสารงบประมาณ/การเงิน
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowForm(v => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
          >
            <Plus className="w-4 h-4" /> เพิ่มแบบฟอร์มใหม่
          </button>
        </div>
      </div>

      {showForm && (
        <form onSubmit={handleAddTemplate} className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded-xl p-5 space-y-3.5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">เพิ่มแบบฟอร์มเข้าคลังเอกสาร</h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              value={form.code}
              onChange={e => setForm({ ...form, code: e.target.value })}
              placeholder="รหัส เช่น LIB-F04"
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
            <input
              type="text"
              required
              value={form.title}
              onChange={e => setForm({ ...form, title: e.target.value })}
              placeholder="ชื่อแบบฟอร์ม *"
              className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
            <select
              value={form.category}
              onChange={e => setForm({ ...form, category: e.target.value as any })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            >
              <option value="จัดหา/เสนอซื้อ">จัดหา/เสนอซื้อ</option>
              <option value="บริการ/สถานที่">บริการ/สถานที่</option>
              <option value="บริจาคหนังสือ">บริจาคหนังสือ</option>
              <option value="สมาชิก/ค่าปรับ">สมาชิก/ค่าปรับ</option>
              <option value="สารบรรณทั่วไป">สารบรรณทั่วไป</option>
            </select>
          </div>
          <input
            type="text"
            value={form.description}
            onChange={e => setForm({ ...form, description: e.target.value })}
            placeholder="คำอธิบายการใช้งานแบบฟอร์ม"
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
          />
          <textarea
            rows={4}
            value={form.printableBody}
            onChange={e => setForm({ ...form, printableBody: e.target.value })}
            placeholder="ข้อความแบบฟอร์มสำหรับสั่งพิมพ์ A4 (ถ้ามี)..."
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 px-3 py-2 text-xs rounded-lg border border-dashed border-slate-300 dark:border-slate-700 cursor-pointer text-slate-600 dark:text-slate-300">
              <Paperclip className="w-3.5 h-3.5" />
              <span>{form.fileName || 'แนบไฟล์ PDF / DOCX ต้นฉบับ (ไม่บังคับ)'}</span>
              <input type="file" onChange={handleFileUpload} className="hidden" />
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                ยกเลิก
              </button>
              <button type="submit" className="px-5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white">
                บันทึกแบบฟอร์ม
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {templates.map(tpl => (
          <div key={tpl.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono font-bold text-blue-600 dark:text-blue-400">{tpl.code}</span>
                <span className="text-slate-500">{tpl.category}</span>
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-1.5 leading-snug">{tpl.title}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{tpl.description}</p>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrintTemplate(tpl)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-semibold hover:bg-blue-100"
                >
                  <Printer className="w-3.5 h-3.5" /> พิมพ์ A4
                </button>
                {tpl.fileDataUrl && (
                  <a
                    href={tpl.fileDataUrl}
                    download={tpl.fileName || `${tpl.code}.pdf`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Download className="w-3.5 h-3.5" /> ดาวน์โหลด
                  </a>
                )}
              </div>
              <button
                type="button"
                onClick={() => void persistTemplates(templates.filter(x => x.id !== tpl.id), 'ลบแบบฟอร์มแล้ว')}
                className="text-slate-400 hover:text-red-600"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// ============================================================================
// 3. Office Supplies & Equipment Asset Register (doc_inventory)
// ============================================================================
const CONDITION_LABELS: Record<EquipmentAssetItem['condition'], string> = {
  good: 'ใช้งานได้ปกติ',
  needs_repair: 'รอซ่อมบำรุง',
  broken: 'ชำรุด',
  disposed: 'จำหน่ายออกแล้ว',
};

const SuppliesEquipmentView: React.FC<{
  currentOperator: string;
  librarySettings?: DocumentsAdminModuleProps['librarySettings'];
  onNotify?: DocumentsAdminModuleProps['onNotify'];
}> = ({ currentOperator, librarySettings, onNotify }) => {
  const [store, setStore] = useState<SuppliesEquipmentStore>(DEFAULT_SUPPLIES_EQUIPMENT_STORE);
  const [activeTab, setActiveTab] = useState<'supplies' | 'equipment'>('supplies');
  const [showAddSupply, setShowAddSupply] = useState(false);
  const [showAddEquip, setShowAddEquip] = useState(false);
  const [txTarget, setTxTarget] = useState<{ item: OfficeSupplyItem; type: 'in' | 'out' } | null>(null);
  const [txQty, setTxQty] = useState(1);
  const [txNote, setTxNote] = useState('');

  const [newSupply, setNewSupply] = useState({ code: '', name: '', unit: 'ชิ้น', category: 'วัสดุสำนักงาน', currentStock: 10, minStock: 5, unitPrice: 50 });
  const [newEquip, setNewEquip] = useState({
    assetCode: '',
    name: '',
    category: 'อุปกรณ์ห้องสมุด',
    brandModel: '',
    acquiredDate: getTodayIso(),
    price: 0,
    location: 'ห้องสมุดโรงเรียน',
    condition: 'good' as EquipmentAssetItem['condition'],
    custodian: currentOperator || 'บรรณารักษ์ห้องสมุด',
    notes: '',
  });

  useEffect(() => {
    loadLmData<SuppliesEquipmentStore>(LM_CONFIG_KEYS.DOC_INVENTORY, DEFAULT_SUPPLIES_EQUIPMENT_STORE)
      .then(saved => {
        if (saved && Array.isArray(saved.supplies)) {
          setStore({
            supplies: saved.supplies,
            transactions: Array.isArray(saved.transactions) ? saved.transactions : [],
            equipment: Array.isArray(saved.equipment) ? saved.equipment : [],
          });
        }
      })
      .catch(() => {});
  }, []);

  const persistStore = async (next: SuppliesEquipmentStore, msg?: string) => {
    setStore(next);
    const ok = await saveLmData(LM_CONFIG_KEYS.DOC_INVENTORY, next);
    if (ok && msg) onNotify?.(msg, 'success');
  };

  const handleAddSupply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSupply.name.trim()) return;
    const item: OfficeSupplyItem = {
      id: `sup_${Date.now()}`,
      code: newSupply.code.trim() || `MAT-${String(store.supplies.length + 1).padStart(3, '0')}`,
      name: newSupply.name.trim(),
      unit: newSupply.unit.trim() || 'ชิ้น',
      category: newSupply.category.trim() || 'วัสดุสำนักงาน',
      currentStock: Math.max(0, Number(newSupply.currentStock) || 0),
      minStock: Math.max(0, Number(newSupply.minStock) || 0),
      unitPrice: Math.max(0, Number(newSupply.unitPrice) || 0),
      updatedAt: new Date().toISOString(),
    };
    await persistStore({ ...store, supplies: [item, ...store.supplies] }, `เพิ่มรายการวัสดุ "${item.name}" แล้ว`);
    setShowAddSupply(false);
    setNewSupply({ code: '', name: '', unit: 'ชิ้น', category: 'วัสดุสำนักงาน', currentStock: 10, minStock: 5, unitPrice: 50 });
  };

  const handleConfirmTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txTarget || txQty <= 0) return;
    const { item, type } = txTarget;
    if (type === 'out' && txQty > item.currentStock) {
      onNotify?.(`ยอดเบิก (${txQty}) มากกว่าคงเหลือในคลัง (${item.currentStock} ${item.unit})`, 'error');
      return;
    }
    const nextStock = type === 'in' ? item.currentStock + txQty : item.currentStock - txQty;
    const tx: SupplyTransaction = {
      id: `stx_${Date.now()}`,
      supplyId: item.id,
      supplyName: item.name,
      type,
      quantity: txQty,
      unit: item.unit,
      date: getTodayIso(),
      person: currentOperator,
      note: txNote.trim(),
    };
    const nextSupplies = store.supplies.map(s =>
      s.id === item.id ? { ...s, currentStock: nextStock, updatedAt: new Date().toISOString() } : s
    );
    await persistStore(
      { ...store, supplies: nextSupplies, transactions: [tx, ...store.transactions].slice(0, 200) },
      `${type === 'in' ? 'รับเข้า' : 'เบิกจ่าย'} ${item.name} จำนวน ${txQty} ${item.unit} แล้ว`
    );
    setTxTarget(null);
    setTxQty(1);
    setTxNote('');
  };

  const handleAddEquipment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEquip.name.trim()) return;
    const item: EquipmentAssetItem = {
      id: `eq_${Date.now()}`,
      ...newEquip,
      assetCode: newEquip.assetCode.trim() || `LIB-EQ-${getThaiYear()}-${String(store.equipment.length + 1).padStart(3, '0')}`,
      name: newEquip.name.trim(),
      price: Math.max(0, Number(newEquip.price) || 0),
    };
    await persistStore({ ...store, equipment: [item, ...store.equipment] }, `ขึ้นทะเบียนครุภัณฑ์ "${item.name}" แล้ว`);
    setShowAddEquip(false);
    setNewEquip({
      assetCode: '',
      name: '',
      category: 'อุปกรณ์ห้องสมุด',
      brandModel: '',
      acquiredDate: getTodayIso(),
      price: 0,
      location: 'ห้องสมุดโรงเรียน',
      condition: 'good',
      custodian: currentOperator || 'บรรณารักษ์ห้องสมุด',
      notes: '',
    });
  };

  const lowStockCount = store.supplies.filter(s => s.currentStock <= s.minStock).length;
  const totalEquipValue = store.equipment.reduce((sum, eq) => sum + Number(eq.price || 0), 0);

  const handlePrintInventory = () => {
    const libName = librarySettings?.libraryNameTh || 'ห้องสมุดโรงเรียน';
    const html =
      activeTab === 'supplies'
        ? `<!doctype html><html lang="th"><head><meta charset="utf-8"/><title>บัญชีคุมวัสดุห้องสมุด</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
<style>body{font-family:'Sarabun',sans-serif;padding:15mm;font-size:13px;} h2{text-align:center;margin:0 0 12px;} table{width:100%;border-collapse:collapse;} th,td{border:1px solid #cbd5e1;padding:6px 8px;} th{background:#f1f5f9;}</style>
</head><body><h2>บัญชีคุมวัสดุสำนักงานห้องสมุด — ${escapeHtml(libName)}</h2>
<table><thead><tr><th>รหัส</th><th>รายการวัสดุ</th><th>หมวดหมู่</th><th style="text-align:right;">คงเหลือ</th><th>หน่วย</th><th style="text-align:right;">ราคา/หน่วย</th></tr></thead><tbody>
${store.supplies.map(s => `<tr><td>${escapeHtml(s.code)}</td><td>${escapeHtml(s.name)}</td><td>${escapeHtml(s.category)}</td><td style="text-align:right;font-weight:700;">${s.currentStock}</td><td>${escapeHtml(s.unit)}</td><td style="text-align:right;">${s.unitPrice.toLocaleString('th-TH')}</td></tr>`).join('')}
</tbody></table></body></html>`
        : `<!doctype html><html lang="th"><head><meta charset="utf-8"/><title>ทะเบียนครุภัณฑ์ห้องสมุด</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
<style>body{font-family:'Sarabun',sans-serif;padding:15mm;font-size:13px;} h2{text-align:center;margin:0 0 12px;} table{width:100%;border-collapse:collapse;} th,td{border:1px solid #cbd5e1;padding:6px 8px;} th{background:#f1f5f9;}</style>
</head><body><h2>ทะเบียนครุภัณฑ์ห้องสมุด — ${escapeHtml(libName)}</h2>
<table><thead><tr><th>รหัสครุภัณฑ์</th><th>ชื่อครุภัณฑ์</th><th>ยี่ห้อ/รุ่น</th><th>วันที่ได้มา</th><th style="text-align:right;">ราคา (บาท)</th><th>สถานที่ตั้ง</th><th>สภาพ</th></tr></thead><tbody>
${store.equipment.map(eq => `<tr><td>${escapeHtml(eq.assetCode)}</td><td>${escapeHtml(eq.name)}</td><td>${escapeHtml(eq.brandModel)}</td><td>${escapeHtml(eq.acquiredDate)}</td><td style="text-align:right;">${eq.price.toLocaleString('th-TH')}</td><td>${escapeHtml(eq.location)}</td><td>${escapeHtml(CONDITION_LABELS[eq.condition])}</td></tr>`).join('')}
</tbody></table></body></html>`;
    printHtmlViaIframe(html);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg">
            <Boxes className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            บัญชีคุมวัสดุสำนักงาน และทะเบียนครุภัณฑ์ห้องสมุด
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ตรวจนับสต็อกวัสดุสิ้นเปลือง (สติ๊กเกอร์บาร์โค้ด เทปซ่อม หมึกพิมพ์) พร้อมแจ้งเตือนใกล้หมด และทะเบียนคุมครุภัณฑ์ประจำห้องสมุด
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrintInventory}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Printer className="w-3.5 h-3.5" /> พิมพ์บัญชีคุม
          </button>
          <button
            type="button"
            onClick={() => (activeTab === 'supplies' ? setShowAddSupply(v => !v) : setShowAddEquip(v => !v))}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            <Plus className="w-4 h-4" />
            {activeTab === 'supplies' ? 'เพิ่มรายการวัสดุ' : 'ขึ้นทะเบียนครุภัณฑ์'}
          </button>
        </div>
      </div>

      {/* Tabs + KPI */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('supplies')}
            className={`px-4 py-1.5 text-xs font-semibold rounded-md ${
              activeTab === 'supplies' ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            วัสดุสำนักงาน ({store.supplies.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('equipment')}
            className={`px-4 py-1.5 text-xs font-semibold rounded-md ${
              activeTab === 'equipment' ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            ทะเบียนครุภัณฑ์ ({store.equipment.length})
          </button>
        </div>
        <div className="flex items-center gap-4 text-xs">
          {lowStockCount > 0 && (
            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
              <AlertTriangle className="w-3.5 h-3.5" /> วัสดุใกล้หมด {lowStockCount} รายการ
            </span>
          )}
          <span className="text-slate-500 tabular-nums">
            มูลค่าครุภัณฑ์รวม: <strong className="text-slate-900 dark:text-white">฿{totalEquipValue.toLocaleString('th-TH')}</strong>
          </span>
        </div>
      </div>

      {/* TAB 1: SUPPLIES */}
      {activeTab === 'supplies' && (
        <div className="space-y-4">
          {showAddSupply && (
            <form onSubmit={handleAddSupply} className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">รหัสวัสดุ</label>
                <input type="text" value={newSupply.code} onChange={e => setNewSupply({ ...newSupply, code: e.target.value })} placeholder="MAT-005" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ชื่อวัสดุ *</label>
                <input type="text" required value={newSupply.name} onChange={e => setNewSupply({ ...newSupply, name: e.target.value })} placeholder="เช่น กระดาษ A4, ปกใสห่อหนังสือ" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">คงเหลือ / จุดเตือน</label>
                <div className="flex gap-1.5">
                  <input type="number" min={0} value={newSupply.currentStock} onChange={e => setNewSupply({ ...newSupply, currentStock: Number(e.target.value) })} className="w-1/2 px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums" />
                  <input type="number" min={0} value={newSupply.minStock} onChange={e => setNewSupply({ ...newSupply, minStock: Number(e.target.value) })} className="w-1/2 px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">หน่วยนับ</label>
                <input type="text" value={newSupply.unit} onChange={e => setNewSupply({ ...newSupply, unit: e.target.value })} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white" />
              </div>
              <button type="submit" className="py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white">บันทึกวัสดุ</button>
            </form>
          )}

          {/* Receive / Issue Transaction Inline Panel */}
          {txTarget && (
            <form onSubmit={handleConfirmTx} className="bg-white dark:bg-slate-900 border-2 border-emerald-500/40 rounded-xl p-4 flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[200px]">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  {txTarget.type === 'in' ? 'รับวัสดุเข้าคลัง (+)' : 'เบิกจ่ายวัสดุ (-)'}: {txTarget.item.name}
                </div>
                <div className="text-[11px] text-slate-500">คงเหลือปัจจุบัน: {txTarget.item.currentStock} {txTarget.item.unit}</div>
              </div>
              <div className="w-28">
                <label className="block text-[11px] text-slate-500 mb-1">จำนวน ({txTarget.item.unit})</label>
                <input type="number" min={1} value={txQty} onChange={e => setTxQty(Math.max(1, Number(e.target.value) || 1))} className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums" />
              </div>
              <div className="w-56">
                <label className="block text-[11px] text-slate-500 mb-1">หมายเหตุ</label>
                <input type="text" value={txNote} onChange={e => setTxNote(e.target.value)} placeholder="เช่น เบิกใช้ซ่อมหนังสือ" className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white" />
              </div>
              <button type="submit" className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white">ยืนยัน</button>
              <button type="button" onClick={() => setTxTarget(null)} className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">ยกเลิก</button>
            </form>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3 font-semibold">รหัส</th>
                    <th className="px-4 py-3 font-semibold">รายการวัสดุ</th>
                    <th className="px-4 py-3 font-semibold">หมวดหมู่</th>
                    <th className="px-4 py-3 font-semibold text-right">คงเหลือ</th>
                    <th className="px-4 py-3 font-semibold text-right">จุดเตือน</th>
                    <th className="px-4 py-3 font-semibold text-right">เบิก / รับเข้า</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {store.supplies.map(s => {
                    const isLow = s.currentStock <= s.minStock;
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-3 font-mono font-semibold text-slate-600 dark:text-slate-300">{s.code}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                          {s.name}
                          {isLow && <span className="ml-2 text-[11px] font-bold text-amber-600">· ใกล้หมด</span>}
                        </td>
                        <td className="px-4 py-3 text-slate-500">{s.category}</td>
                        <td className={`px-4 py-3 text-right font-extrabold tabular-nums ${isLow ? 'text-amber-600' : 'text-emerald-600 dark:text-emerald-400'}`}>
                          {s.currentStock} {s.unit}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-500 tabular-nums">{s.minStock} {s.unit}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => { setTxTarget({ item: s, type: 'in' }); setTxQty(1); }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold hover:bg-emerald-100"
                            >
                              <ArrowDownCircle className="w-3.5 h-3.5" /> รับเข้า
                            </button>
                            <button
                              type="button"
                              onClick={() => { setTxTarget({ item: s, type: 'out' }); setTxQty(1); }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-semibold hover:bg-rose-100"
                            >
                              <ArrowUpCircle className="w-3.5 h-3.5" /> เบิกใช้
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

          {store.transactions.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
              <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300">ประวัติการรับ-เบิกวัสดุล่าสุด</h4>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-52 overflow-y-auto">
                {store.transactions.slice(0, 20).map(t => (
                  <div key={t.id} className="py-2 flex items-center justify-between text-xs">
                    <div>
                      <span className={`font-bold mr-2 ${t.type === 'in' ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {t.type === 'in' ? `+${t.quantity}` : `-${t.quantity}`} {t.unit}
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-white">{t.supplyName}</span>
                      {t.note && <span className="text-slate-500 ml-2">({t.note})</span>}
                    </div>
                    <span className="text-[11px] text-slate-400 tabular-nums">{t.date} · {t.person}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: EQUIPMENT ASSETS */}
      {activeTab === 'equipment' && (
        <div className="space-y-4">
          {showAddEquip && (
            <form onSubmit={handleAddEquipment} className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">ขึ้นทะเบียนครุภัณฑ์ห้องสมุดใหม่</h3>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input type="text" value={newEquip.assetCode} onChange={e => setNewEquip({ ...newEquip, assetCode: e.target.value })} placeholder="เลขครุภัณฑ์ (เว้นว่างสร้างอัตโนมัติ)" className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white" />
                <input type="text" required value={newEquip.name} onChange={e => setNewEquip({ ...newEquip, name: e.target.value })} placeholder="ชื่อครุภัณฑ์ *" className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white" />
                <input type="text" value={newEquip.brandModel} onChange={e => setNewEquip({ ...newEquip, brandModel: e.target.value })} placeholder="ยี่ห้อ / รุ่น" className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input type="date" value={newEquip.acquiredDate} onChange={e => setNewEquip({ ...newEquip, acquiredDate: e.target.value })} className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white" />
                <input type="number" min={0} value={newEquip.price} onChange={e => setNewEquip({ ...newEquip, price: Number(e.target.value) })} placeholder="ราคา (บาท)" className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums" />
                <input type="text" value={newEquip.location} onChange={e => setNewEquip({ ...newEquip, location: e.target.value })} placeholder="สถานที่ตั้ง" className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white" />
                <button type="submit" className="py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white">บันทึกครุภัณฑ์</button>
              </div>
            </form>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3 font-semibold">รหัสครุภัณฑ์</th>
                    <th className="px-4 py-3 font-semibold">รายการ / รุ่น</th>
                    <th className="px-4 py-3 font-semibold">วันที่ได้มา</th>
                    <th className="px-4 py-3 font-semibold text-right">ราคา (บาท)</th>
                    <th className="px-4 py-3 font-semibold">สถานที่ / ผู้ดูแล</th>
                    <th className="px-4 py-3 font-semibold">สภาพ</th>
                    <th className="px-4 py-3 font-semibold text-right">ลบ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {store.equipment.map(eq => (
                    <tr key={eq.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3 font-mono font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap">{eq.assetCode}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 dark:text-white">{eq.name}</div>
                        {eq.brandModel && <div className="text-[11px] text-slate-500">{eq.brandModel}</div>}
                      </td>
                      <td className="px-4 py-3 text-slate-500 tabular-nums whitespace-nowrap">{eq.acquiredDate}</td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900 dark:text-white tabular-nums">
                        ฿{eq.price.toLocaleString('th-TH')}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {eq.location} · <span className="text-slate-400">{eq.custodian}</span>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={eq.condition}
                          onChange={e =>
                            void persistStore({
                              ...store,
                              equipment: store.equipment.map(x =>
                                x.id === eq.id ? { ...x, condition: e.target.value as any } : x
                              ),
                            })
                          }
                          className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                        >
                          {Object.entries(CONDITION_LABELS).map(([k, lbl]) => (
                            <option key={k} value={k}>{lbl}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            void persistStore(
                              { ...store, equipment: store.equipment.filter(x => x.id !== eq.id) },
                              'ลบรายการครุภัณฑ์แล้ว'
                            )
                          }
                          className="text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

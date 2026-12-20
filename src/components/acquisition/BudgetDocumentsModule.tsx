import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  FolderOpen,
  Upload,
  Download,
  Eye,
  Plus,
  Search,
  Edit3,
  Trash2,
  X,
  Paperclip,
  Printer,
  Calendar,
  Filter
} from 'lucide-react';
import {
  BUDGET_DOCUMENT_CATEGORIES,
  BudgetDocumentCategory,
  BudgetDocumentItem,
  MAX_PROOF_FILE_SIZE_BYTES,
  formatThb,
  getTodayIsoDate,
  nextRunningNumber
} from '../../types/acquisitionFinance';
import { TablePagination, useTablePagination } from './TablePagination';
import {
  buildLibraryContactLine,
  buildPdfGoogleFontsLinks,
  computeDocumentFontMetrics,
  getLibraryDocumentSettings,
  resolvePdfFontStack
} from '../../utils/libraryDocumentSettings';
import {
  fetchSignedProofUrl,
  isProofStoragePath,
  prepareAcquisitionProofFile,
  resolveProofForPrint,
  uploadPreparedAcquisitionProof
} from '../../utils/acquisitionProofStorage';

interface BudgetDocumentsModuleProps {
  documents: BudgetDocumentItem[];
  activeFiscalYear: string;
  currentOperator: string;
  onAddDocument: (doc: BudgetDocumentItem) => void;
  onUpdateDocument: (doc: BudgetDocumentItem) => void;
  onDeleteDocument: (docId: string) => void;
  onNotify: (msg: string) => void;
}

const FISCAL_YEAR_OPTIONS = ['2566', '2567', '2568', '2569', '2570', '2571'];

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatThaiDateLong(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const months = [
    'มกราคม',
    'กุมภาพันธ์',
    'มีนาคม',
    'เมษายน',
    'พฤษภาคม',
    'มิถุนายน',
    'กรกฎาคม',
    'สิงหาคม',
    'กันยายน',
    'ตุลาคม',
    'พฤศจิกายน',
    'ธันวาคม'
  ];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear() + 543}`;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function printHtmlViaHiddenIframe(html: string) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1500);
    }
  }, 350);
}

export const BudgetDocumentsModule: React.FC<BudgetDocumentsModuleProps> = ({
  documents,
  activeFiscalYear,
  currentOperator,
  onAddDocument,
  onUpdateDocument,
  onDeleteDocument,
  onNotify
}) => {
  const [selectedFiscalYear, setSelectedFiscalYear] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | BudgetDocumentCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Add / Edit Modal
  const [showDocModal, setShowDocModal] = useState(false);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [formFiscalYear, setFormFiscalYear] = useState(activeFiscalYear || '2569');
  const [formCategory, setFormCategory] = useState<BudgetDocumentCategory>('budget_doc');
  const [formDocNo, setFormDocNo] = useState('');
  const [formDocDate, setFormDocDate] = useState(getTodayIsoDate());
  const [formTitle, setFormTitle] = useState('');
  const [formDepartment, setFormDepartment] = useState('งานห้องสมุดและสารสนเทศ');
  const [formRefNo, setFormRefNo] = useState('');
  const [formAmount, setFormAmount] = useState<string>('');
  const [formNotes, setFormNotes] = useState('');
  const [formFileName, setFormFileName] = useState<string>('');
  const [formFileMime, setFormFileMime] = useState<string>('');
  const [formFileDataUrl, setFormFileDataUrl] = useState<string>('');
  const [formFileSize, setFormFileSize] = useState<number>(0);

  // Preview Modal
  const [previewDoc, setPreviewDoc] = useState<BudgetDocumentItem | null>(null);
  const [resolvedPreviewUrl, setResolvedPreviewUrl] = useState<string>('');
  const [loadingPreviewUrl, setLoadingPreviewUrl] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const raw = String(previewDoc?.fileDataUrl || '').trim();
    if (!raw) {
      setResolvedPreviewUrl('');
      setLoadingPreviewUrl(false);
      return;
    }
    if (!isProofStoragePath(raw)) {
      const safeLegacy =
        raw.startsWith('data:image/') ||
        raw.startsWith('data:application/pdf') ||
        raw.startsWith('https://') ||
        raw.startsWith('http://') ||
        raw.startsWith('/api/')
          ? raw
          : '';
      setResolvedPreviewUrl(safeLegacy);
      setLoadingPreviewUrl(false);
      return;
    }
    setLoadingPreviewUrl(true);
    setResolvedPreviewUrl('');
    fetchSignedProofUrl(raw, currentOperator || 'staff', 120)
      .then((res) => {
        if (!cancelled) {
          setResolvedPreviewUrl(res?.url || '');
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setResolvedPreviewUrl('');
          onNotify(err?.message || 'ไม่สามารถเปิดไฟล์เอกสารจากคลังเก็บไฟล์ได้');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPreviewUrl(false);
      });
    return () => {
      cancelled = true;
    };
  }, [previewDoc, currentOperator, onNotify]);

  const fiscalYearList = useMemo(() => {
    const set = new Set<string>(FISCAL_YEAR_OPTIONS);
    if (activeFiscalYear) set.add(activeFiscalYear);
    for (const d of documents) {
      if (d.fiscalYear) set.add(d.fiscalYear);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [documents, activeFiscalYear]);

  const docsInFiscalYear = useMemo(() => {
    if (selectedFiscalYear === 'ALL') return documents;
    return documents.filter(d => d.fiscalYear === selectedFiscalYear);
  }, [documents, selectedFiscalYear]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: docsInFiscalYear.length };
    for (const cat of BUDGET_DOCUMENT_CATEGORIES) {
      counts[cat.id] = docsInFiscalYear.filter(d => d.category === cat.id).length;
    }
    return counts;
  }, [docsInFiscalYear]);

  const filteredDocuments = useMemo(() => {
    return docsInFiscalYear
      .filter(d => {
        if (selectedCategory !== 'ALL' && d.category !== selectedCategory) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          return (
            d.title.toLowerCase().includes(q) ||
            d.documentNo.toLowerCase().includes(q) ||
            (d.referenceNo || '').toLowerCase().includes(q) ||
            (d.department || '').toLowerCase().includes(q) ||
            (d.fileName || '').toLowerCase().includes(q) ||
            (d.notes || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => (b.documentDate || '').localeCompare(a.documentDate || ''));
  }, [docsInFiscalYear, selectedCategory, searchQuery]);

  const docsPagination = useTablePagination(filteredDocuments, 10);

  const getCategoryMeta = (catId: BudgetDocumentCategory) =>
    BUDGET_DOCUMENT_CATEGORIES.find(c => c.id === catId) || BUDGET_DOCUMENT_CATEGORIES[0];

  const openCreateModal = (presetCategory?: BudgetDocumentCategory) => {
    const targetCat = presetCategory || (selectedCategory !== 'ALL' ? selectedCategory : 'budget_doc');
    const fy = selectedFiscalYear !== 'ALL' ? selectedFiscalYear : activeFiscalYear || '2569';
    const catMeta = getCategoryMeta(targetCat);
    setEditingDocId(null);
    setFormFiscalYear(fy);
    setFormCategory(targetCat);
    setFormDocNo(
      nextRunningNumber(
        catMeta.prefix,
        documents.map(d => d.documentNo),
        fy
      )
    );
    setFormDocDate(getTodayIsoDate());
    setFormTitle('');
    setFormDepartment('งานห้องสมุดและสารสนเทศ');
    setFormRefNo('');
    setFormAmount('');
    setFormNotes('');
    setFormFileName('');
    setFormFileMime('');
    setFormFileDataUrl('');
    setFormFileSize(0);
    setShowDocModal(true);
  };

  const openEditModal = (doc: BudgetDocumentItem) => {
    setEditingDocId(doc.id);
    setFormFiscalYear(doc.fiscalYear);
    setFormCategory(doc.category);
    setFormDocNo(doc.documentNo);
    setFormDocDate(doc.documentDate);
    setFormTitle(doc.title);
    setFormDepartment(doc.department || '');
    setFormRefNo(doc.referenceNo || '');
    setFormAmount(doc.amount !== undefined && doc.amount !== null ? String(doc.amount) : '');
    setFormNotes(doc.notes || '');
    setFormFileName(doc.fileName || '');
    setFormFileMime(doc.fileMimeType || '');
    setFormFileDataUrl(doc.fileDataUrl || '');
    setFormFileSize(doc.fileSize || 0);
    setShowDocModal(true);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isSupportedProof = file.type === 'application/pdf' || file.type.startsWith('image/');
    if (isSupportedProof) {
      try {
        const prepared = await prepareAcquisitionProofFile(file, 'receipt');
        const uploaded = await uploadPreparedAcquisitionProof(prepared, currentOperator || 'staff');
        const storedPath = uploaded.storagePath || uploaded.dataUrl;
        const sizeBytes = uploaded.sizeBytes ?? prepared.compressedSizeBytes;
        setFormFileName(uploaded.fileName || prepared.fileName);
        setFormFileMime(uploaded.mimeType || prepared.mimeType);
        setFormFileDataUrl(storedPath);
        setFormFileSize(sizeBytes);
        onNotify(
          `อัปโหลดเอกสาร ${uploaded.fileName || file.name} (${Math.max(1, Math.round(sizeBytes / 1024))} KB) เรียบร้อยแล้ว`
        );
      } catch (err: any) {
        onNotify(err?.message || 'ไม่สามารถบีบอัดหรืออัปโหลดไฟล์เอกสารได้');
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
      return;
    }

    if (file.size > MAX_PROOF_FILE_SIZE_BYTES) {
      onNotify('ขนาดไฟล์เกิน 5 MB กรุณาย่อไฟล์หรือแปลงเป็น PDF/รูปภาพก่อนอัปโหลด');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setFormFileName(file.name);
      setFormFileMime(file.type || 'application/octet-stream');
      setFormFileDataUrl(String(reader.result || ''));
      setFormFileSize(file.size);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveDocument = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formDocNo.trim()) {
      onNotify('กรุณากรอกเลขที่เอกสารและชื่อเรื่องเอกสาร');
      return;
    }
    const parsedAmt = formAmount.trim() !== '' ? Number(formAmount) : undefined;
    const payload: BudgetDocumentItem = {
      id: editingDocId || `bdoc_${Date.now()}`,
      fiscalYear: formFiscalYear,
      category: formCategory,
      documentNo: formDocNo.trim(),
      documentDate: formDocDate,
      title: formTitle.trim(),
      department: formDepartment.trim() || undefined,
      referenceNo: formRefNo.trim() || undefined,
      amount: parsedAmt !== undefined && !Number.isNaN(parsedAmt) ? parsedAmt : undefined,
      notes: formNotes.trim() || undefined,
      fileName: formFileName || undefined,
      fileMimeType: formFileMime || undefined,
      fileDataUrl: formFileDataUrl || undefined,
      fileSize: formFileSize || undefined,
      uploadedBy: currentOperator,
      uploadedAt: new Date().toISOString()
    };

    if (editingDocId) {
      onUpdateDocument(payload);
      onNotify(`แก้ไขเอกสาร ${payload.documentNo} เรียบร้อยแล้ว`);
    } else {
      onAddDocument(payload);
      onNotify(`จัดเก็บเอกสาร ${payload.documentNo} เข้าสารบรรณงบประมาณเรียบร้อยแล้ว`);
    }
    setShowDocModal(false);
  };

  const handleDownloadAttachment = async (doc: BudgetDocumentItem) => {
    if (!doc.fileDataUrl) {
      onNotify('รายการนี้ยังไม่มีไฟล์แนบ สามารถพิมพ์ใบสรุป PDF แทนได้');
      return;
    }
    let downloadHref = doc.fileDataUrl;
    if (isProofStoragePath(doc.fileDataUrl)) {
      try {
        const signed = await fetchSignedProofUrl(doc.fileDataUrl, currentOperator || 'staff', 120);
        downloadHref = signed.url;
      } catch (err: any) {
        onNotify(err?.message || 'ไม่สามารถสร้างลิงก์ดาวน์โหลดไฟล์แนบได้');
        return;
      }
    }
    const a = document.createElement('a');
    a.href = downloadHref;
    a.download = doc.fileName || `${doc.documentNo}.pdf`;
    if (isProofStoragePath(doc.fileDataUrl)) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onNotify(`ดาวน์โหลดไฟล์ ${doc.fileName || doc.documentNo} เรียบร้อยแล้ว`);
  };

  const handlePrintPdfCover = async (doc: BudgetDocumentItem) => {
    const catMeta = getCategoryMeta(doc.category);
    const libCfg = getLibraryDocumentSettings();
    const fontStack = resolvePdfFontStack(libCfg.pdfFontFamily);
    const fm = computeDocumentFontMetrics(libCfg.pdfFontSize);
    const contactLine = buildLibraryContactLine(libCfg, { includeEnglishName: true });

    const isImageAttachment = Boolean(doc.fileDataUrl && doc.fileMimeType?.startsWith('image/'));
    let printableImageUrl = '';
    if (isImageAttachment && doc.fileDataUrl) {
      try {
        printableImageUrl = await resolveProofForPrint(doc.fileDataUrl, currentOperator || 'staff');
      } catch {
        printableImageUrl = '';
      }
    }
    const html = `<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(doc.documentNo)} - ${escapeHtml(doc.title)}</title>
${buildPdfGoogleFontsLinks()}
<style>
  @page { size: A4 portrait; margin: 16mm; }
  body { font-family: ${fontStack}; color: #0f172a; margin: 0; font-size: ${fm.bodyPx}px; line-height: 1.5; }
  .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 18px; }
  .header img { height: 54px; margin-bottom: 6px; object-fit: contain; }
  .header .inst { font-size: ${fm.institutionPx}px; font-weight: 700; margin: 2px 0; color: #0f172a; }
  .header .lib { font-size: ${fm.libraryPx}px; font-weight: 600; margin: 2px 0; color: #1d4ed8; }
  .header p { margin: 2px 0; font-size: ${fm.subPx}px; color: #334155; }
  .header h1 { font-size: ${Number((18.5 * fm.scale).toFixed(1))}px; margin: 8px 0 2px; color: #0f172a; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: ${fm.bodyPx}px; }
  th, td { border: 1px solid #334155; padding: 8px 12px; text-align: left; vertical-align: top; }
  th { width: 30%; background: #f1f5f9; font-weight: 700; }
  .preview-img { margin-top: 18px; text-align: center; }
  .preview-img img { max-width: 100%; max-height: 460px; border: 1px solid #cbd5e1; }
  .footer { margin-top: 32px; display: flex; justify-content: space-between; font-size: ${fm.reportBodyPx}px; }
</style>
</head>
<body>
  <div class="header">
    ${libCfg.headerLogoUrl ? `<img src="${escapeHtml(libCfg.headerLogoUrl)}" alt="logo" />` : ''}
    <div class="inst">${escapeHtml(libCfg.institutionName)}</div>
    <div class="lib">${escapeHtml(libCfg.libraryDisplayLine)}</div>
    ${libCfg.address ? `<p>${escapeHtml(libCfg.address)}</p>` : ''}
    ${contactLine ? `<p>${escapeHtml(contactLine)}</p>` : ''}
    <h1>ใบสรุปสารบรรณเอกสารงบประมาณ (${escapeHtml(catMeta.label)})</h1>
  </div>
  <table>
    <tr><th>เลขที่เอกสาร</th><td>${escapeHtml(doc.documentNo)}</td></tr>
    <tr><th>ประเภทเอกสาร</th><td>${escapeHtml(catMeta.label)}</td></tr>
    <tr><th>ปีงบประมาณ</th><td>พ.ศ. ${escapeHtml(doc.fiscalYear)}</td></tr>
    <tr><th>ลงวันที่เอกสาร</th><td>${escapeHtml(formatThaiDateLong(doc.documentDate))}</td></tr>
    <tr><th>ชื่อเรื่อง / รายละเอียด</th><td>${escapeHtml(doc.title)}</td></tr>
    <tr><th>หน่วยงาน / ฝ่ายที่เกี่ยวข้อง</th><td>${escapeHtml(doc.department || '-')}</td></tr>
    <tr><th>เลขที่อ้างอิง / PO / ใบเสร็จ</th><td>${escapeHtml(doc.referenceNo || '-')}</td></tr>
    <tr><th>จำนวนเงิน (บาท)</th><td>${doc.amount !== undefined ? `${formatThb(doc.amount)} บาท` : '-'}</td></tr>
    <tr><th>ไฟล์แนบต้นฉบับ</th><td>${escapeHtml(doc.fileName || 'ไม่มีไฟล์แนบ')}</td></tr>
    <tr><th>หมายเหตุ</th><td>${escapeHtml(doc.notes || '-')}</td></tr>
    <tr><th>ผู้บันทึกเข้าระบบ</th><td>${escapeHtml(doc.uploadedBy)}</td></tr>
  </table>
  ${isImageAttachment && printableImageUrl ? `<div class="preview-img"><img src="${escapeHtml(printableImageUrl)}" alt="attachment" /></div>` : ''}
  <div class="footer">
    <div>วันที่พิมพ์เอกสาร: ${escapeHtml(formatThaiDateLong(getTodayIsoDate()))}</div>
    <div>ลงชื่อผู้ตรวจสอบ ...........................................................</div>
  </div>
</body>
</html>`;
    printHtmlViaHiddenIframe(html);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            เอกสารและสารบรรณงบประมาณ
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            จัดเก็บ ค้นหาตามปีงบประมาณ และดาวน์โหลดเอกสาร PDF / ไฟล์แนบด้านงบประมาณ จัดซื้อจัดหา และรายงานโครงการ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg px-3 py-1.5 text-xs">
            <Calendar className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span className="font-semibold text-slate-600 dark:text-slate-300">ปีงบประมาณ:</span>
            <select
              value={selectedFiscalYear}
              onChange={e => setSelectedFiscalYear(e.target.value)}
              className="font-mono font-bold text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none cursor-pointer"
            >
              <option value="ALL">ทั้งหมดทุกปี</option>
              {fiscalYearList.map(fy => (
                <option key={fy} value={fy}>
                  ปีงบฯ {fy}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>เพิ่ม / จัดเก็บเอกสาร</span>
          </button>
        </div>
      </div>

      {/* Category Filter Strip (6 Required Document Categories + All) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5">
        <button
          type="button"
          onClick={() => setSelectedCategory('ALL')}
          className={`p-3 rounded-xl border text-left transition cursor-pointer ${
            selectedCategory === 'ALL'
              ? 'bg-slate-900 dark:bg-slate-700 border-slate-900 text-white shadow-xs'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
          }`}
        >
          <div className="text-[11px] font-semibold opacity-80">ทั้งหมด</div>
          <div className="text-xl font-black font-mono tabular-nums mt-1">{categoryCounts.ALL || 0}</div>
        </button>

        {BUDGET_DOCUMENT_CATEGORIES.map(cat => {
          const active = selectedCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                active
                  ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-amber-50/50 dark:hover:bg-amber-950/40 hover:border-amber-300 dark:hover:border-amber-700/80'
              }`}
            >
              <div className="text-[11px] font-semibold line-clamp-1">{cat.label}</div>
              <div className="text-xl font-black font-mono tabular-nums mt-1">{categoryCounts[cat.id] || 0}</div>
            </button>
          );
        })}
      </div>

      {/* Search & Quick Upload Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="ค้นหาเลขที่เอกสาร, ชื่อเรื่อง, เลขที่ PO/ใบเสร็จ, ชื่อไฟล์..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white dark:focus:bg-slate-900"
          />
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Filter className="w-3.5 h-3.5" />
          <span>
            แสดง <strong className="text-slate-900 dark:text-slate-100">{filteredDocuments.length}</strong> จาก {documents.length} เอกสาร
          </span>
        </div>
      </div>

      {/* Documents Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
        {filteredDocuments.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <FolderOpen className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-sm font-semibold text-slate-600 dark:text-slate-300">
              ยังไม่มีเอกสารสารบรรณงบประมาณในเงื่อนไขที่เลือก
            </div>
            <p className="text-xs text-slate-400">
              คลิกปุ่ม "เพิ่ม / จัดเก็บเอกสาร" เพื่ออัปโหลดไฟล์ PDF หรือภาพสแกนเอกสารงบประมาณ หนังสือขออนุมัติ ใบสำคัญรับเงิน ใบเสร็จรับเงิน และรายงานโครงการ
            </p>
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>เพิ่มเอกสารรายการแรก</span>
            </button>
          </div>
        ) : (
          <>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-500 dark:text-slate-400 font-semibold">
                  <th className="py-3 px-4">ปีงบฯ / ลงวันที่</th>
                  <th className="py-3 px-4">เลขที่เอกสาร</th>
                  <th className="py-3 px-4">หมวดเอกสาร</th>
                  <th className="py-3 px-4">ชื่อเรื่อง / รายละเอียด</th>
                  <th className="py-3 px-4 text-right">วงเงิน / ยอดเงิน (฿)</th>
                  <th className="py-3 px-4">ไฟล์แนบ PDF / หลักฐาน</th>
                  <th className="py-3 px-4 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {docsPagination.paginatedItems.map(doc => {
                  const catMeta = getCategoryMeta(doc.category);
                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-bold text-amber-700 dark:text-amber-300">ปี {doc.fiscalYear}</div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{doc.documentDate}</div>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                        <div>{doc.documentNo}</div>
                        {doc.referenceNo && (
                          <div className="text-[11px] font-normal text-slate-400">อ้างอิง: {doc.referenceNo}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="inline-block px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-[11px]">
                          {catMeta.label}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{doc.title}</div>
                        {doc.department && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{doc.department}</div>
                        )}
                        {doc.notes && (
                          <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">{doc.notes}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-800 dark:text-slate-100 tabular-nums whitespace-nowrap">
                        {doc.amount !== undefined ? formatThb(doc.amount) : '-'}
                      </td>
                      <td className="py-3 px-4">
                        {doc.fileDataUrl ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewDoc(doc)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 font-semibold cursor-pointer max-w-[170px]"
                              title={doc.fileName}
                            >
                              <Paperclip className="w-3 h-3 shrink-0" />
                              <span className="truncate">{doc.fileName || 'ไฟล์แนบ'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadAttachment(doc)}
                              className="p-1.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/45 text-emerald-700 dark:text-emerald-300 cursor-pointer"
                              title="ดาวน์โหลดไฟล์แนบ"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400 text-[11px]">ไม่มีไฟล์แนบ</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handlePrintPdfCover(doc)}
                            className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold inline-flex items-center gap-1 cursor-pointer"
                            title="พิมพ์ / บันทึกเป็น PDF"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(doc)}
                            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="แก้ไขเอกสาร"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteDocument(doc.id);
                              onNotify(`ลบเอกสาร ${doc.documentNo} เรียบร้อยแล้ว`);
                            }}
                            className="p-1.5 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            title="ลบเอกสาร"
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
          <TablePagination
            totalItems={docsPagination.totalItems}
            currentPage={docsPagination.currentPage}
            pageSize={docsPagination.pageSize}
            onPageChange={docsPagination.setCurrentPage}
            onPageSizeChange={docsPagination.setPageSize}
            itemLabel="เอกสาร"
          />
          </>
        )}
      </div>

      {/* Add / Edit Budget Document Modal */}
      {showDocModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {editingDocId ? 'แก้ไขเอกสารสารบรรณงบประมาณ' : 'เพิ่ม / จัดเก็บเอกสารสารบรรณงบประมาณ'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowDocModal(false)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDocument} className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ปีงบประมาณ *</label>
                  <select
                    value={formFiscalYear}
                    onChange={e => setFormFiscalYear(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100 font-mono"
                  >
                    {fiscalYearList.map(fy => (
                      <option key={fy} value={fy}>ปีงบประมาณ {fy}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">หมวดเอกสาร *</label>
                  <select
                    value={formCategory}
                    onChange={e => {
                      const nextCat = e.target.value as BudgetDocumentCategory;
                      setFormCategory(nextCat);
                      if (!editingDocId) {
                        const meta = getCategoryMeta(nextCat);
                        setFormDocNo(nextRunningNumber(meta.prefix, documents.map(d => d.documentNo), formFiscalYear));
                      }
                    }}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    {BUDGET_DOCUMENT_CATEGORIES.map(c => (
                      <option key={c.id} value={c.id}>{c.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ลงวันที่เอกสาร *</label>
                  <input
                    type="date"
                    value={formDocDate}
                    onChange={e => setFormDocDate(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">เลขที่เอกสาร *</label>
                  <input
                    type="text"
                    value={formDocNo}
                    onChange={e => setFormDocNo(e.target.value)}
                    required
                    placeholder="เช่น DOC-2569-001"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">เลขที่อ้างอิง / PO / ใบเสร็จ</label>
                  <input
                    type="text"
                    value={formRefNo}
                    onChange={e => setFormRefNo(e.target.value)}
                    placeholder="เช่น PO-2569-001 หรือ INV-102"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ชื่อเรื่อง / รายละเอียดเอกสาร *</label>
                <input
                  type="text"
                  value={formTitle}
                  onChange={e => setFormTitle(e.target.value)}
                  required
                  placeholder="ระบุชื่อเรื่องเอกสารงบประมาณ หนังสือขออนุมัติ หรือรายงานโครงการ..."
                  className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">หน่วยงาน / ฝ่ายที่เกี่ยวข้อง</label>
                  <input
                    type="text"
                    value={formDepartment}
                    onChange={e => setFormDepartment(e.target.value)}
                    placeholder="งานห้องสมุดและสารสนเทศ"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วงเงิน / จำนวนเงิน (บาท)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formAmount}
                    onChange={e => setFormAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100 font-mono text-right"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">หมายเหตุเพิ่มเติม</label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={e => setFormNotes(e.target.value)}
                  placeholder="รายละเอียดเพิ่มเติมหรือสถานะการอนุมัติ..."
                  className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>

              {/* File Upload */}
              <div className="p-3.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/60 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Paperclip className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span>แนบไฟล์เอกสาร PDF / ภาพสแกน (ไม่เกิน 5 MB)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>เลือกไฟล์</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,image/*,.doc,.docx,.xls,.xlsx"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>
                {formFileName ? (
                  <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
                    <div className="truncate text-slate-800 dark:text-slate-100 font-medium">
                      {formFileName}{' '}
                      {formFileSize > 0 && (
                        <span className="text-slate-400 font-mono">({formatFileSize(formFileSize)})</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFormFileName('');
                        setFormFileMime('');
                        setFormFileDataUrl('');
                        setFormFileSize(0);
                      }}
                      className="text-rose-600 dark:text-rose-400 hover:underline font-semibold shrink-0 cursor-pointer"
                    >
                      ลบไฟล์
                    </button>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    รองรับไฟล์ PDF, รูปภาพ (JPG/PNG) และเอกสารสำนักงาน
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700/80">
                <button
                  type="button"
                  onClick={() => setShowDocModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white font-bold cursor-pointer"
                >
                  {editingDocId ? 'บันทึกการแก้ไข' : 'จัดเก็บเอกสาร'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Preview Attachment Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {previewDoc.documentNo} — {previewDoc.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {previewDoc.fileName}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownloadAttachment(previewDoc)}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>ดาวน์โหลด</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-4 flex-1 overflow-auto bg-slate-100 dark:bg-slate-800 flex items-center justify-center min-h-[380px]">
              {loadingPreviewUrl ? (
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  กำลังโหลดไฟล์เอกสารอย่างปลอดภัย...
                </div>
              ) : resolvedPreviewUrl && previewDoc.fileMimeType === 'application/pdf' ? (
                <iframe
                  src={resolvedPreviewUrl}
                  title={previewDoc.fileName || previewDoc.title}
                  className="w-full h-[68vh] rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white"
                />
              ) : resolvedPreviewUrl && previewDoc.fileMimeType?.startsWith('image/') ? (
                <img
                  src={resolvedPreviewUrl}
                  alt={previewDoc.title}
                  className="max-w-full max-h-[68vh] rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white shadow-sm"
                />
              ) : (
                <div className="text-center space-y-3 p-8">
                  <Eye className="w-10 h-10 text-slate-400 mx-auto" />
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    ไม่สามารถแสดงตัวอย่างไฟล์ประเภทนี้ในเบราว์เซอร์ได้โดยตรง
                  </p>
                  <button
                    type="button"
                    onClick={() => handleDownloadAttachment(previewDoc)}
                    className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>ดาวน์โหลด {previewDoc.fileName}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
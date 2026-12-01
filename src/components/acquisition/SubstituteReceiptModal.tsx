import React, { useEffect, useState } from 'react';
import { Plus, Printer, Trash2, X, FileText, Pencil, Upload, Image as ImageIcon } from 'lucide-react';
import {
  DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  ProcurementMasterSettings,
  PurchaseOrder,
  SubstituteReceipt,
  SubstituteReceiptItem,
  formatThb,
  getTodayIsoDate,
  nextRunningNumber
} from '../../types/acquisitionFinance';
import { numberToThaiBahtText } from './billingNoticePrint';
import {
  buildSubstituteReceiptPrintHtml,
  triggerProcurementIframePrint
} from '../../utils/procurementDocumentPrint';
import { getLibraryDocumentSettings } from '../../utils/libraryDocumentSettings';

interface SubstituteReceiptEditorModalProps {
  open: boolean;
  fiscalYear: string;
  currentOperator: string;
  existingReceipts: SubstituteReceipt[];
  purchaseOrders: PurchaseOrder[];
  masterSettings?: ProcurementMasterSettings;
  editingReceipt?: SubstituteReceipt | null;
  preselectedPo?: PurchaseOrder | null;
  onClose: () => void;
  onSave: (receipt: SubstituteReceipt, openPreviewAfterSave: boolean) => void;
}

const DEFAULT_REASON = 'ออกบิลเงินสด / ใบเสร็จรับเงินเพื่อใช้เป็นหลักฐานประกอบการเบิกจ่าย';

export const SubstituteReceiptEditorModal: React.FC<SubstituteReceiptEditorModalProps> = ({
  open,
  fiscalYear,
  currentOperator,
  existingReceipts,
  purchaseOrders,
  masterSettings = DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  editingReceipt,
  preselectedPo,
  onClose,
  onSave
}) => {
  const [linkedPoId, setLinkedPoId] = useState<string>('');
  const [receiptNo, setReceiptNo] = useState('');
  const [receiptDate, setReceiptDate] = useState(getTodayIsoDate());
  const [vendorLogoDataUrl, setVendorLogoDataUrl] = useState<string>('');
  const [vendorHeaderName, setVendorHeaderName] = useState('');
  const [vendorHeaderAddress, setVendorHeaderAddress] = useState('');
  const [vendorHeaderContact, setVendorHeaderContact] = useState('');
  const [payeeName, setPayeeName] = useState('');
  const [payeeIdCard, setPayeeIdCard] = useState('');
  const [payeeAddress, setPayeeAddress] = useState('');
  const [payeePhone, setPayeePhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [payerName, setPayerName] = useState(currentOperator);
  const [approverName, setApproverName] = useState('');
  const [reason, setReason] = useState(DEFAULT_REASON);
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<SubstituteReceiptItem[]>([]);

  useEffect(() => {
    if (!open) return;
    if (editingReceipt) {
      setLinkedPoId(editingReceipt.poId || '');
      setReceiptNo(editingReceipt.receiptNo);
      setReceiptDate(editingReceipt.receiptDate);
      setVendorLogoDataUrl(editingReceipt.vendorLogoDataUrl || '');
      setVendorHeaderName(editingReceipt.vendorHeaderName || editingReceipt.payeeName || '');
      setVendorHeaderAddress(editingReceipt.vendorHeaderAddress || editingReceipt.payeeAddress || '');
      setVendorHeaderContact(editingReceipt.vendorHeaderContact || editingReceipt.payeePhone || '');
      setPayeeName(editingReceipt.payeeName);
      setPayeeIdCard(editingReceipt.payeeIdCard || '');
      setPayeeAddress(editingReceipt.payeeAddress || '');
      setPayeePhone(editingReceipt.payeePhone || '');
      setPaymentMethod(editingReceipt.paymentMethod || 'cash');
      setPayerName(editingReceipt.payerName || currentOperator);
      setApproverName(editingReceipt.approverName || '');
      setReason(editingReceipt.reason || '');
      setNotes(editingReceipt.notes || '');
      setItems(
        editingReceipt.items.length > 0
          ? editingReceipt.items.map(it => ({ ...it }))
          : [{ id: `sri_${Date.now()}`, description: '', quantity: 1, unit: 'เล่ม', unitPrice: 0, amount: 0 }]
      );
      return;
    }

    const nextNo = nextRunningNumber(
      'SR',
      existingReceipts.map(r => r.receiptNo),
      fiscalYear
    );
    setReceiptNo(nextNo);
    setReceiptDate(getTodayIsoDate());
    setVendorLogoDataUrl('');
    setPaymentMethod(
      masterSettings.paymentMethods.find(m => m.code === 'cash')?.code ||
        masterSettings.paymentMethods[0]?.code ||
        'cash'
    );
    setPayerName(currentOperator);
    setApproverName('');
    setReason('');
    setNotes('');

    if (preselectedPo) {
      setLinkedPoId(preselectedPo.id);
      setVendorHeaderName(preselectedPo.vendorName);
      setVendorHeaderAddress('');
      setVendorHeaderContact(preselectedPo.vendorContact || '');
      setPayeeName(preselectedPo.vendorName);
      setPayeeIdCard('');
      setPayeeAddress('');
      setPayeePhone(preselectedPo.vendorContact || '');
      setItems(
        preselectedPo.items.map((it, idx) => ({
          id: `sri_${Date.now()}_${idx}`,
          description: it.title + (it.isbn ? ` (ISBN: ${it.isbn})` : ''),
          quantity: it.quantity,
          unit: 'เล่ม',
          unitPrice: Number((it.lineTotal / Math.max(1, it.quantity)).toFixed(2)),
          amount: it.lineTotal
        }))
      );
    } else {
      setLinkedPoId('');
      setVendorHeaderName('');
      setVendorHeaderAddress('');
      setVendorHeaderContact('');
      setPayeeName('');
      setPayeeIdCard('');
      setPayeeAddress('');
      setPayeePhone('');
      setItems([
        { id: `sri_${Date.now()}`, description: '', quantity: 1, unit: 'เล่ม', unitPrice: 0, amount: 0 }
      ]);
    }
  }, [open, editingReceipt, preselectedPo, existingReceipts, fiscalYear, currentOperator, masterSettings.paymentMethods]);

  if (!open) return null;

  const handleSelectPo = (poId: string) => {
    setLinkedPoId(poId);
    const po = purchaseOrders.find(p => p.id === poId);
    if (!po) return;
    setVendorHeaderName(po.vendorName);
    if (po.vendorContact) setVendorHeaderContact(po.vendorContact);
    setPayeeName(po.vendorName);
    if (po.vendorContact && !payeePhone) setPayeePhone(po.vendorContact);
    setItems(
      po.items.map((it, idx) => ({
        id: `sri_${Date.now()}_${idx}`,
        description: it.title + (it.isbn ? ` (ISBN: ${it.isbn})` : ''),
        quantity: it.quantity,
        unit: 'เล่ม',
        unitPrice: Number((it.lineTotal / Math.max(1, it.quantity)).toFixed(2)),
        amount: it.lineTotal
      }))
    );
  };

  const handleUploadLogo = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return;
    if (file.size > 3 * 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      setVendorLogoDataUrl(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  };

  const recalcRow = (row: SubstituteReceiptItem): SubstituteReceiptItem => {
    const qty = Math.max(1, Number(row.quantity || 1));
    const unitPrice = Math.max(0, Number(row.unitPrice || 0));
    return {
      ...row,
      quantity: qty,
      unitPrice,
      amount: Number((qty * unitPrice).toFixed(2))
    };
  };

  const totalAmount = Number(items.reduce((s, i) => s + Number(i.amount || 0), 0).toFixed(2));
  const docSettings = getLibraryDocumentSettings();

  const submitForm = (openPreview: boolean) => {
    const validItems = items
      .filter(i => i.description.trim() !== '')
      .map(recalcRow);
    const resolvedPayee = payeeName.trim() || vendorHeaderName.trim();
    if (!resolvedPayee || validItems.length === 0) return;

    const chosenPo = purchaseOrders.find(p => p.id === linkedPoId);
    const methodLabel =
      masterSettings.paymentMethods.find(m => m.code === paymentMethod)?.label ||
      (paymentMethod === 'cash' ? 'เงินสด' : paymentMethod === 'bank_transfer' ? 'โอนเงินผ่านธนาคาร' : paymentMethod);

    const payload: SubstituteReceipt = {
      id: editingReceipt?.id || `sr_${Date.now()}`,
      receiptNo: receiptNo.trim() || nextRunningNumber('SR', existingReceipts.map(r => r.receiptNo), fiscalYear),
      fiscalYear: editingReceipt?.fiscalYear || chosenPo?.fiscalYear || fiscalYear,
      poId: chosenPo?.id || editingReceipt?.poId,
      poNumber: chosenPo?.poNumber || editingReceipt?.poNumber,
      paymentVoucherId: editingReceipt?.paymentVoucherId,
      paymentVoucherNo: editingReceipt?.paymentVoucherNo,
      receiptDate,
      vendorLogoDataUrl: vendorLogoDataUrl || undefined,
      vendorHeaderName: vendorHeaderName.trim() || resolvedPayee,
      vendorHeaderAddress: vendorHeaderAddress.trim() || payeeAddress.trim() || undefined,
      vendorHeaderContact: vendorHeaderContact.trim() || payeePhone.trim() || undefined,
      payeeName: resolvedPayee,
      payeeIdCard: payeeIdCard.trim(),
      payeeAddress: payeeAddress.trim() || vendorHeaderAddress.trim(),
      payeePhone: payeePhone.trim() || undefined,
      paymentMethod,
      paymentMethodLabel: methodLabel,
      items: validItems,
      totalAmount: Number(validItems.reduce((s, i) => s + i.amount, 0).toFixed(2)),
      reason: reason.trim(),
      payerName: payerName.trim() || currentOperator,
      approverName: approverName.trim() || undefined,
      notes: notes.trim() || undefined,
      createdAt: editingReceipt?.createdAt || new Date().toISOString()
    };

    onSave(payload, openPreview);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-3xl w-full max-h-[92vh] overflow-y-auto shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between sticky top-0 bg-white dark:bg-slate-900 z-10">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {editingReceipt
                ? `แก้ไขบิลเงินสด / ใบเสร็จรับเงิน (${editingReceipt.receiptNo})`
                : 'สร้างบิลเงินสด / ใบเสร็จรับเงิน (กรณีร้านค้าไม่มีใบเสร็จ)'}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              กำหนดโลโก้ ชื่อ ที่อยู่ และช่องทางการติดต่อร้านค้าส่วนหัวกระดาษได้เอง · ฟอนต์ระบบ: {docSettings.pdfFontFamily} {docSettings.pdfFontSize} pt
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitForm(true);
          }}
          className="p-6 space-y-5 text-xs"
        >
          {/* Row 1: Link PO, Doc No, Date */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                อ้างอิงใบสั่งซื้อ (PO)
              </label>
              <select
                value={linkedPoId}
                onChange={(e) => handleSelectPo(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
              >
                <option value="">-- ไม่อ้างอิงใบสั่งซื้อ --</option>
                {purchaseOrders
                  .filter(p => p.status !== 'cancelled')
                  .map(p => (
                    <option key={p.id} value={p.id}>
                      {p.poNumber} · {p.vendorName} (฿{formatThb(p.netTotal)})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                เลขที่เอกสาร *
              </label>
              <input
                type="text"
                required
                value={receiptNo}
                onChange={(e) => setReceiptNo(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                วันที่เอกสาร *
              </label>
              <input
                type="date"
                required
                value={receiptDate}
                onChange={(e) => setReceiptDate(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
              />
            </div>
          </div>

          {/* Row 2: Custom Vendor Document Header (Logo, Name, Address, Contact) */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-3">
            <div className="font-bold text-slate-800 dark:text-slate-100">
              หัวกระดาษบิลเงินสด / ใบเสร็จรับเงิน (โลโก้ ชื่อ ที่อยู่ ช่องทางการติดต่อร้านค้า)
            </div>
            <div className="flex flex-col sm:flex-row gap-4 items-start">
              {/* Shop Logo Upload */}
              <div className="shrink-0 flex flex-col items-center gap-1.5">
                <div className="w-20 h-20 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden">
                  {vendorLogoDataUrl ? (
                    <img src={vendorLogoDataUrl} alt="Shop Logo" className="w-full h-full object-contain p-1" />
                  ) : (
                    <ImageIcon className="w-6 h-6 text-slate-300 dark:text-slate-600" />
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer">
                    <Upload className="w-3 h-3" /> โลโก้
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      onChange={(e) => handleUploadLogo(e.target.files?.[0])}
                      className="hidden"
                    />
                  </label>
                  {vendorLogoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setVendorLogoDataUrl('')}
                      className="px-1.5 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      ลบ
                    </button>
                  )}
                </div>
              </div>

              {/* Shop Header Text Fields */}
              <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    ชื่อร้านค้า / บริษัทส่วนหัวกระดาษ *
                  </label>
                  <input
                    type="text"
                    required
                    value={vendorHeaderName}
                    onChange={(e) => {
                      setVendorHeaderName(e.target.value);
                      if (!payeeName || payeeName === vendorHeaderName) {
                        setPayeeName(e.target.value);
                      }
                    }}
                    placeholder="เช่น ร้านหนังสืออิบรอฮีมบุ๊คสโตร์"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-semibold"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    ที่อยู่ร้านค้าส่วนหัวกระดาษ
                  </label>
                  <input
                    type="text"
                    value={vendorHeaderAddress}
                    onChange={(e) => {
                      setVendorHeaderAddress(e.target.value);
                      if (!payeeAddress || payeeAddress === vendorHeaderAddress) {
                        setPayeeAddress(e.target.value);
                      }
                    }}
                    placeholder="บ้านเลขที่ ถนน ตำบล อำเภอ จังหวัด รหัสไปรษณีย์"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    ช่องทางการติดต่อร้านค้า (โทร. / LINE / อีเมล / เลขผู้เสียภาษี)
                  </label>
                  <input
                    type="text"
                    value={vendorHeaderContact}
                    onChange={(e) => setVendorHeaderContact(e.target.value)}
                    placeholder="เช่น โทร. 081-234-5678 · LINE: @bookshop · เลขผู้เสียภาษี 0105560001234"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Row 3: Payee Details */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-3">
            <div className="font-bold text-slate-800 dark:text-slate-100">ข้อมูลผู้รับเงิน / ผู้ขาย</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  ชื่อ-สกุลผู้รับเงิน / ร้านค้า *
                </label>
                <input
                  type="text"
                  required
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  placeholder="เช่น นายสมชาย ใจดี"
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  เลขประจำตัวประชาชน / เลขผู้เสียภาษี
                </label>
                <input
                  type="text"
                  value={payeeIdCard}
                  onChange={(e) => setPayeeIdCard(e.target.value)}
                  placeholder="เช่น 1-9401-00123-45-6"
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                />
              </div>
              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    ที่อยู่ผู้รับเงิน / ร้านค้า
                  </label>
                  <input
                    type="text"
                    value={payeeAddress}
                    onChange={(e) => setPayeeAddress(e.target.value)}
                    placeholder="บ้านเลขที่ ถนน ตำบล อำเภอ จังหวัด รหัสไปรษณีย์"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    เบอร์โทรศัพท์ติดต่อ
                  </label>
                  <input
                    type="text"
                    value={payeePhone}
                    onChange={(e) => setPayeePhone(e.target.value)}
                    placeholder="08x-xxx-xxxx"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Row 4: Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 dark:text-slate-100">รายการสินค้า / ทรัพยากร</span>
              <button
                type="button"
                onClick={() =>
                  setItems(prev => [
                    ...prev,
                    { id: `sri_${Date.now()}`, description: '', quantity: 1, unit: 'เล่ม', unitPrice: 0, amount: 0 }
                  ])
                }
                className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-md font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> เพิ่มรายการ
              </button>
            </div>

            <div className="space-y-2">
              {items.map((it, idx) => (
                <div
                  key={it.id}
                  className="grid grid-cols-12 gap-2 items-center bg-slate-50 dark:bg-slate-800/50 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700/80"
                >
                  <input
                    type="text"
                    required
                    placeholder="รายละเอียดสินค้า / ชื่อเรื่องหนังสือ *"
                    value={it.description}
                    onChange={(e) =>
                      setItems(prev => prev.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r)))
                    }
                    className="col-span-5 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md"
                  />
                  <input
                    type="number"
                    min={1}
                    placeholder="จำนวน"
                    value={it.quantity}
                    onChange={(e) =>
                      setItems(prev =>
                        prev.map((r, i) => (i === idx ? recalcRow({ ...r, quantity: Number(e.target.value) }) : r))
                      )
                    }
                    className="col-span-1 px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md font-mono text-right"
                  />
                  <input
                    type="text"
                    placeholder="หน่วย"
                    value={it.unit}
                    onChange={(e) =>
                      setItems(prev => prev.map((r, i) => (i === idx ? { ...r, unit: e.target.value } : r)))
                    }
                    className="col-span-2 px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md"
                  />
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="ราคา/หน่วย"
                    value={it.unitPrice}
                    onChange={(e) =>
                      setItems(prev =>
                        prev.map((r, i) => (i === idx ? recalcRow({ ...r, unitPrice: Number(e.target.value) }) : r))
                      )
                    }
                    className="col-span-2 px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md font-mono text-right"
                  />
                  <div className="col-span-1 text-right font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatThb(it.amount)}
                  </div>
                  <div className="col-span-1 text-right">
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80">
              <div className="text-slate-600 dark:text-slate-300">
                ตัวอักษร: <strong className="text-slate-900 dark:text-slate-100">({numberToThaiBahtText(totalAmount)})</strong>
              </div>
              <div className="font-mono font-bold text-base text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                รวมทั้งสิ้น: ฿{formatThb(totalAmount)}
              </div>
            </div>
          </div>

          {/* Row 5: Payment Method, Signers & Note */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วิธีชำระเงิน</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
              >
                {masterSettings.paymentMethods.map(m => (
                  <option key={m.id || m.code} value={m.code}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ผู้จ่ายเงิน / เจ้าหน้าที่</label>
              <input
                type="text"
                value={payerName}
                onChange={(e) => setPayerName(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ผู้ตรวจสอบ / ผู้อนุมัติ</label>
              <input
                type="text"
                value={approverName}
                onChange={(e) => setApproverName(e.target.value)}
                placeholder="เว้นว่างไว้เพื่อลงนามด้วยมือ"
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
              หมายเหตุ / คำรับรอง (ไม่บังคับ)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="เว้นว่างได้หากไม่ต้องการแสดงกรอบหมายเหตุ"
              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700/80">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg font-semibold cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={() => submitForm(false)}
              className="px-4 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-lg font-semibold cursor-pointer"
            >
              บันทึกอย่างเดียว
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" /> บันทึก & ดูตัวอย่างพิมพ์ A4
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface SubstituteReceiptPreviewModalProps {
  receipt: SubstituteReceipt | null;
  onClose: () => void;
  onEdit?: (receipt: SubstituteReceipt) => void;
}

export const SubstituteReceiptPreviewModal: React.FC<SubstituteReceiptPreviewModalProps> = ({
  receipt,
  onClose,
  onEdit
}) => {
  if (!receipt) return null;
  const html = buildSubstituteReceiptPrintHtml(receipt);
  const docSettings = getLibraryDocumentSettings();

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-4xl w-full h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/60 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                บิลเงินสด / ใบเสร็จรับเงิน: {receipt.receiptNo}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {receipt.vendorHeaderName || receipt.payeeName} · ยอดเงิน ฿{formatThb(receipt.totalAmount)} · ฟอนต์ระบบ: {docSettings.pdfFontFamily} {docSettings.pdfFontSize} pt
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(receipt)}
                className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Pencil className="w-3.5 h-3.5" /> แก้ไขหัวบิล / ข้อมูล
              </button>
            )}
            <button
              type="button"
              onClick={() => triggerProcurementIframePrint(html, 'iab-substitute-receipt-print-frame')}
              className="px-4 py-1.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" /> สั่งพิมพ์ / บันทึก PDF (A4)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-slate-100 dark:bg-slate-950 p-4 overflow-hidden">
          <iframe
            title={`Cash Bill ${receipt.receiptNo}`}
            srcDoc={html}
            className="w-full h-full bg-white rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-sm"
          />
        </div>
      </div>
    </div>
  );
};

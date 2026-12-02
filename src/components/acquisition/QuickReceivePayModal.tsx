import React, { useEffect, useState } from 'react';
import { CheckCircle2, FileText, Image as ImageIcon, Loader2, PackageCheck, Receipt, Upload, X } from 'lucide-react';
import {
  DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  GoodsReceipt,
  PaymentVoucher,
  ProcurementMasterSettings,
  PurchaseOrder,
  SubstituteReceipt,
  VendorInvoice,
  formatThb,
  getTodayIsoDate,
  nextRunningNumber
} from '../../types/acquisitionFinance';
import {
  PROOF_FILE_INPUT_ACCEPT,
  isPdfProofFile,
} from './ProofFilePreview';
import {
  PreparedProofFile,
  formatFileSizeKb,
  prepareAcquisitionProofFile,
  uploadPreparedAcquisitionProof,
} from '../../utils/acquisitionProofStorage';

interface QuickReceivePayModalProps {
  po: PurchaseOrder | null;
  existingGr?: GoodsReceipt;
  existingInv?: VendorInvoice;
  existingPv?: PaymentVoucher;
  existingGrNumbers: string[];
  existingPvNumbers: string[];
  existingSrNumbers: string[];
  masterSettings?: ProcurementMasterSettings;
  currentOperator: string;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onComplete: (
    payload: {
      poId: string;
      goodsReceipt?: GoodsReceipt;
      markPoReceived?: boolean;
      vendorInvoice?: VendorInvoice;
      paymentVoucher?: PaymentVoucher;
      substituteReceipt?: SubstituteReceipt;
    },
    openSubstitutePreview?: SubstituteReceipt
  ) => void;
}

export const QuickReceivePayModal: React.FC<QuickReceivePayModalProps> = ({
  po,
  existingGr,
  existingInv,
  existingPv,
  existingGrNumbers,
  existingPvNumbers,
  existingSrNumbers,
  masterSettings = DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  currentOperator,
  onClose,
  onNotify,
  onComplete
}) => {
  const [actionDate, setActionDate] = useState(getTodayIsoDate());
  const [deliveryNoteNo, setDeliveryNoteNo] = useState('');
  const [receivedQty, setReceivedQty] = useState(1);
  const [condition, setCondition] = useState('complete');

  const [payNow, setPayNow] = useState(true);
  const [receiptMode, setReceiptMode] = useState<'vendor_receipt' | 'substitute_receipt'>('vendor_receipt');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('bank_transfer');
  const [paymentRefNo, setPaymentRefNo] = useState('');
  const [receiptImageFile, setReceiptImageFile] = useState<PreparedProofFile | null>(null);
  const [paymentSlipFile, setPaymentSlipFile] = useState<PreparedProofFile | null>(null);
  const [compressingTarget, setCompressingTarget] = useState<'receipt' | 'slip' | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Cash bill / substitute receipt fields (when vendor has no receipt)
  const [vendorLogoDataUrl, setVendorLogoDataUrl] = useState('');
  const [vendorHeaderName, setVendorHeaderName] = useState('');
  const [vendorHeaderAddress, setVendorHeaderAddress] = useState('');
  const [vendorHeaderContact, setVendorHeaderContact] = useState('');
  const [payeeName, setPayeeName] = useState('');
  const [payeeIdCard, setPayeeIdCard] = useState('');
  const [payeeAddress, setPayeeAddress] = useState('');
  const [payeePhone, setPayeePhone] = useState('');

  useEffect(() => {
    if (!po) return;
    setActionDate(getTodayIsoDate());
    setDeliveryNoteNo(existingGr?.deliveryNoteNo || '');
    setReceivedQty(po.items.reduce((s, i) => s + i.quantity, 0) || 1);
    setCondition(masterSettings.receiptConditions[0]?.code || 'complete');

    setPayNow(!existingPv);
    setReceiptMode('vendor_receipt');
    setInvoiceNo(existingInv?.invoiceNo || '');
    setPaymentMethod(masterSettings.paymentMethods[0]?.code || 'bank_transfer');
    setPaymentRefNo('');
    setReceiptImageFile(null);
    setPaymentSlipFile(null);
    setCompressingTarget(null);
    setIsSubmitting(false);

    setVendorLogoDataUrl('');
    setVendorHeaderName(po.vendorName);
    setVendorHeaderAddress('');
    setVendorHeaderContact(po.vendorContact || '');
    setPayeeName(po.vendorName);
    setPayeeIdCard('');
    setPayeeAddress('');
    setPayeePhone(po.vendorContact || '');
  }, [po, existingGr, existingInv, existingPv, masterSettings]);

  useEffect(() => {
    return () => {
      if (receiptImageFile?.previewUrl?.startsWith('blob:')) {
        try { URL.revokeObjectURL(receiptImageFile.previewUrl); } catch {}
      }
    };
  }, [receiptImageFile]);

  useEffect(() => {
    return () => {
      if (paymentSlipFile?.previewUrl?.startsWith('blob:')) {
        try { URL.revokeObjectURL(paymentSlipFile.previewUrl); } catch {}
      }
    };
  }, [paymentSlipFile]);

  if (!po) return null;

  const handleFileChange = async (target: 'receipt' | 'slip', file?: File) => {
    if (!file) return;
    setCompressingTarget(target);
    try {
      const prepared = await prepareAcquisitionProofFile(file, target);
      if (target === 'receipt') {
        setReceiptImageFile(prepared);
      } else {
        setPaymentSlipFile(prepared);
      }
      if (!prepared.isPdf) {
        onNotify(
          `บีบอัดภาพ ${prepared.fileName} สำเร็จ (${formatFileSizeKb(prepared.originalSizeBytes)} → ${formatFileSizeKb(prepared.compressedSizeBytes)})`
        );
      }
    } catch (err: any) {
      onNotify(err?.message || 'ไม่สามารถประมวลผลไฟล์ได้');
    } finally {
      setCompressingTarget(null);
    }
  };

  const handleShopLogoUpload = (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    if (file.size > 3 * 1024 * 1024) {
      onNotify('ขนาดไฟล์โลโก้ต้องไม่เกิน 3 MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setVendorLogoDataUrl(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || compressingTarget) return;
    setIsSubmitting(true);

    try {
      const now = Date.now();
      const fiscalYear = po.fiscalYear;

      let attachReceiptMeta:
        | {
            receiptImageName: string;
            receiptImageMimeType: string;
            receiptImageDataUrl: string;
            receiptStoragePath?: string;
            receiptFileSizeBytes?: number;
          }
        | undefined;

      if (receiptMode === 'vendor_receipt' && receiptImageFile) {
        const uploadedReceipt = await uploadPreparedAcquisitionProof(receiptImageFile, currentOperator);
        attachReceiptMeta = {
          receiptImageName: uploadedReceipt.fileName,
          receiptImageMimeType: uploadedReceipt.mimeType,
          receiptImageDataUrl: uploadedReceipt.dataUrl,
          receiptStoragePath: uploadedReceipt.storagePath,
          receiptFileSizeBytes: uploadedReceipt.sizeBytes,
        };
      }

      let newGr: GoodsReceipt | undefined;
      if (!existingGr) {
        const grNo = nextRunningNumber('GR', existingGrNumbers, fiscalYear);
        newGr = {
          id: `gr_${now}`,
          receiptNo: grNo,
          poId: po.id,
          poNumber: po.poNumber,
          deliveryNoteNo: deliveryNoteNo.trim() || '-',
          vendorName: po.vendorName,
          receivedDate: actionDate,
          receivedBy: currentOperator,
          totalQtyReceived: Math.max(1, Number(receivedQty || 1)),
          condition,
          itemsSummary: `ตรวจรับทรัพยากรตาม ${po.poNumber} จำนวน ${po.items.length} รายการ`,
          ...(attachReceiptMeta || {})
        };
      } else if (attachReceiptMeta) {
        newGr = {
          ...existingGr,
          ...attachReceiptMeta
        };
      }

      let uploadedSlipMeta:
        | {
            proofFileName: string;
            proofMimeType: string;
            proofDataUrl: string;
            proofStoragePath?: string;
            proofFileSizeBytes?: number;
          }
        | undefined;

      if (payNow && !existingPv && paymentSlipFile) {
        const uploadedSlip = await uploadPreparedAcquisitionProof(paymentSlipFile, currentOperator);
        uploadedSlipMeta = {
          proofFileName: uploadedSlip.fileName,
          proofMimeType: uploadedSlip.mimeType,
          proofDataUrl: uploadedSlip.dataUrl,
          proofStoragePath: uploadedSlip.storagePath,
          proofFileSizeBytes: uploadedSlip.sizeBytes,
        };
      }

    let newInv: VendorInvoice | undefined;
    let newPv: PaymentVoucher | undefined;
    let newSr: SubstituteReceipt | undefined;

    if (payNow && !existingPv) {
      const pvNo = nextRunningNumber('PV', existingPvNumbers, fiscalYear);
      const pvId = `pv_${now}`;
      const methodLabel =
        masterSettings.paymentMethods.find(m => m.code === paymentMethod)?.label || paymentMethod;

      if (receiptMode === 'substitute_receipt') {
        const srNo = nextRunningNumber('SR', existingSrNumbers, fiscalYear);
        const srId = `sr_${now}`;
        const resolvedName = payeeName.trim() || vendorHeaderName.trim() || po.vendorName;
        newSr = {
          id: srId,
          receiptNo: srNo,
          fiscalYear,
          poId: po.id,
          poNumber: po.poNumber,
          paymentVoucherId: pvId,
          paymentVoucherNo: pvNo,
          receiptDate: actionDate,
          vendorLogoDataUrl: vendorLogoDataUrl || undefined,
          vendorHeaderName: vendorHeaderName.trim() || resolvedName,
          vendorHeaderAddress: vendorHeaderAddress.trim() || payeeAddress.trim() || undefined,
          vendorHeaderContact: vendorHeaderContact.trim() || payeePhone.trim() || undefined,
          payeeName: resolvedName,
          payeeIdCard: payeeIdCard.trim(),
          payeeAddress: payeeAddress.trim() || vendorHeaderAddress.trim(),
          payeePhone: payeePhone.trim() || undefined,
          paymentMethod,
          paymentMethodLabel: methodLabel,
          items: po.items.map((it, idx) => ({
            id: `sri_${now}_${idx}`,
            description: it.title + (it.isbn ? ` (ISBN: ${it.isbn})` : ''),
            quantity: it.quantity,
            unit: 'เล่ม',
            unitPrice: Number((it.lineTotal / Math.max(1, it.quantity)).toFixed(2)),
            amount: it.lineTotal
          })),
          totalAmount: po.netTotal,
          reason: '',
          payerName: '',
          createdAt: new Date().toISOString()
        };
      }

      const resolvedInvNo =
        existingInv?.invoiceNo ||
        (receiptMode === 'substitute_receipt' && newSr
          ? newSr.receiptNo
          : invoiceNo.trim() || `INV-${po.poNumber}`);

      const invId = existingInv?.id || `vinv_${now}`;
      newInv = existingInv
        ? { ...existingInv, status: 'paid' }
        : {
            id: invId,
            invoiceNo: resolvedInvNo,
            poId: po.id,
            poNumber: po.poNumber,
            deliveryNoteNo: existingGr?.deliveryNoteNo || deliveryNoteNo.trim() || '-',
            vendorName: po.vendorName,
            invoiceDate: actionDate,
            dueDate: actionDate,
            amountBeforeVat: po.netTotal,
            vatAmount: 0,
            netAmount: po.netTotal,
            status: 'paid',
            notes:
              receiptMode === 'substitute_receipt' && newSr
                ? `ออกบิลเงินสด / ใบเสร็จรับเงินเลขที่ ${newSr.receiptNo}`
                : undefined
          };

      newPv = {
        id: pvId,
        voucherNo: pvNo,
        invoiceId: invId,
        invoiceNo: resolvedInvNo,
        poId: po.id,
        poNumber: po.poNumber,
        vendorName: po.vendorName,
        paymentDate: actionDate,
        method: paymentMethod,
        referenceNo:
          paymentRefNo.trim() ||
          (receiptMode === 'substitute_receipt' && newSr ? newSr.receiptNo : pvNo),
        amount: po.netTotal,
        paidBy: currentOperator,
        ...(uploadedSlipMeta || {}),
        ...(newSr
          ? {
              substituteReceiptId: newSr.id,
              substituteReceiptNo: newSr.receiptNo
            }
          : {}),
        notes:
          receiptMode === 'substitute_receipt' && newSr
            ? `ชำระเงินพร้อมออกบิลเงินสด / ใบเสร็จรับเงิน ${newSr.receiptNo}`
            : undefined
      };
    }

    onComplete(
      {
        poId: po.id,
        goodsReceipt: newGr,
        markPoReceived: !existingGr ? condition === 'complete' : false,
        vendorInvoice: newInv,
        paymentVoucher: newPv,
        substituteReceipt: newSr
      },
      newSr
    );
    } catch (err: any) {
      onNotify(err?.message || 'เกิดข้อผิดพลาดในการอัปโหลดหลักฐาน');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-2xl w-full max-h-[92vh] overflow-y-auto shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between sticky top-0 bg-white dark:bg-slate-900 z-10">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {existingGr ? 'บันทึกการชำระเงินและใบเสร็จ' : 'ตรวจรับทรัพยากร ชำระเงิน และออกใบเสร็จ'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
              {po.poNumber} · {po.vendorName} · ฿{formatThb(po.netTotal)}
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

        <form onSubmit={handleSubmit} className="p-6 space-y-5 text-xs">
          {/* Step 1: Goods Receipt */}
          {existingGr ? (
            <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70">
              <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>ตรวจรับทรัพยากรแล้ว ({existingGr.receiptNo} · วันที่ {existingGr.receivedDate})</span>
              </div>
              <span className="font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
                {existingGr.totalQtyReceived} เล่ม
              </span>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-3">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
                <PackageCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>1. ข้อมูลการตรวจรับทรัพยากร</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วันที่ตรวจรับ / ชำระเงิน</label>
                  <input
                    type="date"
                    required
                    value={actionDate}
                    onChange={(e) => setActionDate(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    เลขที่ใบส่งของ (เว้นว่างได้หากไม่มี)
                  </label>
                  <input
                    type="text"
                    value={deliveryNoteNo}
                    onChange={(e) => setDeliveryNoteNo(e.target.value)}
                    placeholder="เช่น DN-691121 หรือเว้นว่าง"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">จำนวนที่รับจริง (เล่ม/ชิ้น)</label>
                  <input
                    type="number"
                    min={1}
                    value={receivedQty}
                    onChange={(e) => setReceivedQty(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">สภาพทรัพยากร</label>
                  <select
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                  >
                    {masterSettings.receiptConditions.map(c => (
                      <option key={c.id || c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Step 2: Payment & Receipt Choice */}
          {!existingPv && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
                  <Receipt className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>2. การชำระเงินและหลักฐานใบเสร็จ</span>
                </div>
                {!existingGr && (
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={payNow}
                      onChange={(e) => setPayNow(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600 text-indigo-600"
                    />
                    <span>ชำระเงินและตัดจ่ายงบประมาณทันที</span>
                  </label>
                )}
              </div>

              {payNow && (
                <div className="space-y-4">
                  {existingGr && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วันที่จ่ายเงิน</label>
                        <input
                          type="date"
                          required
                          value={actionDate}
                          onChange={(e) => setActionDate(e.target.value)}
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ยอดชำระสุทธิ</label>
                        <div className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-mono font-bold text-emerald-700 dark:text-emerald-300 text-right tabular-nums">
                          ฿{formatThb(po.netTotal)}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Receipt type toggle */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setReceiptMode('vendor_receipt')}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        receiptMode === 'vendor_receipt'
                          ? 'bg-white dark:bg-slate-900 border-slate-900 dark:border-slate-300 ring-1 ring-slate-900 dark:ring-slate-300'
                          : 'bg-white/60 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-900'
                      }`}
                    >
                      <div className="font-bold text-slate-900 dark:text-slate-100">ร้านค้ามีใบเสร็จ / ใบแจ้งหนี้</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        กรอกเลขอ้างอิงหรือแนบภาพใบเสร็จ/สลิปโอนเงิน
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReceiptMode('substitute_receipt')}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        receiptMode === 'substitute_receipt'
                          ? 'bg-white dark:bg-slate-900 border-indigo-600 dark:border-indigo-400 ring-1 ring-indigo-600 dark:ring-indigo-400'
                          : 'bg-white/60 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-900'
                      }`}
                    >
                      <div className="font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5" />
                        <span>ร้านค้าไม่มีใบเสร็จ → สร้างบิลเงินสด / ใบเสร็จรับเงิน</span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        ระบุหัวกระดาษร้านค้าเองและพิมพ์ขนาด A4 ได้ทันที
                      </div>
                    </button>
                  </div>

                  {/* Common payment fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        {receiptMode === 'vendor_receipt'
                          ? 'เลขที่ใบเสร็จ / ใบแจ้งหนี้ร้านค้า (ถ้ามี)'
                          : 'เลขที่อ้างอิงโอน/เช็ค (ถ้ามี)'}
                      </label>
                      {receiptMode === 'vendor_receipt' ? (
                        <input
                          type="text"
                          value={invoiceNo}
                          onChange={(e) => setInvoiceNo(e.target.value)}
                          placeholder="เช่น INV-69-0981 (เว้นว่างจะรันอัตโนมัติ)"
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                        />
                      ) : (
                        <input
                          type="text"
                          value={paymentRefNo}
                          onChange={(e) => setPaymentRefNo(e.target.value)}
                          placeholder="เช่น เงินสด หรือเลขอ้างอิงสลิปโอน"
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                        />
                      )}
                    </div>
                  </div>

                  {receiptMode === 'vendor_receipt' ? (
                    <div className="space-y-3">
                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                          เลขที่อ้างอิงสลิป / เลขที่เช็ค (ถ้ามี)
                        </label>
                        <input
                          type="text"
                          value={paymentRefNo}
                          onChange={(e) => setPaymentRefNo(e.target.value)}
                          placeholder="เช่น KTB-TR-20261121-0092 (เว้นว่างใช้เลขที่สำคัญจ่ายอัตโนมัติ)"
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="block font-semibold text-slate-700 dark:text-slate-200">
                              แนบภาพ / ไฟล์ PDF ใบเสร็จสินค้า (ไม่บังคับ)
                            </label>
                            {receiptImageFile && (
                              <button
                                type="button"
                                onClick={() => setReceiptImageFile(null)}
                                className="text-[11px] text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                              >
                                ล้างไฟล์
                              </button>
                            )}
                          </div>
                          <label className="flex items-center justify-center gap-2 p-3 border border-dashed border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-slate-700 dark:text-slate-200 font-medium text-center">
                            {compressingTarget === 'receipt' ? (
                              <Loader2 className="w-4 h-4 shrink-0 animate-spin text-emerald-600" />
                            ) : isPdfProofFile(receiptImageFile) ? (
                              <FileText className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                            ) : (
                              <Upload className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            )}
                            <span className="truncate">
                              {compressingTarget === 'receipt'
                                ? 'กำลังบีบอัดภาพไม่เกิน 100 KB...'
                                : receiptImageFile?.fileName || 'เลือกไฟล์ใบเสร็จสินค้า (ย่อ WebP ≤ 100 KB / PDF)'}
                            </span>
                            <input
                              type="file"
                              accept={PROOF_FILE_INPUT_ACCEPT}
                              onChange={(e) => {
                                handleFileChange('receipt', e.target.files?.[0]);
                                e.target.value = '';
                              }}
                              className="hidden"
                            />
                          </label>
                          {receiptImageFile && (
                            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                              <span>
                                {isPdfProofFile(receiptImageFile)
                                  ? `แนบไฟล์ PDF แล้ว (${formatFileSizeKb(receiptImageFile.compressedSizeBytes)})`
                                  : `บีบอัด WebP แล้ว (${formatFileSizeKb(receiptImageFile.compressedSizeBytes)})`}
                              </span>
                            </div>
                          )}
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="block font-semibold text-slate-700 dark:text-slate-200">
                              แนบภาพ / ไฟล์ PDF สลิปโอนเงิน (ไม่บังคับ)
                            </label>
                            {paymentSlipFile && (
                              <button
                                type="button"
                                onClick={() => setPaymentSlipFile(null)}
                                className="text-[11px] text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                              >
                                ล้างไฟล์
                              </button>
                            )}
                          </div>
                          <label className="flex items-center justify-center gap-2 p-3 border border-dashed border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-slate-700 dark:text-slate-200 font-medium text-center">
                            {compressingTarget === 'slip' ? (
                              <Loader2 className="w-4 h-4 shrink-0 animate-spin text-indigo-600" />
                            ) : isPdfProofFile(paymentSlipFile) ? (
                              <FileText className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                            ) : (
                              <Upload className="w-4 h-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                            )}
                            <span className="truncate">
                              {compressingTarget === 'slip'
                                ? 'กำลังบีบอัดสลิปไม่เกิน 100 KB...'
                                : paymentSlipFile?.fileName || 'เลือกไฟล์สลิปโอนเงิน (ย่อ WebP ≤ 100 KB / PDF)'}
                            </span>
                            <input
                              type="file"
                              accept={PROOF_FILE_INPUT_ACCEPT}
                              onChange={(e) => {
                                handleFileChange('slip', e.target.files?.[0]);
                                e.target.value = '';
                              }}
                              className="hidden"
                            />
                          </label>
                          {paymentSlipFile && (
                            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-indigo-700 dark:text-indigo-300 font-medium">
                              <span>
                                {isPdfProofFile(paymentSlipFile)
                                  ? `แนบไฟล์ PDF แล้ว (${formatFileSizeKb(paymentSlipFile.compressedSizeBytes)})`
                                  : `บีบอัด WebP แล้ว (${formatFileSizeKb(paymentSlipFile.compressedSizeBytes)})`}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 space-y-3">
                      <div className="font-bold text-indigo-800 dark:text-indigo-300">
                        ข้อมูลหัวกระดาษร้านค้าสำหรับบิลเงินสด / ใบเสร็จรับเงิน (อ้างอิง {po.poNumber})
                      </div>
                      <div className="flex flex-col sm:flex-row gap-3 items-start">
                        <div className="shrink-0 flex flex-col items-center gap-1">
                          <div className="w-16 h-16 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center overflow-hidden">
                            {vendorLogoDataUrl ? (
                              <img src={vendorLogoDataUrl} alt="Shop Logo" className="w-full h-full object-contain p-1" />
                            ) : (
                              <ImageIcon className="w-5 h-5 text-slate-300 dark:text-slate-600" />
                            )}
                          </div>
                          <label className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer">
                            อัปโหลดโลโก้
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/svg+xml"
                              onChange={(e) => handleShopLogoUpload(e.target.files?.[0])}
                              className="hidden"
                            />
                          </label>
                        </div>
                        <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
                          <div className="sm:col-span-2">
                            <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                              ชื่อร้านค้า / หัวกระดาษบิล *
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
                              className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                              ที่อยู่ร้านค้า
                            </label>
                            <input
                              type="text"
                              value={vendorHeaderAddress}
                              onChange={(e) => {
                                setVendorHeaderAddress(e.target.value);
                                setPayeeAddress(e.target.value);
                              }}
                              placeholder="ที่อยู่ร้านค้าสำหรับแสดงหัวบิล"
                              className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                              ช่องทางติดต่อร้านค้า
                            </label>
                            <input
                              type="text"
                              value={vendorHeaderContact}
                              onChange={(e) => setVendorHeaderContact(e.target.value)}
                              placeholder="โทร. / LINE / อีเมล"
                              className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                              เลขบัตรประชาชน / เลขผู้เสียภาษี
                            </label>
                            <input
                              type="text"
                              value={payeeIdCard}
                              onChange={(e) => setPayeeIdCard(e.target.value)}
                              placeholder="1-xxxx-xxxxx-xx-x"
                              className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                            />
                          </div>
                        </div>
                      </div>
                      <div className="pt-2 border-t border-indigo-100 dark:border-indigo-900/60">
                        <div className="flex items-center justify-between mb-1">
                          <label className="block font-semibold text-slate-700 dark:text-slate-200">
                            แนบภาพสลิปโอนเงิน (ไม่บังคับ)
                          </label>
                          {paymentSlipFile && (
                            <button
                              type="button"
                              onClick={() => setPaymentSlipFile(null)}
                              className="text-[11px] text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                            >
                              ล้างไฟล์
                            </button>
                          )}
                        </div>
                        <label className="flex items-center justify-center gap-2 p-2.5 border border-dashed border-slate-300 dark:border-slate-600 rounded-lg bg-slate-50/70 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-slate-700 dark:text-slate-200 font-medium text-center">
                          <Upload className="w-4 h-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                          <span className="truncate">
                            {paymentSlipFile?.fileName || 'เลือกไฟล์ภาพสลิปโอนเงิน (JPG, PNG, WEBP, PDF)'}
                          </span>
                          <input
                            type="file"
                            accept={PROOF_FILE_INPUT_ACCEPT}
                            onChange={(e) => {
                              handleFileChange('slip', e.target.files?.[0]);
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/80">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg font-semibold cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={isSubmitting || Boolean(compressingTarget)}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg font-semibold cursor-pointer inline-flex items-center gap-1.5"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isSubmitting
                ? 'กำลังอัปโหลดและบันทึก...'
                : payNow && !existingPv
                  ? receiptMode === 'substitute_receipt'
                    ? 'บันทึกตรวจรับ & พิมพ์บิลเงินสด'
                    : existingGr
                      ? 'บันทึกการชำระเงินและใบเสร็จ'
                      : 'บันทึกตรวจรับและชำระเงิน'
                  : 'บันทึกตรวจรับทรัพยากร'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

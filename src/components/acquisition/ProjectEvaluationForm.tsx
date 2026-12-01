import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Coins,
  Download,
  FileText,
  ImagePlus,
  Paperclip,
  Plus,
  Printer,
  Save,
  Trash2
} from 'lucide-react';
import {
  EvaluationBudgetRow,
  EvaluationOutcomeRow,
  EvaluationOutputRow,
  ProjectEvaluationReport,
  ProjectProposal,
  computeEvaluationOutcomeOverall,
  computeOutcomeRowAverage
} from '../../types/projectManagement';
import { OPEC_QUALITY_CRITERIA, numberToThaiBahtText } from '../../data/schoolPlanData';
import { PaymentVoucher, PurchaseOrder, formatThb } from '../../types/acquisitionFinance';

interface ProjectEvaluationFormProps {
  proposal: ProjectProposal;
  initialEvaluation: ProjectEvaluationReport;
  purchaseOrders: PurchaseOrder[];
  paymentVouchers: PaymentVoucher[];
  onSave: (evaluation: ProjectEvaluationReport) => void;
  onCancel: () => void;
  onPreviewPrint: (proposal: ProjectProposal, evaluation: ProjectEvaluationReport) => void;
}

type EvalStep = 'memo_general' | 'budget_compare' | 'results_summary' | 'appendix_photos';

function compressImageToDataUrl(file: File, maxWidth = 1000, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('อ่านไฟล์รูปภาพไม่สำเร็จ'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(String(reader.result || ''));
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const ProjectEvaluationForm: React.FC<ProjectEvaluationFormProps> = ({
  proposal,
  initialEvaluation,
  purchaseOrders,
  paymentVouchers,
  onSave,
  onCancel,
  onPreviewPrint
}) => {
  const [ev, setEv] = useState<ProjectEvaluationReport>(initialEvaluation);
  const [step, setStep] = useState<EvalStep>('memo_general');
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const plannedIncome = useMemo(
    () => (ev.incomeRows || []).reduce((s, r) => s + (Number(r.plannedAmount) || 0), 0),
    [ev.incomeRows]
  );
  const actualIncome = useMemo(
    () => (ev.incomeRows || []).reduce((s, r) => s + (Number(r.actualAmount) || 0), 0),
    [ev.incomeRows]
  );
  const plannedExpense = useMemo(
    () => (ev.expenseRows || []).reduce((s, r) => s + (Number(r.plannedAmount) || 0), 0),
    [ev.expenseRows]
  );
  const actualExpense = useMemo(
    () => (ev.expenseRows || []).reduce((s, r) => s + (Number(r.actualAmount) || 0), 0),
    [ev.expenseRows]
  );
  const expenseDiff = Number((actualExpense - plannedExpense).toFixed(2));
  const remainingBalance = Number((actualIncome - actualExpense).toFixed(2));

  const outcomeStats = useMemo(() => computeEvaluationOutcomeOverall(ev), [ev.outcomeRows]);

  const linkedFundVouchers = useMemo(() => {
    if (!proposal.linkedFundId) return [];
    const matchingPoIds = new Set(
      purchaseOrders.filter((po) => po.fundId === proposal.linkedFundId).map((po) => po.id)
    );
    return paymentVouchers.filter((pv) => matchingPoIds.has(pv.poId));
  }, [proposal.linkedFundId, purchaseOrders, paymentVouchers]);

  const handleImportVouchersAsActualExpense = () => {
    if (linkedFundVouchers.length === 0) return;
    const imported: EvaluationBudgetRow[] = linkedFundVouchers.map((pv) => ({
      id: `pv_${pv.id}`,
      itemName: `[${pv.voucherNo}] จ่ายชำระ ${pv.vendorName} (อ้างอิง ${pv.poNumber})`,
      plannedAmount: 0,
      actualAmount: Number(pv.amount || 0)
    }));
    setEv((prev) => ({
      ...prev,
      expenseRows: [...prev.expenseRows, ...imported]
    }));
  };

  const handlePhotoUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remainingSlots = Math.max(0, 10 - (ev.photos || []).length);
    if (remainingSlots === 0) return;
    setPhotoBusy(true);
    try {
      const selected = Array.from(files).slice(0, remainingSlots);
      const uploaded: Array<{ id: string; dataUrl: string; caption: string }> = [];
      for (const file of selected) {
        const dataUrl = await compressImageToDataUrl(file);
        uploaded.push({
          id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          dataUrl,
          caption: file.name.replace(/\.[^.]+$/, '')
        });
      }
      setEv((prev) => ({
        ...prev,
        photos: [...(prev.photos || []), ...uploaded].slice(0, 10)
      }));
    } finally {
      setPhotoBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...ev,
      updatedAt: new Date().toISOString()
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Header Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            กลับรายการโครงการ
          </button>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
              รายงานผลการดำเนินโครงการ — {ev.projectTitle}
            </h2>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2 mt-0.5 tabular-nums">
              <span>ปีการศึกษา {ev.fiscalYear}</span>
              <span aria-hidden="true">·</span>
              <span>รายจ่ายจริง {formatThb(actualExpense)} บาท</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                ผลสำเร็จเฉลี่ย {outcomeStats.actualAvg.toFixed(2)}% (ระดับ {outcomeStats.opecQuality.level}: {outcomeStats.opecQuality.label})
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onPreviewPrint(proposal, ev)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            ดูตัวอย่าง / พิมพ์รายงาน A4
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            บันทึกรายงานผลโครงการ
          </button>
        </div>
      </div>

      {/* Step Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700/70">
        {(
          [
            { id: 'memo_general', label: '1. บันทึกข้อความ คำนำ & ข้อมูลทั่วไป (ข้อ 1–6)', icon: FileText },
            { id: 'budget_compare', label: '2. ข้อ 7 สรุปงบประมาณ (ตามแผน vs จริง)', icon: Coins },
            { id: 'results_summary', label: '3. ข้อ 8–10 ผลผลิต ผลลัพธ์ (เกณฑ์ สช.) & สรุป', icon: Award },
            { id: 'appendix_photos', label: '4. ภาคผนวก & ประมวลภาพ (2 รูป/หน้า)', icon: Paperclip }
          ] as Array<{ id: EvalStep; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = step === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStep(tab.id)}
              className={`flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* STEP 1: MEMO, PREFACE & SECTIONS 1–6 */}
      {step === 'memo_general' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-800 pb-2">
              ส่วนหน้า: บันทึกข้อความ (หน้า ก) และคำนำ
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ฝ่าย / หน่วยงาน (บันทึกข้อความ)
                </label>
                <input
                  type="text"
                  value={ev.memoDepartment}
                  onChange={(e) => setEv({ ...ev, memoDepartment: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  เลขที่บันทึกข้อความ
                </label>
                <input
                  type="text"
                  value={ev.memoDocNo}
                  onChange={(e) => setEv({ ...ev, memoDocNo: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  วันที่ส่งรายงานผล
                </label>
                <input
                  type="date"
                  value={ev.memoDate}
                  onChange={(e) => setEv({ ...ev, memoDate: e.target.value, prefaceDate: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
              {(
                [
                  ['memoDeptHead', ev.memoDeptHead],
                  ['memoOfficeHead', ev.memoOfficeHead],
                  ['memoDeputyDirector', ev.memoDeputyDirector],
                  ['memoManager', ev.memoManager]
                ] as const
              ).map(([fieldKey, reviewer]) => (
                <div
                  key={fieldKey}
                  className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2"
                >
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {reviewer.roleLabel}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={reviewer.fullName}
                      onChange={(e) =>
                        setEv({ ...ev, [fieldKey]: { ...reviewer, fullName: e.target.value } })
                      }
                      placeholder="ชื่อ-สกุล"
                      className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                    <input
                      type="text"
                      value={reviewer.position}
                      onChange={(e) =>
                        setEv({ ...ev, [fieldKey]: { ...reviewer, position: e.target.value } })
                      }
                      placeholder="ตำแหน่ง"
                      className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>
                  <input
                    type="text"
                    value={reviewer.comment}
                    onChange={(e) =>
                      setEv({ ...ev, [fieldKey]: { ...reviewer, comment: e.target.value } })
                    }
                    placeholder="ความคิดเห็น..."
                    className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              ))}
            </div>

            {/* Director certification */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 flex flex-wrap items-center gap-4">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                ความคิดเห็นของผู้อำนวยการ (นางอรชร สะอะ):
              </div>
              <select
                value={ev.memoDirectorDecision}
                onChange={(e) =>
                  setEv({
                    ...ev,
                    memoDirectorDecision: e.target.value as 'pending' | 'certified' | 'revise'
                  })
                }
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                <option value="pending">รอพิจารณา</option>
                <option value="certified">รับรองผลการดำเนินงานโครงการ</option>
                <option value="revise">เห็นควรแก้ไข</option>
              </select>
              {ev.memoDirectorDecision === 'revise' && (
                <input
                  type="text"
                  value={ev.memoDirectorReviseNote}
                  onChange={(e) => setEv({ ...ev, memoDirectorReviseNote: e.target.value })}
                  placeholder="ระบุประเด็นที่เห็นควรแก้ไข..."
                  className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              )}
            </div>
          </div>

          {/* Sections 1–6 */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-800 pb-2">
              แบบรายงานผลการดำเนินงานตามแผนปฏิบัติการ (ข้อ 1–6)
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  1. ชื่อโครงการ
                </label>
                <input
                  type="text"
                  value={ev.projectTitle}
                  onChange={(e) => setEv({ ...ev, projectTitle: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  4. ผู้รับผิดชอบโครงการ
                </label>
                <input
                  type="text"
                  value={ev.responsibleName}
                  onChange={(e) => setEv({ ...ev, responsibleName: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  2. สอดคล้องประเด็นยุทธศาสตร์โรงเรียน ระดับ
                </div>
                <div className="flex items-center gap-4 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ev.strategyLevelKindergarten}
                      onChange={(e) => setEv({ ...ev, strategyLevelKindergarten: e.target.checked })}
                      className="accent-indigo-600"
                    />
                    ปฐมวัย
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ev.strategyLevelBasic}
                      onChange={(e) => setEv({ ...ev, strategyLevelBasic: e.target.checked })}
                      className="accent-indigo-600"
                    />
                    ขั้นพื้นฐาน
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  วัตถุประสงค์ประเด็นยุทธศาสตร์ที่ (O)
                </label>
                <input
                  type="text"
                  value={ev.strategyObjectiveText}
                  onChange={(e) => setEv({ ...ev, strategyObjectiveText: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ผลลัพธ์ที่สำคัญของวัตถุประสงค์ O ข้อที่ (KR)
                </label>
                <input
                  type="text"
                  value={ev.strategyKrText}
                  onChange={(e) => setEv({ ...ev, strategyKrText: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  3. สนองมาตรฐานการศึกษา (บรรทัดที่ 1)
                </label>
                <input
                  type="text"
                  value={ev.educationStandard1}
                  onChange={(e) => setEv({ ...ev, educationStandard1: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  3. สนองมาตรฐานการศึกษา (บรรทัดที่ 2)
                </label>
                <input
                  type="text"
                  value={ev.educationStandard2}
                  onChange={(e) => setEv({ ...ev, educationStandard2: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                5. รายการวัตถุประสงค์ของโครงการ (1 บรรทัดต่อ 1 ข้อ)
              </label>
              <textarea
                rows={4}
                value={ev.objectivesList.join('\n')}
                onChange={(e) => setEv({ ...ev, objectivesList: e.target.value.split('\n') })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
                  ผลการดำเนินโครงการตามวัตถุประสงค์ (ข้อ 5)
                </div>
                <div className="flex items-center gap-5 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      checked={ev.objectiveAchieved === 'achieved'}
                      onChange={() => setEv({ ...ev, objectiveAchieved: 'achieved' })}
                      className="accent-emerald-600"
                    />
                    บรรลุวัตถุประสงค์
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      checked={ev.objectiveAchieved === 'not_achieved'}
                      onChange={() => setEv({ ...ev, objectiveAchieved: 'not_achieved' })}
                      className="accent-rose-600"
                    />
                    ไม่บรรลุวัตถุประสงค์
                  </label>
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
                  6. ระยะเวลาดำเนินการ
                </div>
                <div className="flex items-center gap-5 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      checked={ev.scheduleStatus === 'on_time'}
                      onChange={() => setEv({ ...ev, scheduleStatus: 'on_time' })}
                      className="accent-emerald-600"
                    />
                    เป็นไปตามแผนที่กำหนด
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      checked={ev.scheduleStatus === 'delayed'}
                      onChange={() => setEv({ ...ev, scheduleStatus: 'delayed' })}
                      className="accent-amber-600"
                    />
                    ล่าช้ากว่ากำหนด
                  </label>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: SECTION 7 BUDGET COMPARISON */}
      {step === 'budget_compare' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                7. สรุปงบประมาณเปรียบเทียบ (ตามแผนโครงการ vs เกิดขึ้นจริง)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                รายจ่ายตามแผน {formatThb(plannedExpense)} บาท · รายจ่ายจริง {formatThb(actualExpense)} บาท ·{' '}
                <strong className={expenseDiff > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}>
                  {expenseDiff > 0
                    ? `มากกว่าแผน ${formatThb(expenseDiff)} บาท`
                    : expenseDiff < 0
                    ? `น้อยกว่าแผน ${formatThb(Math.abs(expenseDiff))} บาท`
                    : 'ตรงตามแผน'}
                </strong>{' '}
                · งบคงเหลือสุทธิ {formatThb(remainingBalance)} บาท ({numberToThaiBahtText(remainingBalance)})
              </p>
            </div>
            {linkedFundVouchers.length > 0 && (
              <button
                type="button"
                onClick={handleImportVouchersAsActualExpense}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                ดึงรายการจ่ายจริงจากกองทุน ({linkedFundVouchers.length} ใบสำคัญจ่าย)
              </button>
            )}
          </div>

          {/* 7.1 Income */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                7.1 รายละเอียดรายรับ (งบจากโรงเรียน / งบจากขอความอนุเคราะห์ / อื่น ๆ)
              </div>
              <button
                type="button"
                onClick={() =>
                  setEv((prev) => ({
                    ...prev,
                    incomeRows: [
                      ...prev.incomeRows,
                      { id: `einc_${Date.now()}`, itemName: '', plannedAmount: 0, actualAmount: 0 }
                    ]
                  }))
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> เพิ่มแถวรายรับ
              </button>
            </div>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2 text-left">รายการรายรับ</th>
                    <th className="px-3 py-2 text-right w-36">ตามแผน (บาท)</th>
                    <th className="px-3 py-2 text-right w-36">เกิดขึ้นจริง (บาท)</th>
                    <th className="px-2 py-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {ev.incomeRows.map((row) => (
                    <tr key={row.id}>
                      <td className="p-2">
                        <input
                          type="text"
                          value={row.itemName}
                          onChange={(e) =>
                            setEv((prev) => ({
                              ...prev,
                              incomeRows: prev.incomeRows.map((r) =>
                                r.id === row.id ? { ...r, itemName: e.target.value } : r
                              )
                            }))
                          }
                          className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          value={row.plannedAmount}
                          onChange={(e) =>
                            setEv((prev) => ({
                              ...prev,
                              incomeRows: prev.incomeRows.map((r) =>
                                r.id === row.id
                                  ? { ...r, plannedAmount: Number(e.target.value) || 0 }
                                  : r
                              )
                            }))
                          }
                          className="w-full px-2.5 py-1.5 text-xs text-right tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          value={row.actualAmount}
                          onChange={(e) =>
                            setEv((prev) => ({
                              ...prev,
                              incomeRows: prev.incomeRows.map((r) =>
                                r.id === row.id
                                  ? { ...r, actualAmount: Number(e.target.value) || 0 }
                                  : r
                              )
                            }))
                          }
                          className="w-full px-2.5 py-1.5 text-xs text-right tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="p-2 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setEv((prev) => ({
                              ...prev,
                              incomeRows: prev.incomeRows.filter((r) => r.id !== row.id)
                            }))
                          }
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 dark:bg-slate-800/50 font-bold tabular-nums">
                    <td className="px-3 py-2 text-right">รวมรายรับ</td>
                    <td className="px-3 py-2 text-right">{formatThb(plannedIncome)}</td>
                    <td className="px-3 py-2 text-right">{formatThb(actualIncome)}</td>
                    <td></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* 7.2 Expense */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                7.2 รายละเอียดรายจ่าย (เพิ่ม/ลดแถวได้)
              </div>
              <button
                type="button"
                onClick={() =>
                  setEv((prev) => ({
                    ...prev,
                    expenseRows: [
                      ...prev.expenseRows,
                      { id: `eexp_${Date.now()}`, itemName: '', plannedAmount: 0, actualAmount: 0 }
                    ]
                  }))
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> เพิ่มแถวรายจ่าย
              </button>
            </div>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2 text-left">รายการรายจ่าย</th>
                    <th className="px-3 py-2 text-right w-36">ตามแผน (บาท)</th>
                    <th className="px-3 py-2 text-right w-36">เกิดขึ้นจริง (บาท)</th>
                    <th className="px-2 py-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {ev.expenseRows.map((row) => (
                    <tr key={row.id}>
                      <td className="p-2">
                        <input
                          type="text"
                          value={row.itemName}
                          onChange={(e) =>
                            setEv((prev) => ({
                              ...prev,
                              expenseRows: prev.expenseRows.map((r) =>
                                r.id === row.id ? { ...r, itemName: e.target.value } : r
                              )
                            }))
                          }
                          className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          value={row.plannedAmount}
                          onChange={(e) =>
                            setEv((prev) => ({
                              ...prev,
                              expenseRows: prev.expenseRows.map((r) =>
                                r.id === row.id
                                  ? { ...r, plannedAmount: Number(e.target.value) || 0 }
                                  : r
                              )
                            }))
                          }
                          className="w-full px-2.5 py-1.5 text-xs text-right tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          value={row.actualAmount}
                          onChange={(e) =>
                            setEv((prev) => ({
                              ...prev,
                              expenseRows: prev.expenseRows.map((r) =>
                                r.id === row.id
                                  ? { ...r, actualAmount: Number(e.target.value) || 0 }
                                  : r
                              )
                            }))
                          }
                          className="w-full px-2.5 py-1.5 text-xs text-right tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="p-2 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setEv((prev) => ({
                              ...prev,
                              expenseRows: prev.expenseRows.filter((r) => r.id !== row.id)
                            }))
                          }
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 dark:bg-slate-800/50 font-bold tabular-nums">
                    <td className="px-3 py-2 text-right">รวมรายจ่าย</td>
                    <td className="px-3 py-2 text-right">{formatThb(plannedExpense)}</td>
                    <td className="px-3 py-2 text-right">{formatThb(actualExpense)}</td>
                    <td></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: SECTIONS 8–10 OUTPUT, OUTCOME (OPEC SCALE) & SUMMARY */}
      {step === 'results_summary' && (
        <div className="space-y-5">
          {/* 8.1 Output */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                8.1 ผลสำเร็จตามตัวชี้วัดความสำเร็จ มุมมองด้านผลผลิต (Out Put — เชิงปริมาณ)
              </h3>
              <button
                type="button"
                onClick={() =>
                  setEv((prev) => ({
                    ...prev,
                    outputRows: [
                      ...prev.outputRows,
                      { id: `outp_${Date.now()}`, indicator: '', targetValue: 85, actualValue: 85 }
                    ]
                  }))
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> เพิ่มตัวชี้วัดผลผลิต
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2 text-left">ตัวชี้วัดด้านผลผลิต (Out Put)</th>
                    <th className="px-3 py-2 text-right w-28">เป้าหมาย</th>
                    <th className="px-3 py-2 text-right w-28">ผลการดำเนิน</th>
                    <th className="px-2 py-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {ev.outputRows.map((row: EvaluationOutputRow) => (
                    <tr key={row.id}>
                      <td className="p-2">
                        <input
                          type="text"
                          value={row.indicator}
                          onChange={(e) =>
                            setEv((prev) => ({
                              ...prev,
                              outputRows: prev.outputRows.map((r) =>
                                r.id === row.id ? { ...r, indicator: e.target.value } : r
                              )
                            }))
                          }
                          className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          value={row.targetValue}
                          onChange={(e) =>
                            setEv((prev) => ({
                              ...prev,
                              outputRows: prev.outputRows.map((r) =>
                                r.id === row.id
                                  ? { ...r, targetValue: Number(e.target.value) || 0 }
                                  : r
                              )
                            }))
                          }
                          className="w-full px-2.5 py-1.5 text-xs text-right tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          value={row.actualValue}
                          onChange={(e) =>
                            setEv((prev) => ({
                              ...prev,
                              outputRows: prev.outputRows.map((r) =>
                                r.id === row.id
                                  ? { ...r, actualValue: Number(e.target.value) || 0 }
                                  : r
                              )
                            }))
                          }
                          className="w-full px-2.5 py-1.5 text-xs text-right tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="p-2 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setEv((prev) => ({
                              ...prev,
                              outputRows: prev.outputRows.filter((r) => r.id !== row.id)
                            }))
                          }
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">สรุปด้านปริมาณ (Out Put):</span>
              {(
                [
                  ['above', 'สูงกว่าเป้าหมาย'],
                  ['equal', 'เท่ากับเป้าหมาย'],
                  ['below', 'ต่ำกว่าเป้าหมาย']
                ] as const
              ).map(([val, lbl]) => (
                <label key={val} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={ev.outputSummaryStatus === val}
                    onChange={() => setEv({ ...ev, outputSummaryStatus: val })}
                    className="accent-indigo-600"
                  />
                  {lbl}
                </label>
              ))}
            </div>
            <textarea
              rows={2}
              value={ev.outputSummaryNote}
              onChange={(e) => setEv({ ...ev, outputSummaryNote: e.target.value })}
              placeholder="คำอธิบายสรุปผลด้านปริมาณ..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>

          {/* 8.2 Outcome & OPEC Quality Scale */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  8.2 ผลสำเร็จตามตัวชี้วัดความสำเร็จ มุมมองด้านผลลัพธ์หรือคุณค่า (Out Come / Value — เชิงคุณภาพ)
                </h3>
                <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums">
                  ค่าเฉลี่ยรวม: <strong>{outcomeStats.actualAvg.toFixed(2)}%</strong> · แปลผลตามเกณฑ์คุณภาพ สช.:{' '}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    ระดับ {outcomeStats.opecQuality.level} ({outcomeStats.opecQuality.label})
                  </strong>{' '}
                  [{outcomeStats.opecQuality.rangeText}%]
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setEv((prev) => ({
                    ...prev,
                    outcomeRows: [
                      ...prev.outcomeRows,
                      {
                        id: `outc_${Date.now()}`,
                        indicator: '',
                        targetPercent: 85,
                        schoolPercent: 90,
                        parentPercent: 90
                      }
                    ]
                  }))
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> เพิ่มตัวชี้วัดผลลัพธ์
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2 text-left">ตัวชี้วัดด้านผลลัพธ์หรือคุณค่า</th>
                    <th className="px-3 py-2 text-right w-24">เป้าหมาย (%)</th>
                    <th className="px-3 py-2 text-right w-24">โรงเรียน (%)</th>
                    <th className="px-3 py-2 text-right w-24">ผู้ปกครอง (%)</th>
                    <th className="px-3 py-2 text-right w-24">เฉลี่ย (%)</th>
                    <th className="px-2 py-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {ev.outcomeRows.map((row: EvaluationOutcomeRow) => (
                    <tr key={row.id}>
                      <td className="p-2">
                        <input
                          type="text"
                          value={row.indicator}
                          onChange={(e) =>
                            setEv((prev) => ({
                              ...prev,
                              outcomeRows: prev.outcomeRows.map((r) =>
                                r.id === row.id ? { ...r, indicator: e.target.value } : r
                              )
                            }))
                          }
                          className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          value={row.targetPercent}
                          onChange={(e) =>
                            setEv((prev) => ({
                              ...prev,
                              outcomeRows: prev.outcomeRows.map((r) =>
                                r.id === row.id
                                  ? { ...r, targetPercent: Number(e.target.value) || 0 }
                                  : r
                              )
                            }))
                          }
                          className="w-full px-2 py-1.5 text-xs text-right tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          value={row.schoolPercent}
                          onChange={(e) =>
                            setEv((prev) => ({
                              ...prev,
                              outcomeRows: prev.outcomeRows.map((r) =>
                                r.id === row.id
                                  ? { ...r, schoolPercent: Number(e.target.value) || 0 }
                                  : r
                              )
                            }))
                          }
                          className="w-full px-2 py-1.5 text-xs text-right tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          value={row.parentPercent}
                          onChange={(e) =>
                            setEv((prev) => ({
                              ...prev,
                              outcomeRows: prev.outcomeRows.map((r) =>
                                r.id === row.id
                                  ? { ...r, parentPercent: Number(e.target.value) || 0 }
                                  : r
                              )
                            }))
                          }
                          className="w-full px-2 py-1.5 text-xs text-right tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                      </td>
                      <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                        {computeOutcomeRowAverage(row).toFixed(2)}
                      </td>
                      <td className="p-2 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setEv((prev) => ({
                              ...prev,
                              outcomeRows: prev.outcomeRows.filter((r) => r.id !== row.id)
                            }))
                          }
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 dark:bg-slate-800/50 font-bold tabular-nums">
                    <td className="px-3 py-2 text-right">เฉลี่ยรวมทั้งโครงการ</td>
                    <td className="px-3 py-2 text-right">{outcomeStats.targetAvg.toFixed(2)}</td>
                    <td colSpan={2} className="px-3 py-2 text-center text-indigo-700 dark:text-indigo-300">
                      เกณฑ์ สช.: ระดับ {outcomeStats.opecQuality.level} ({outcomeStats.opecQuality.label})
                    </td>
                    <td className="px-3 py-2 text-right">{outcomeStats.actualAvg.toFixed(2)}</td>
                    <td></td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* OPEC criteria legend */}
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-semibold text-slate-700 dark:text-slate-300">เกณฑ์ระดับคุณภาพ สช.:</span>
              {OPEC_QUALITY_CRITERIA.map((c) => (
                <span key={c.level} className="tabular-nums">
                  ระดับ {c.level} {c.label} ({c.rangeText}%)
                </span>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">สรุปด้านคุณภาพ (Out Come):</span>
              {(
                [
                  ['very_satisfied', 'พอใจมาก'],
                  ['satisfied', 'น่าพอใจ'],
                  ['needs_improvement', 'ต้องปรับปรุง']
                ] as const
              ).map(([val, lbl]) => (
                <label key={val} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={ev.outcomeSummaryStatus === val}
                    onChange={() => setEv({ ...ev, outcomeSummaryStatus: val })}
                    className="accent-emerald-600"
                  />
                  {lbl}
                </label>
              ))}
            </div>
            <textarea
              rows={2}
              value={ev.outcomeSummaryNote}
              onChange={(e) => setEv({ ...ev, outcomeSummaryNote: e.target.value })}
              placeholder="คำอธิบายสรุปผลด้านคุณภาพ..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>

          {/* Sections 9 & 10 */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              9. การมีส่วนร่วมของหน่วยงานภายนอกหรือชุมชน และ 10. สรุปในภาพรวม
            </h3>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                9. การมีส่วนร่วมของหน่วยงานภายนอกหรือชุมชน (1 บรรทัดต่อ 1 ข้อ)
              </label>
              <textarea
                rows={3}
                value={ev.communityParticipation.join('\n')}
                onChange={(e) =>
                  setEv({ ...ev, communityParticipation: e.target.value.split('\n') })
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  10.1 จุดเด่นของโครงการ/กิจกรรม
                </label>
                <textarea
                  rows={5}
                  value={ev.strengths}
                  onChange={(e) => setEv({ ...ev, strengths: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  10.2 จุดควรพัฒนาของโครงการ/กิจกรรม
                </label>
                <textarea
                  rows={5}
                  value={ev.improvements}
                  onChange={(e) => setEv({ ...ev, improvements: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  10.3 ข้อเสนอแนะเพื่อการพัฒนางานโครงการ
                </label>
                <textarea
                  rows={5}
                  value={ev.recommendations}
                  onChange={(e) => setEv({ ...ev, recommendations: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: APPENDIX & PHOTO GALLERY (2 PER A4 PAGE x 5 PAGES) */}
      {step === 'appendix_photos' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  ประมวลภาพการดำเนินงานโครงการ/กิจกรรม (สูงสุด 10 รูป — จัดพิมพ์อัตโนมัติหน้าละ 2 รูป × 5 หน้า)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  อัปโหลดแล้ว {(ev.photos || []).length}/10 รูป ({Math.ceil((ev.photos || []).length / 2)} หน้า A4)
                </p>
              </div>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => handlePhotoUpload(e.target.files)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={photoBusy || (ev.photos || []).length >= 10}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  {photoBusy ? 'กำลังบีบอัดรูปภาพ...' : 'อัปโหลดภาพกิจกรรม'}
                </button>
              </div>
            </div>

            {(ev.photos || []).length === 0 ? (
              <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                ยังไม่มีภาพกิจกรรม — คลิก &quot;อัปโหลดภาพกิจกรรม&quot; เพื่อเพิ่มรูปภาพ (รองรับ JPG/PNG สูงสุด 10 รูป ระบบจะจัดหน้าละ 2 รูปในหน้าพิมพ์ A4 อัตโนมัติ)
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {ev.photos.map((photo, idx) => (
                  <div
                    key={photo.id}
                    className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        ภาพที่ {idx + 1} · แผ่นที่ {Math.floor(idx / 2) + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setEv((prev) => ({
                            ...prev,
                            photos: prev.photos.filter((p) => p.id !== photo.id)
                          }))
                        }
                        className="text-rose-600 hover:underline text-[11px]"
                      >
                        ลบรูปนี้
                      </button>
                    </div>
                    <img
                      src={photo.dataUrl}
                      alt={photo.caption || `ภาพที่ ${idx + 1}`}
                      className="w-full h-44 object-contain bg-slate-50 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800"
                    />
                    <input
                      type="text"
                      value={photo.caption}
                      onChange={(e) =>
                        setEv((prev) => ({
                          ...prev,
                          photos: prev.photos.map((p) =>
                            p.id === photo.id ? { ...p, caption: e.target.value } : p
                          )
                        }))
                      }
                      placeholder="คำบรรยายใต้ภาพกิจกรรม..."
                      className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Appendix Checklist */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              รายการเอกสารแนบภาคผนวก (ปรากฏอัตโนมัติในสารบัญและหน้าคั่นภาคผนวก)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 text-xs">
              {(
                [
                  ['activityPhotos', 'ประมวลภาพการดำเนินงานโครงการ/กิจกรรม'],
                  ['committeeOrder', 'คำสั่งแต่งตั้งคณะกรรมการดำเนินโครงการ'],
                  ['satisfactionTool', 'เครื่องมือวัดผล: แบบประเมินความพึงพอใจ'],
                  ['questionnaireTool', 'เครื่องมือวัดผล: แบบสอบถาม'],
                  ['observationTool', 'เครื่องมือวัดผล: แบบสังเกต'],
                  ['participantList', 'รายชื่อผู้เข้าร่วมกิจกรรม'],
                  ['speakerInvitation', 'หนังสือเชิญเป็นวิทยากร'],
                  ['supportRequestLetter', 'หนังสือขอความอนุเคราะห์ต่าง ๆ'],
                  ['otherDocuments', 'เอกสารอื่น ๆ']
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(ev.attachments[key])}
                    onChange={(e) =>
                      setEv((prev) => ({
                        ...prev,
                        attachments: { ...prev.attachments, [key]: e.target.checked }
                      }))
                    }
                    className="accent-indigo-600"
                  />
                  <span className="text-slate-700 dark:text-slate-200">{label}</span>
                </label>
              ))}
            </div>
            {ev.attachments.otherDocuments && (
              <input
                type="text"
                value={ev.attachments.otherDocumentsNote}
                onChange={(e) =>
                  setEv((prev) => ({
                    ...prev,
                    attachments: { ...prev.attachments, otherDocumentsNote: e.target.value }
                  }))
                }
                placeholder="ระบุรายละเอียดเอกสารอื่น ๆ..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            )}
          </div>
        </div>
      )}
    </form>
  );
};

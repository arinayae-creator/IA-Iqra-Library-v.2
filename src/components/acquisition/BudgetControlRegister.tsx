import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  FiscalFundBudget,
  PaymentVoucher,
  PurchaseOrder,
  formatThb
} from '../../types/acquisitionFinance';
import {
  buildBudgetRegisterPrintHtml,
  triggerProcurementIframePrint
} from '../../utils/procurementDocumentPrint';

interface BudgetControlRegisterProps {
  fiscalYear: string;
  annualCap: number;
  projectLabel?: string;
  funds: FiscalFundBudget[];
  purchaseOrders: PurchaseOrder[];
  paymentVouchers: PaymentVoucher[];
  operatorName: string;
  onAddFund: () => void;
  onEditFund: (fund: FiscalFundBudget) => void;
  onDeleteFund: (fundId: string) => void;
  onNotify: (msg: string) => void;
}

type SortMode = 'code_asc' | 'category_asc' | 'allocated_desc' | 'remaining_asc' | 'usage_desc';

export const BudgetControlRegister: React.FC<BudgetControlRegisterProps> = ({
  fiscalYear,
  annualCap,
  projectLabel,
  funds,
  purchaseOrders,
  paymentVouchers,
  operatorName,
  onAddFund,
  onEditFund,
  onDeleteFund,
  onNotify
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortMode>('code_asc');
  const [expandedFundId, setExpandedFundId] = useState<string | null>(null);

  const categories = useMemo(
    () => Array.from(new Set(funds.map(f => f.category).filter(Boolean))),
    [funds]
  );

  const filteredAndSortedFunds = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = funds.filter(f => {
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        f.code.toLowerCase().includes(q) ||
        f.name.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        (f.notes || '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'category_asc') {
        const cmp = a.category.localeCompare(b.category, 'th');
        return cmp !== 0 ? cmp : a.code.localeCompare(b.code, 'th', { numeric: true });
      }
      if (sortBy === 'allocated_desc') return b.allocatedAmount - a.allocatedAmount;
      if (sortBy === 'remaining_asc') {
        const remA = a.allocatedAmount - a.committedAmount - a.spentAmount;
        const remB = b.allocatedAmount - b.committedAmount - b.spentAmount;
        return remA - remB;
      }
      if (sortBy === 'usage_desc') {
        const pctA = a.allocatedAmount > 0 ? (a.committedAmount + a.spentAmount) / a.allocatedAmount : 0;
        const pctB = b.allocatedAmount > 0 ? (b.committedAmount + b.spentAmount) / b.allocatedAmount : 0;
        return pctB - pctA;
      }
      return a.code.localeCompare(b.code, 'th', { numeric: true });
    });
  }, [funds, search, categoryFilter, sortBy]);

  const totals = useMemo(() => {
    const allocated = filteredAndSortedFunds.reduce((s, f) => s + f.allocatedAmount, 0);
    const committed = filteredAndSortedFunds.reduce((s, f) => s + f.committedAmount, 0);
    const spent = filteredAndSortedFunds.reduce((s, f) => s + f.spentAmount, 0);
    const remaining = Math.max(0, allocated - committed - spent);
    const pct = allocated > 0 ? ((committed + spent) / allocated) * 100 : 0;

    const allAllocated = funds.reduce((s, f) => s + f.allocatedAmount, 0);
    const unallocated = annualCap - allAllocated;
    return { allocated, committed, spent, remaining, pct, allAllocated, unallocated };
  }, [filteredAndSortedFunds, funds, annualCap]);

  const handlePrintRegister = () => {
    const html = buildBudgetRegisterPrintHtml({
      fiscalYear,
      annualCap,
      funds: filteredAndSortedFunds,
      purchaseOrders,
      paymentVouchers,
      operatorName
    });
    triggerProcurementIframePrint(html, 'iab-budget-register-print-frame');
  };

  const handleExportExcel = () => {
    const rows = filteredAndSortedFunds.map((f, idx) => {
      const used = f.committedAmount + f.spentAmount;
      const remaining = Math.max(0, f.allocatedAmount - used);
      const pct = f.allocatedAmount > 0 ? Number(((used / f.allocatedAmount) * 100).toFixed(2)) : 0;
      return {
        ลำดับ: idx + 1,
        ปีงบประมาณ: f.fiscalYear,
        รหัสงบประมาณ: f.code,
        ประเภทโครงการ: f.category,
        ชื่อหมวดงบประมาณ_ประเภทค่าใช้จ่าย: f.name,
        วงเงินจัดสรร_บาท: f.allocatedAmount,
        ผูกพัน_PO_บาท: f.committedAmount,
        เบิกจ่ายจริง_บาท: f.spentAmount,
        คงเหลือสุทธิ_บาท: remaining,
        อัตราใช้จ่าย_เปอร์เซ็นต์: pct,
        สถานะ: used > f.allocatedAmount ? 'เกินวงเงิน' : pct >= 85 ? 'ใกล้เต็มวงเงิน' : 'ปกติ',
        หมายเหตุ: f.notes || ''
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `BudgetRegister_${fiscalYear}`);
    XLSX.writeFile(wb, `ทะเบียนคุมวงเงินงบประมาณประจำปี_${fiscalYear}.xlsx`);
    onNotify(`ส่งออกทะเบียนคุมวงเงินงบประมาณ พ.ศ. ${fiscalYear} (Excel) เรียบร้อย`);
  };

  return (
    <div className="space-y-4">
      {/* Control Toolbar */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[210px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหารหัสงบประมาณ, ชื่อรายการ, โครงการ..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white dark:focus:bg-slate-900"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-slate-700 dark:text-slate-200 cursor-pointer max-w-[240px]"
          >
            <option value="all">ทุกประเภทโครงการ</option>
            {categories.map(cat => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortMode)}
            className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <option value="code_asc">เรียงตามรหัสงบประมาณ (มาตรฐาน)</option>
            <option value="category_asc">เรียงตามประเภทโครงการ</option>
            <option value="allocated_desc">เรียงตามวงเงินจัดสรร (มาก → น้อย)</option>
            <option value="remaining_asc">เรียงตามคงเหลือสุทธิ (น้อย → มาก)</option>
            <option value="usage_desc">เรียงตามอัตราใช้จ่าย (มาก → น้อย)</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePrintRegister}
            className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" /> พิมพ์ทะเบียนคุม (A4)
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> ส่งออก Excel
          </button>
        </div>
      </div>

      {/* Main Formal Annual Budget Control Register Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              ทะเบียนคุมวงเงินงบประมาณประจำปี พ.ศ. {fiscalYear}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              เรียงลำดับตามรหัสหมวดงบประมาณมาตรฐาน · คลิกที่แถวหรือลูกศรเพื่อตรวจสอบรายการเคลื่อนไหว (PO / ใบสำคัญจ่าย) รายหมวด
            </p>
          </div>
          <div className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
            แสดง {filteredAndSortedFunds.length} จาก {funds.length} รายการ
          </div>
        </div>

        {funds.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              ยังไม่มีหมวดงบประมาณในปีงบประมาณ พ.ศ. {fiscalYear}
            </p>
            <button
              type="button"
              onClick={onAddFund}
              className="px-4 py-2 bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> เพิ่มหมวดงบประมาณ / ประเภทค่าใช้จ่ายแรก
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-800/70 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-3 text-center w-12">ลำดับ</th>
                  <th className="py-3 px-3 whitespace-nowrap">รหัสงบประมาณ</th>
                  <th className="py-3 px-3 min-w-[230px]">ประเภทโครงการ / รายการงบประมาณ</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">วงเงินจัดสรร (฿)</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">ผูกพัน PO (฿)</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">เบิกจ่ายจริง (฿)</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">คงเหลือสุทธิ (฿)</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap w-32">ใช้ไป (%)</th>
                  <th className="py-3 px-3 whitespace-nowrap">สถานะ</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filteredAndSortedFunds.map((fund, index) => {
                  const used = fund.committedAmount + fund.spentAmount;
                  const remaining = Math.max(0, fund.allocatedAmount - used);
                  const rawPct = fund.allocatedAmount > 0 ? (used / fund.allocatedAmount) * 100 : 0;
                  const clampedPct = Math.min(100, rawPct);
                  const spentPct = fund.allocatedAmount > 0 ? Math.min(100, (fund.spentAmount / fund.allocatedAmount) * 100) : 0;
                  const committedPct = Math.max(0, clampedPct - spentPct);

                  const linkedPos = purchaseOrders
                    .filter(p => p.fundId === fund.id && p.status !== 'cancelled')
                    .sort((a, b) => a.orderDate.localeCompare(b.orderDate));
                  const hasAnyPo = purchaseOrders.some(p => p.fundId === fund.id);
                  const isExpanded = expandedFundId === fund.id;

                  const statusLabel =
                    used > fund.allocatedAmount
                      ? { text: 'เกินวงเงิน', tone: 'text-rose-600 dark:text-rose-400' }
                      : rawPct >= 95
                        ? { text: 'เต็มวงเงิน', tone: 'text-rose-600 dark:text-rose-400' }
                        : rawPct >= 80
                          ? { text: 'ใกล้เต็มวงเงิน', tone: 'text-amber-700 dark:text-amber-300' }
                          : { text: 'ปกติ', tone: 'text-emerald-700 dark:text-emerald-300' };

                  return (
                    <React.Fragment key={fund.id}>
                      <tr className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition">
                        <td className="py-3 px-3 text-center font-mono text-slate-500 dark:text-slate-400 tabular-nums align-top">
                          {index + 1}
                        </td>
                        <td className="py-3 px-3 align-top">
                          <button
                            type="button"
                            onClick={() => setExpandedFundId(isExpanded ? null : fund.id)}
                            className="inline-flex items-center gap-1 font-mono font-bold text-slate-900 dark:text-slate-100 hover:text-indigo-700 dark:hover:text-indigo-300 cursor-pointer whitespace-nowrap"
                            title="คลิกดูรายการเคลื่อนไหวทะเบียนคุม"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            <span>{fund.code}</span>
                          </button>
                        </td>
                        <td className="py-3 px-3 align-top">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{fund.name}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {fund.category}
                            {linkedPos.length > 0 && ` · ${linkedPos.length} ใบสั่งซื้อ`}
                            {fund.notes ? ` · ${fund.notes}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums align-top">
                          {formatThb(fund.allocatedAmount)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-indigo-700 dark:text-indigo-300 tabular-nums align-top">
                          {formatThb(fund.committedAmount)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums align-top">
                          {formatThb(fund.spentAmount)}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono font-bold tabular-nums align-top ${
                            remaining <= 5000
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {formatThb(remaining)}
                        </td>
                        <td className="py-3 px-3 align-top">
                          <div className="flex flex-col items-end gap-1">
                            <span
                              className={`font-mono font-bold tabular-nums ${
                                rawPct >= 85
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {rawPct.toFixed(1)}%
                            </span>
                            <div className="w-24 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                              <div className="bg-emerald-600 h-full" style={{ width: `${spentPct}%` }} />
                              <div className="bg-indigo-500 h-full" style={{ width: `${committedPct}%` }} />
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <span className={`font-semibold ${statusLabel.tone}`}>{statusLabel.text}</span>
                        </td>
                        <td className="py-3 px-3 text-right align-top whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onEditFund(fund)}
                              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer transition"
                              title="แก้ไขวงเงินงบประมาณ"
                              aria-label="แก้ไขวงเงินงบประมาณ"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {!hasAnyPo && (
                              <button
                                type="button"
                                onClick={() => onDeleteFund(fund.id)}
                                className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md cursor-pointer transition"
                                title="ลบหมวดงบประมาณ"
                                aria-label="ลบหมวดงบประมาณ"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* Expandable Budget Transaction Ledger */}
                      {isExpanded && (
                        <tr className="bg-slate-50/70 dark:bg-slate-950/60">
                          <td colSpan={10} className="px-6 py-3.5 border-t border-slate-100 dark:border-slate-800">
                            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-2">
                              รายการเคลื่อนไหวทะเบียนคุม · {fund.code} ({fund.name})
                            </div>
                            {linkedPos.length === 0 ? (
                              <div className="text-xs text-slate-400 py-1">
                                ยังไม่มีรายการผูกพันใบสั่งซื้อ (PO) หรือการเบิกจ่ายในหมวดงบนี้
                              </div>
                            ) : (
                              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900">
                                <table className="w-full text-left border-collapse text-[11px]">
                                  <thead>
                                    <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700/80 text-slate-500 dark:text-slate-400">
                                      <th className="py-2 px-3">วันที่</th>
                                      <th className="py-2 px-3">เลขที่เอกสาร PO / PV</th>
                                      <th className="py-2 px-3">ผู้ขาย / รายการ</th>
                                      <th className="py-2 px-3 text-right">ผูกพัน PO (฿)</th>
                                      <th className="py-2 px-3 text-right">เบิกจ่ายจริง (฿)</th>
                                      <th className="py-2 px-3">สถานะ</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {linkedPos.map(po => {
                                      const pv = paymentVouchers.find(v => v.poId === po.id);
                                      const isPaid = Boolean(pv);
                                      const committedVal = !isPaid && (po.status === 'ordered' || po.status === 'received') ? po.netTotal : 0;
                                      const paidVal = pv ? pv.amount : 0;
                                      return (
                                        <tr key={po.id}>
                                          <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                            {pv?.paymentDate || po.orderDate}
                                          </td>
                                          <td className="py-2 px-3 font-mono">
                                            <span className="font-semibold text-slate-900 dark:text-slate-100">{po.poNumber}</span>
                                            {pv && <span className="text-emerald-700 dark:text-emerald-300"> · {pv.voucherNo}</span>}
                                            {po.substituteReceiptNo && (
                                              <span className="text-indigo-600 dark:text-indigo-400"> · {po.substituteReceiptNo}</span>
                                            )}
                                          </td>
                                          <td className="py-2 px-3 text-slate-700 dark:text-slate-200">
                                            {po.vendorName} ({po.items.length} รายการ)
                                          </td>
                                          <td className="py-2 px-3 text-right font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                                            {committedVal > 0 ? formatThb(committedVal) : '-'}
                                          </td>
                                          <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                                            {paidVal > 0 ? formatThb(paidVal) : '-'}
                                          </td>
                                          <td className="py-2 px-3 font-semibold">
                                            {isPaid ? (
                                              <span className="text-emerald-700 dark:text-emerald-300">ตัดจ่ายแล้ว</span>
                                            ) : po.status === 'ordered' || po.status === 'received' ? (
                                              <span className="text-indigo-700 dark:text-indigo-300">ผูกพันงบ</span>
                                            ) : po.status === 'approved' ? (
                                              <span className="text-sky-700 dark:text-sky-300">อนุมัติแล้ว (รอสั่งซื้อ)</span>
                                            ) : (
                                              <span className="text-amber-700 dark:text-amber-300">รออนุมัติ</span>
                                            )}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 dark:bg-slate-800/80 border-t-2 border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <td colSpan={3} className="py-3.5 px-3 text-right">
                    รวมยอดทะเบียนคุมงบประมาณ ({filteredAndSortedFunds.length} รายการ)
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums">{formatThb(totals.allocated)}</td>
                  <td className="py-3.5 px-3 text-right font-mono text-indigo-700 dark:text-indigo-300 tabular-nums">
                    {formatThb(totals.committed)}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {formatThb(totals.spent)}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums">{formatThb(totals.remaining)}</td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums">{totals.pct.toFixed(1)}%</td>
                  <td colSpan={2} className="py-3.5 px-3 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    หน่วย: บาท (THB)
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Annual Budget Cap Reconciliation Bar */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <div>
              <span className="text-slate-500 dark:text-slate-400">
                เพดานงบประจำปี {fiscalYear}
                {projectLabel ? ` (${projectLabel})` : ''}:{' '}
              </span>
              <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                ฿{formatThb(annualCap)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">จัดสรรเข้าหมวดรวม: </span>
              <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                ฿{formatThb(totals.allAllocated)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">วงเงินคงเหลือรอจัดสรร: </span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  totals.unallocated < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                ฿{formatThb(totals.unallocated)}
              </span>
            </div>
          </div>
          {totals.unallocated < 0 && (
            <div className="text-rose-600 dark:text-rose-400 font-semibold inline-flex items-center gap-1">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>ยอดจัดสรรรวมเกินเพดานงบประจำปีที่กำหนด</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

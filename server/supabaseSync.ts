import { supabase } from '../supabaseClient';
import { fetchSystemAdminAuditLogs, upsertSystemAdminAuditLogs } from './highVolumeLogsStore';

const VALID_CONFIG_KEY_RE = /^[a-z0-9_]{1,64}$/;

function isValidKey(key: string): boolean {
  return typeof key === 'string' && VALID_CONFIG_KEY_RE.test(key);
}

function toIsoDate(val: unknown): string | null {
  if (!val) return null;
  const raw = String(val).trim();
  if (!raw) return null;
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    let year = parseInt(isoMatch[1], 10);
    if (year > 2400) year -= 543;
    return `${String(year).padStart(4, '0')}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function toIsoDateTime(val: unknown): string | null {
  if (!val) return null;
  const raw = String(val).trim();
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    const dateOnly = toIsoDate(raw);
    return dateOnly ? `${dateOnly}T00:00:00.000Z` : null;
  }
  return d.toISOString();
}

function num(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function str(val: unknown, maxLen?: number): string {
  const s = val === null || val === undefined ? '' : String(val);
  return maxLen && s.length > maxLen ? s.slice(0, maxLen) : s;
}

function optStr(val: unknown, maxLen?: number): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val);
  if (!s.trim()) return null;
  return maxLen && s.length > maxLen ? s.slice(0, maxLen) : s;
}

async function replaceTableRows(
  table: string,
  rows: Record<string, unknown>[],
  pkColumn: string
): Promise<boolean> {
  if (!supabase) return false;
  try {
    // Delete rows no longer present or replace cleanly
    const { error: delErr } = await supabase.from(table).delete().not(pkColumn, 'is', null);
    if (delErr) {
      // Table may not exist yet (42P01 / PGRST205) — skip gracefully
      return false;
    }
    if (rows.length === 0) return true;
    const CHUNK = 100;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const { error: insErr } = await supabase
        .from(table)
        .upsert(rows.slice(i, i + CHUNK), { onConflict: pkColumn });
      if (insErr) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function upsertSingleRow(
  table: string,
  row: Record<string, unknown>,
  onConflict = 'id'
): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { error } = await supabase.from(table).upsert([row], { onConflict });
    return !error;
  } catch {
    return false;
  }
}

async function syncProcurementToSupabase(data: any): Promise<void> {
  if (!data || typeof data !== 'object' || !supabase) return;
  const nowIso = new Date().toISOString();

  // A1. Annual budget caps (merge legacy annualBudgetCaps + per-project projectAnnualBudgetCaps)
  const hasProjectCaps = data.projectAnnualBudgetCaps && typeof data.projectAnnualBudgetCaps === 'object';
  const hasAnnualCaps = data.annualBudgetCaps && typeof data.annualBudgetCaps === 'object';
  if (hasProjectCaps || hasAnnualCaps) {
    const capMap = new Map<string, Record<string, unknown>>();
    if (hasAnnualCaps) {
      for (const [key, val] of Object.entries(data.annualBudgetCaps)) {
        if (val && typeof val === 'object') {
          for (const [projectName, amount] of Object.entries(val as Record<string, unknown>)) {
            const fy = str(key, 10);
            const proj = str(projectName, 255);
            capMap.set(`${fy}::${proj}`, {
              fiscal_year: fy,
              project_name: proj,
              cap_amount: num(amount),
              updated_at: nowIso,
            });
          }
        } else {
          const parts = String(key).split('::');
          const fy = str(parts[0] || '2569', 10);
          const proj = str(parts[1] || 'งบประมาณรวมประจำปี', 255);
          capMap.set(`${fy}::${proj}`, {
            fiscal_year: fy,
            project_name: proj,
            cap_amount: num(val),
            updated_at: nowIso,
          });
        }
      }
    }
    if (hasProjectCaps) {
      for (const [fyKey, byProject] of Object.entries(data.projectAnnualBudgetCaps)) {
        if (!byProject || typeof byProject !== 'object') continue;
        for (const [projectName, amount] of Object.entries(byProject as Record<string, unknown>)) {
          const fy = str(fyKey, 10);
          const proj = str(projectName, 255);
          capMap.set(`${fy}::${proj}`, {
            fiscal_year: fy,
            project_name: proj,
            cap_amount: num(amount),
            updated_at: nowIso,
          });
        }
      }
    }
    const capRows = Array.from(capMap.values());
    try {
      const { error: delErr } = await supabase.from('acq_annual_budget_caps').delete().neq('fiscal_year', '__none__');
      if (!delErr && capRows.length > 0) {
        await supabase.from('acq_annual_budget_caps').upsert(capRows, { onConflict: 'fiscal_year,project_name' });
      }
    } catch {}
  }

  // A2. Fiscal funds
  if (Array.isArray(data.funds)) {
    const rows = data.funds
      .filter((f: any) => f?.id)
      .map((f: any) => ({
        id: str(f.id, 64),
        fiscal_year: str(f.fiscalYear || '2569', 10),
        code: str(f.code || f.id, 64),
        name: str(f.name || '', 255),
        project_category: str(f.category || f.projectCategory || 'ทั่วไป', 255),
        allocated_amount: num(f.allocatedAmount),
        committed_amount: num(f.committedAmount),
        spent_amount: num(f.spentAmount),
        notes: optStr(f.notes),
        updated_at: nowIso,
      }));
    await replaceTableRows('acq_fiscal_funds', rows, 'id');
  }

  // A3 & A4. Purchase orders + line items
  if (Array.isArray(data.purchaseOrders)) {
    const poRows: Record<string, unknown>[] = [];
    const itemRows: Record<string, unknown>[] = [];
    for (const po of data.purchaseOrders) {
      if (!po?.id) continue;
      poRows.push({
        id: str(po.id, 64),
        po_number: str(po.poNumber || po.id, 64),
        fiscal_year: str(po.fiscalYear || '2569', 10),
        vendor_name: str(po.vendorName || '', 255),
        vendor_contact: optStr(po.vendorContact, 255),
        fund_id: str(po.fundId || '', 64),
        fund_name: str(po.fundName || '', 255),
        order_date: toIsoDate(po.orderDate) || toIsoDate(new Date()),
        expected_date: toIsoDate(po.expectedDate),
        status: str(po.status || 'pending_approval', 32),
        subtotal: num(po.subtotal),
        discount_total: num(po.discountTotal),
        net_total: num(po.netTotal),
        notes: optStr(po.notes),
        created_by: str(po.createdBy || 'เจ้าหน้าที่จัดหา', 120),
        approved_by: optStr(po.approvedBy, 120),
        approved_at: toIsoDateTime(po.approvedAt),
        receipt_image_name: optStr(po.receiptImageName, 255),
        receipt_image_mime_type: optStr(po.receiptImageMimeType, 100),
        receipt_image_data_url: optStr(po.receiptStoragePath || po.receiptImageDataUrl),
        vendor_logo_data_url: optStr(po.vendorLogoDataUrl),
        vendor_header_name: optStr(po.vendorHeaderName, 255),
        vendor_header_address: optStr(po.vendorHeaderAddress),
        vendor_header_contact: optStr(po.vendorHeaderContact, 255),
        substitute_receipt_id: optStr(po.substituteReceiptId, 64),
        substitute_receipt_no: optStr(po.substituteReceiptNo, 64),
        updated_at: nowIso,
      });

      const items = Array.isArray(po.items) ? po.items : [];
      items.forEach((it: any, idx: number) => {
        itemRows.push({
          id: str(it?.id || `${po.id}_item_${idx + 1}`, 64),
          po_id: str(po.id, 64),
          line_order: idx + 1,
          title: str(it?.title || '', 500),
          author: optStr(it?.author, 255),
          isbn: optStr(it?.isbn, 64),
          quantity: Math.max(0, Math.round(num(it?.quantity, 1))),
          unit_price: num(it?.unitPrice),
          discount_percent: num(it?.discountPercent),
          line_total: num(it?.lineTotal),
        });
      });
    }
    try {
      await supabase.from('acq_purchase_order_items').delete().not('id', 'is', null);
    } catch {}
    const poOk = await replaceTableRows('acq_purchase_orders', poRows, 'id');
    if (poOk && itemRows.length > 0) {
      await replaceTableRows('acq_purchase_order_items', itemRows, 'id');
    }
  }

  // A5. Goods receipts
  if (Array.isArray(data.goodsReceipts)) {
    const rows = data.goodsReceipts
      .filter((gr: any) => gr?.id)
      .map((gr: any) => ({
        id: str(gr.id, 64),
        receipt_no: str(gr.receiptNo || gr.id, 64),
        po_id: str(gr.poId || '', 64),
        po_number: str(gr.poNumber || '', 64),
        delivery_note_no: str(gr.deliveryNoteNo || '', 120),
        vendor_name: str(gr.vendorName || '', 255),
        received_date: toIsoDate(gr.receivedDate) || toIsoDate(new Date()),
        received_by: str(gr.receivedBy || '', 120),
        total_qty_received: Math.max(0, Math.round(num(gr.totalQtyReceived))),
        receipt_condition: str(gr.condition || gr.receiptCondition || 'complete', 64),
        items_summary: optStr(gr.itemsSummary),
        notes: optStr(gr.notes),
        receipt_image_name: optStr(gr.receiptImageName, 255),
        receipt_image_mime_type: optStr(gr.receiptImageMimeType, 100),
        receipt_image_data_url: optStr(gr.receiptStoragePath || gr.receiptImageDataUrl),
        updated_at: nowIso,
      }));
    await replaceTableRows('acq_goods_receipts', rows, 'id');
  }

  // A6. Vendor invoices
  if (Array.isArray(data.vendorInvoices)) {
    const rows = data.vendorInvoices
      .filter((inv: any) => inv?.id)
      .map((inv: any) => ({
        id: str(inv.id, 64),
        invoice_no: str(inv.invoiceNo || inv.id, 64),
        po_id: str(inv.poId || '', 64),
        po_number: str(inv.poNumber || '', 64),
        delivery_note_no: optStr(inv.deliveryNoteNo, 120),
        vendor_name: str(inv.vendorName || '', 255),
        invoice_date: toIsoDate(inv.invoiceDate) || toIsoDate(new Date()),
        due_date: toIsoDate(inv.dueDate),
        amount_before_vat: num(inv.amountBeforeVat),
        vat_amount: num(inv.vatAmount),
        net_amount: num(inv.netAmount),
        status: inv.status === 'paid' ? 'paid' : 'unpaid',
        notes: optStr(inv.notes),
        updated_at: nowIso,
      }));
    await replaceTableRows('acq_vendor_invoices', rows, 'id');
  }

  // A7. Payment vouchers
  if (Array.isArray(data.paymentVouchers)) {
    const rows = data.paymentVouchers
      .filter((pv: any) => pv?.id)
      .map((pv: any) => ({
        id: str(pv.id, 64),
        voucher_no: str(pv.voucherNo || pv.id, 64),
        invoice_id: optStr(pv.invoiceId, 64),
        invoice_no: optStr(pv.invoiceNo, 64),
        po_id: str(pv.poId || '', 64),
        po_number: str(pv.poNumber || '', 64),
        vendor_name: str(pv.vendorName || '', 255),
        payment_date: toIsoDate(pv.paymentDate) || toIsoDate(new Date()),
        payment_method: str(pv.paymentMethod || pv.method || 'transfer', 64),
        reference_no: optStr(pv.referenceNo, 120),
        amount: num(pv.amount),
        paid_by: str(pv.paidBy || '', 120),
        proof_file_name: optStr(pv.proofFileName, 255),
        proof_mime_type: optStr(pv.proofMimeType, 100),
        proof_data_url: optStr(pv.proofStoragePath || pv.proofDataUrl),
        substitute_receipt_id: optStr(pv.substituteReceiptId, 64),
        substitute_receipt_no: optStr(pv.substituteReceiptNo, 64),
        notes: optStr(pv.notes),
        updated_at: nowIso,
      }));
    await replaceTableRows('acq_payment_vouchers', rows, 'id');
  }

  // A8 & A9. Substitute receipts + items
  if (Array.isArray(data.substituteReceipts)) {
    const srRows: Record<string, unknown>[] = [];
    const sriRows: Record<string, unknown>[] = [];
    for (const sr of data.substituteReceipts) {
      if (!sr?.id) continue;
      srRows.push({
        id: str(sr.id, 64),
        receipt_no: str(sr.receiptNo || sr.id, 64),
        fiscal_year: str(sr.fiscalYear || '2569', 10),
        po_id: optStr(sr.poId, 64),
        po_number: optStr(sr.poNumber, 64),
        payment_voucher_id: optStr(sr.paymentVoucherId, 64),
        payment_voucher_no: optStr(sr.paymentVoucherNo, 64),
        receipt_date: toIsoDate(sr.receiptDate) || toIsoDate(new Date()),
        vendor_logo_data_url: optStr(sr.vendorLogoDataUrl),
        vendor_header_name: optStr(sr.vendorHeaderName, 255),
        vendor_header_address: optStr(sr.vendorHeaderAddress),
        vendor_header_contact: optStr(sr.vendorHeaderContact, 255),
        payee_name: str(sr.payeeName || '', 255),
        payee_id_card: optStr(sr.payeeIdCard, 64),
        payee_address: optStr(sr.payeeAddress),
        payee_phone: optStr(sr.payeePhone, 64),
        payment_method: str(sr.paymentMethod || 'cash', 64),
        payment_method_label: optStr(sr.paymentMethodLabel, 120),
        total_amount: num(sr.totalAmount),
        reason: optStr(sr.reason),
        payer_name: optStr(sr.payerName, 120),
        approver_name: optStr(sr.approverName, 120),
        notes: optStr(sr.notes),
        updated_at: nowIso,
      });

      const items = Array.isArray(sr.items) ? sr.items : [];
      items.forEach((it: any, idx: number) => {
        sriRows.push({
          id: str(it?.id || `${sr.id}_item_${idx + 1}`, 64),
          substitute_receipt_id: str(sr.id, 64),
          line_order: idx + 1,
          description: str(it?.description || '', 500),
          quantity: num(it?.quantity, 1),
          unit: optStr(it?.unit, 64) || 'เล่ม',
          unit_price: num(it?.unitPrice),
          amount: num(it?.amount),
        });
      });
    }
    try {
      await supabase.from('acq_substitute_receipt_items').delete().not('id', 'is', null);
    } catch {}
    const srOk = await replaceTableRows('acq_substitute_receipts', srRows, 'id');
    if (srOk && sriRows.length > 0) {
      await replaceTableRows('acq_substitute_receipt_items', sriRows, 'id');
    }
  }
}

async function syncCashflowToSupabase(data: any): Promise<void> {
  if (!data || typeof data !== 'object' || !supabase) return;
  const nowIso = new Date().toISOString();

  if (Array.isArray(data.entries)) {
    const rows = data.entries
      .filter((e: any) => e?.id)
      .map((e: any) => ({
        id: str(e.id, 80),
        entry_type: e.type === 'expense' ? 'expense' : 'income',
        entry_date: toIsoDate(e.date) || toIsoDate(new Date()),
        document_date: toIsoDate(e.documentDate),
        document_no: optStr(e.documentNo, 120),
        category: str(e.category || 'อื่นๆ', 160),
        item_type: optStr(e.itemType, 160),
        title: str(e.title || '', 500),
        reference_no: optStr(e.referenceNo, 120),
        payment_method: str(e.paymentMethod || 'cash', 32),
        payment_method_label: optStr(e.paymentMethodLabel, 120),
        amount: num(e.amount),
        fund_id: optStr(e.fundId, 64),
        linked_receipt_id: optStr(e.linkedReceiptId, 64),
        linked_po_id: optStr(e.linkedPoId, 64),
        linked_member_account_key: optStr(e.linkedMemberAccountKey, 120),
        member_mbrid: e.memberMbrid !== undefined && e.memberMbrid !== null ? Math.round(num(e.memberMbrid)) : null,
        member_barcode: optStr(e.memberBarcode, 64),
        member_name: optStr(e.memberName, 255),
        member_department: optStr(e.memberDepartment, 160),
        attachment_name: optStr(e.attachmentName, 255),
        attachment_mime_type: optStr(e.attachmentMimeType, 100),
        attachment_data_url: optStr(e.attachmentDataUrl),
        recorded_by: str(e.recordedBy || 'เจ้าหน้าที่การเงิน', 120),
        notes: optStr(e.notes),
        is_voided: Boolean(e.isVoided),
        updated_at: nowIso,
      }));
    await replaceTableRows('fin_cashflow_entries', rows, 'id');
  }

  if (Array.isArray(data.closings)) {
    const rows = data.closings
      .filter((c: any) => c?.id)
      .map((c: any) => ({
        id: str(c.id, 64),
        closing_date: toIsoDate(c.closingDate) || toIsoDate(new Date()),
        opening_float: num(c.openingFloat),
        expected_cash_income: num(c.expectedCashIncome),
        expected_cash_expense: num(c.expectedCashExpense),
        expected_transfer_income: num(c.expectedTransferIncome),
        expected_transfer_expense: num(c.expectedTransferExpense),
        expected_net_transfer: num(c.expectedNetTransfer),
        expected_expense: num(c.expectedExpense),
        counted_drawer_cash: num(c.countedDrawerCash),
        counted_bank_transfer: num(c.countedBankTransfer),
        cash_variance: num(c.cashVariance),
        transfer_variance: num(c.transferVariance),
        variance: num(c.variance),
        receipt_count: Math.max(0, Math.round(num(c.receiptCount))),
        closed_by: str(c.closedBy || '', 120),
        closed_at: toIsoDateTime(c.closedAt) || nowIso,
        notes: optStr(c.notes),
      }));
    await replaceTableRows('fin_daily_cash_closings', rows, 'id');
  }

  if (Array.isArray(data.fineSummaryArchives)) {
    const rows = data.fineSummaryArchives
      .filter((a: any) => a?.id)
      .map((a: any) => ({
        id: str(a.id, 64),
        doc_no: str(a.docNo || a.id, 64),
        title: str(a.title || '', 255),
        start_date: toIsoDate(a.startDate) || toIsoDate(new Date()),
        end_date: toIsoDate(a.endDate) || toIsoDate(new Date()),
        category_filter: optStr(a.categoryFilter, 120),
        created_at: toIsoDateTime(a.createdAt) || nowIso,
        created_by: str(a.createdBy || '', 120),
        total_amount: num(a.totalAmount),
        record_count: Math.max(0, Math.round(num(a.recordCount))),
        notes: optStr(a.notes),
        records_json: a.records || [],
      }));
    await replaceTableRows('fin_fine_summary_archives', rows, 'id');
  }
}

async function syncBillingPosToSupabase(data: any): Promise<void> {
  if (!data || typeof data !== 'object' || !supabase) return;
  const nowIso = new Date().toISOString();

  if (Array.isArray(data.notices)) {
    const rows = data.notices
      .filter((n: any) => n?.id)
      .map((n: any) => ({
        id: str(n.id, 64),
        notice_no: str(n.noticeNo || n.id, 64),
        member_mbrid: n.memberMbrid !== undefined && n.memberMbrid !== null ? Math.round(num(n.memberMbrid)) : null,
        member_barcode: str(n.memberBarcode || '', 64),
        member_name: str(n.memberName || '', 255),
        member_class: optStr(n.memberClass, 120),
        reason_type: str(n.reasonType || 'other', 32),
        account_category: optStr(n.accountCategory, 160),
        incident_subtype: n.incidentSubtype === 'lost' || n.incidentSubtype === 'damaged' ? n.incidentSubtype : null,
        book_title: optStr(n.bookTitle, 500),
        books_json: n.books || null,
        overdue_days: Math.max(0, Math.round(num(n.overdueDays))),
        overdue_fine_amount: num(n.overdueFineAmount),
        book_replacement_amount: num(n.bookReplacementAmount),
        processing_fee: num(n.processingFee),
        compensation_option: optStr(n.compensationOption, 32),
        librarian_name: optStr(n.librarianName, 120),
        description: str(n.description || ''),
        original_amount: num(n.originalAmount),
        waived_amount: num(n.waivedAmount),
        net_amount: num(n.netAmount),
        status: str(n.status || 'unpaid', 32),
        created_at: toIsoDateTime(n.createdAt) || nowIso,
        due_date: toIsoDate(n.dueDate) || toIsoDate(new Date()),
        receipt_no: optStr(n.receiptNo, 64),
        backend_fine_id: optStr(n.backendFineId, 64),
        waiver_reason: optStr(n.waiverReason),
        approved_by: optStr(n.approvedBy, 120),
        payload_json: n,
      }));
    await replaceTableRows('fin_billing_notices', rows, 'id');
  }

  if (Array.isArray(data.receipts)) {
    const rows = data.receipts
      .filter((r: any) => r?.id)
      .map((r: any) => ({
        id: str(r.id, 64),
        receipt_no: str(r.receiptNo || r.id, 64),
        notice_id: optStr(r.noticeId, 64),
        notice_no: optStr(r.noticeNo, 64),
        payer_name: str(r.payerName || '', 255),
        payer_code: str(r.payerCode || '', 64),
        payer_class: optStr(r.payerClass, 120),
        account_category: optStr(r.accountCategory, 160),
        items_json: r.items || [],
        total_amount: num(r.totalAmount),
        payment_method: str(r.paymentMethod || 'cash', 32),
        payment_method_label: optStr(r.paymentMethodLabel, 120),
        receipt_format: str(r.format || 'paper', 32),
        issued_at: toIsoDateTime(r.issuedAt) || nowIso,
        issued_by: str(r.issuedBy || '', 120),
        status: str(r.status || 'issued', 32),
        notes: optStr(r.notes),
        void_reason: optStr(r.voidReason),
        voided_by: optStr(r.voidedBy, 120),
        voided_at: toIsoDateTime(r.voidedAt),
      }));
    await replaceTableRows('fin_receipts', rows, 'id');
  }

  if (Array.isArray(data.auditLogs)) {
    const rows = data.auditLogs
      .filter((l: any) => l?.id)
      .map((l: any) => ({
        id: str(l.id, 64),
        action_type: str(l.actionType || 'void_receipt', 32),
        document_no: str(l.documentNo || '', 64),
        target_name: str(l.targetName || '', 255),
        original_amount: num(l.originalAmount),
        adjusted_amount: num(l.adjustedAmount),
        reason: str(l.reason || ''),
        approved_by: str(l.approvedBy || '', 120),
        logged_at: toIsoDateTime(l.timestamp || l.loggedAt) || nowIso,
      }));
    await replaceTableRows('fin_void_waiver_audit_logs', rows, 'id');
  }
}

async function syncBudgetDocumentsToSupabase(data: any): Promise<void> {
  const docs = Array.isArray(data) ? data : Array.isArray(data?.documents) ? data.documents : null;
  if (!docs) return;
  const nowIso = new Date().toISOString();
  const rows = docs
    .filter((d: any) => d?.id)
    .map((d: any) => ({
      id: str(d.id, 64),
      fiscal_year: str(d.fiscalYear || '2569', 10),
      category: str(d.category || 'budget_doc', 64),
      document_no: str(d.documentNo || d.id, 120),
      document_date: toIsoDate(d.documentDate) || toIsoDate(new Date()),
      title: str(d.title || '', 500),
      department: optStr(d.department, 160),
      reference_no: optStr(d.referenceNo, 120),
      amount: d.amount !== undefined && d.amount !== null ? num(d.amount) : null,
      notes: optStr(d.notes),
      file_name: optStr(d.fileName, 255),
      file_mime_type: optStr(d.fileMimeType, 100),
      file_data_url: optStr(d.fileDataUrl),
      file_size: d.fileSize !== undefined && d.fileSize !== null ? Math.round(num(d.fileSize)) : null,
      uploaded_by: str(d.uploadedBy || 'เจ้าหน้าที่การเงิน', 120),
      uploaded_at: toIsoDateTime(d.uploadedAt) || nowIso,
    }));
  await replaceTableRows('acq_budget_documents', rows, 'id');
}

async function syncAcqMasterSettingsToSupabase(data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;
  await upsertSingleRow('acq_master_settings', {
    id: 1,
    receipt_conditions_json: data.receiptConditions || [],
    account_categories_json: data.accountCategories || [],
    expense_categories_json: data.expenseCategories || [],
    budget_categories_json: data.budgetCategories || [],
    payment_methods_json: data.paymentMethods || [],
    updated_at: new Date().toISOString(),
  });
}

async function syncFinanceReportSettingsToSupabase(data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;
  await upsertSingleRow('fin_report_settings', {
    id: 1,
    default_opening_float: num(data.defaultOpeningFloat, 1000),
    variance_alert_threshold: num(data.varianceAlertThreshold, 0),
    require_note_on_variance: data.requireNoteOnVariance !== false,
    auto_sync_member_fines: data.autoSyncMemberFines !== false,
    fine_summary_prefix: str(data.fineSummaryPrefix || 'FNS', 16),
    closing_approver_title: optStr(data.closingApproverTitle, 255),
    fine_summary_footer_note: optStr(data.fineSummaryFooterNote),
    notice_prefix: str(data.noticePrefix || 'INV', 16),
    lost_notice_prefix: str(data.lostNoticePrefix || 'LIB', 16),
    receipt_prefix: str(data.receiptPrefix || 'RCP', 16),
    default_processing_fee: num(data.defaultProcessingFee, 50),
    default_due_days: Math.max(1, Math.round(num(data.defaultDueDays, 14))),
    require_approver_for_waiver_void: data.requireApproverForWaiverVoid !== false,
    bank_name: optStr(data.bankName, 160),
    bank_account_no: optStr(data.bankAccountNo, 64),
    bank_account_name: optStr(data.bankAccountName, 255),
    prompt_pay_id: optStr(data.promptPayId, 64),
    notice_footer_note: optStr(data.noticeFooterNote),
    receipt_footer_note: optStr(data.receiptFooterNote),
    updated_at: new Date().toISOString(),
  });
}

async function syncProjectManagementToSupabase(data: any): Promise<void> {
  if (!data || typeof data !== 'object' || !supabase) return;
  const nowIso = new Date().toISOString();
  const proposals = Array.isArray(data.proposals) ? data.proposals : [];
  const evaluations = Array.isArray(data.evaluations) ? data.evaluations : [];

  const propRows = proposals
    .filter((p: any) => p?.id)
    .map((p: any) => {
      const totalIncome = Array.isArray(p.incomeItems)
        ? p.incomeItems.reduce((s: number, r: any) => s + num(r?.amount), 0)
        : 0;
      const totalExpense = Array.isArray(p.expenseGroups)
        ? p.expenseGroups.reduce(
            (s: number, g: any) =>
              s + (Array.isArray(g?.items) ? g.items.reduce((gs: number, r: any) => gs + num(r?.amount), 0) : 0),
            0
          )
        : 0;
      return {
        id: str(p.id, 64),
        fiscal_year: str(p.fiscalYear || '2569', 10),
        sequence_no: optStr(p.sequenceNo, 32),
        catalog_project_id: optStr(p.catalogProjectId, 64),
        title: str(p.title || '', 500),
        responsible_name: str(p.responsibleName || '', 255),
        responsible_position: optStr(p.responsiblePosition, 255),
        department: str(p.department || 'งานสนับสนุน', 64),
        plan_level: str(p.planLevel || 'ทั้งสองระดับ', 64),
        nature: str(p.nature || 'โครงการต่อเนื่อง', 64),
        status: str(p.status || 'draft', 32),
        linked_fund_id: optStr(p.linkedFundId, 255),
        linked_fund_code: optStr(p.linkedFundCode, 255),
        linked_fund_name: optStr(p.linkedFundName, 255),
        total_planned_income: totalIncome,
        total_planned_expense: totalExpense,
        target_average_percent: num(p.targetAveragePercent, 0),
        policy_alignment: {
          missionIds: p.missionIds || [],
          internalStandardsSummary: p.internalStandardsSummary || '',
          iabCharacterIds: p.iabCharacterIds || [],
          pattaniOpecStrategyIds: p.pattaniOpecStrategyIds || [],
          opecStrategyIds: p.opecStrategyIds || [],
          pattaniMoeStrategyIds: p.pattaniMoeStrategyIds || [],
          onesqaStandardIds: p.onesqaStandardIds || [],
        },
        rationale: optStr(p.rationale),
        activities: p.activities || [],
        pdca_phases: p.pdcaPhases || [],
        income_items: p.incomeItems || [],
        expense_groups: p.expenseGroups || [],
        support_info: {
          quantitative: p.supportQuantitative || '',
          qualitative: p.supportQualitative || '',
          location: p.supportLocation || '',
          duration: p.supportDuration || '',
        },
        expected_benefits: p.expectedBenefits || [],
        executive_approvals: p.executiveApprovals || [],
        payload: p,
        updated_at: nowIso,
      };
    });

  const evalRows = evaluations
    .filter((ev: any) => ev?.id && ev?.proposalId)
    .map((ev: any) => {
      const plannedExp = Array.isArray(ev.expenseRows)
        ? ev.expenseRows.reduce((s: number, r: any) => s + num(r?.plannedAmount), 0)
        : 0;
      const actualExp = Array.isArray(ev.expenseRows)
        ? ev.expenseRows.reduce((s: number, r: any) => s + num(r?.actualAmount), 0)
        : 0;
      const outcomeRows = Array.isArray(ev.outcomeRows) ? ev.outcomeRows : [];
      const avgOutcome =
        outcomeRows.length > 0
          ? outcomeRows.reduce((s: number, r: any) => s + (num(r?.schoolPercent) + num(r?.parentPercent)) / 2, 0) /
            outcomeRows.length
          : 0;
      return {
        id: str(ev.id, 64),
        proposal_id: str(ev.proposalId, 64),
        fiscal_year: str(ev.fiscalYear || '2569', 10),
        memo_doc_no: optStr(ev.memoDocNo, 120),
        memo_date: toIsoDate(ev.memoDate),
        objective_achieved: str(ev.objectiveAchieved || 'achieved', 32),
        schedule_status: str(ev.scheduleStatus || 'on_time', 32),
        planned_expense_total: plannedExp,
        actual_expense_total: actualExp,
        outcome_average_percent: Number(avgOutcome.toFixed(2)),
        opec_quality_level: Math.min(5, Math.max(1, Math.round(num(ev.opecQualityLevel, 5)))),
        opec_quality_label: optStr(ev.opecQualityLabel, 120),
        income_rows: ev.incomeRows || [],
        expense_rows: ev.expenseRows || [],
        output_rows: ev.outputRows || [],
        outcome_rows: outcomeRows,
        community_participation: ev.communityParticipation || [],
        summary_notes: {
          strengths: ev.strengths || '',
          improvements: ev.improvements || '',
          recommendations: ev.recommendations || '',
        },
        photos: ev.photos || [],
        attachments: ev.attachments || {},
        payload: ev,
        updated_at: nowIso,
      };
    });

  try {
    await supabase.from('school_project_evaluations').delete().not('id', 'is', null);
  } catch {}
  const propOk = await replaceTableRows('school_project_proposals', propRows, 'id');
  if (propOk && evalRows.length > 0) {
    await replaceTableRows('school_project_evaluations', evalRows, 'id');
  }
}

async function syncArticlesNewsToSupabase(data: any): Promise<void> {
  if (!Array.isArray(data)) return;
  const nowIso = new Date().toISOString();
  const rows = data
    .filter((a: any) => a?.id)
    .map((a: any) => ({
      id: str(a.id, 64),
      title: str(a.title || '', 500),
      category: str(a.category || 'ข่าวประชาสัมพันธ์', 120),
      tags_json: a.tags || [],
      summary: optStr(a.summary),
      content: optStr(a.content),
      cover_image_url: optStr(a.coverImageUrl),
      media_url: optStr(a.mediaUrl),
      attachments_json: a.attachments || [],
      linked_books_json: a.linkedBooks || [],
      author: optStr(a.author, 120),
      published_at: optStr(a.publishedAt, 32),
      publish_status: str(a.publishStatus || 'published', 32),
      scheduled_at: optStr(a.scheduledAt, 32),
      expires_at: optStr(a.expiresAt, 32),
      is_published: a.isPublished !== false,
      is_pinned: Boolean(a.isPinned),
      featured_on_opac: Boolean(a.featuredOnOpac),
      views: Math.max(0, Math.round(num(a.views))),
      last_viewed_at: toIsoDateTime(a.lastViewedAt),
      updated_at: nowIso,
    }));
  await replaceTableRows('portal_articles_news', rows, 'id');
}

async function syncOpacSettingsToSupabase(data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;
  await upsertSingleRow('portal_opac_settings', {
    id: 1,
    opac_title: str(data.opacTitle || 'OPAC', 255),
    opac_subtitle: optStr(data.opacSubtitle),
    opac_welcome_banner: optStr(data.opacWelcomeBanner),
    opac_url: optStr(data.opacUrl),
    default_search_scope: str(data.defaultSearchScope || 'all', 32),
    results_per_page: Math.max(1, Math.round(num(data.resultsPerPage, 20))),
    config_json: data,
    updated_at: new Date().toISOString(),
  });
}

async function syncSystemScreenSettingsToSupabase(data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;
  await upsertSingleRow('portal_system_screen_settings', {
    id: 1,
    layout_template: str(data.layoutTemplate || 'classic_portal', 64),
    accent_theme: str(data.accentTheme || 'amber', 32),
    font_family: str(data.fontFamily || 'Prompt', 64),
    banner_title: optStr(data.bannerTitle, 255),
    config_json: data,
    updated_at: new Date().toISOString(),
  });
}

async function syncNotificationSettingsToSupabase(data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;
  const sanitized = { ...data };
  if ('lineChannelAccessToken' in sanitized) {
    sanitized.lineChannelAccessToken = sanitized.lineChannelAccessToken ? '[CONFIGURED]' : '';
  }
  await upsertSingleRow('portal_notification_settings', {
    id: 1,
    line_enabled: data.lineEnabled !== false,
    line_provider: str(data.lineProvider || 'messaging_api', 32),
    line_sender_name: optStr(data.lineSenderName, 120),
    email_enabled: data.emailEnabled !== false,
    email_sender_name: optStr(data.emailSenderName, 160),
    email_sender_address: optStr(data.emailSenderAddress, 160),
    smtp_host: optStr(data.smtpHost, 160),
    smtp_port: Math.max(1, Math.round(num(data.smtpPort, 587))),
    auto_send_daily_time: optStr(data.autoSendDailyTime, 10) || '08:30',
    templates_json: data.templates || [],
    config_json: sanitized,
    updated_at: new Date().toISOString(),
  });
}

async function syncBranchAccessionConfigsToSupabase(data: any): Promise<void> {
  if (!data || typeof data !== 'object' || !supabase) return;
  const nowIso = new Date().toISOString();
  const rows = Object.entries(data as Record<string, any>)
    .filter(([branchName, cfg]) => branchName.trim() && cfg && typeof cfg === 'object')
    .map(([branchName, cfg]) => ({
      branch_name: str(branchName, 160),
      prefix: str(cfg.prefix || '', 32),
      digits: Math.max(1, Math.round(num(cfg.digits ?? cfg.accessionDigits, 10))),
      next_number: str(cfg.nextNumber || cfg.nextAccessionNumber || String(cfg.startNum ?? 0), 64),
      config_json: cfg,
      updated_at: nowIso,
    }));
  if (rows.length > 0) {
    try {
      await supabase.from('branch_accession_configs').upsert(rows, { onConflict: 'branch_name' });
    } catch {}
  }
}

export async function supabaseGetConfigWithMeta<T = unknown>(
  configKey: string
): Promise<{ value: T; updatedAt: string | null } | null> {
  if (!supabase || !isValidKey(configKey)) return null;
  try {
    if (configKey === 'system_admin_audit_logs') {
      const logs = await fetchSystemAdminAuditLogs(supabase, 500);
      if (logs.length > 0) {
        return { value: logs as unknown as T, updatedAt: logs[0]?.loggedAt || new Date().toISOString() };
      }
    }
    const { data, error } = await supabase
      .from('system_admin_configs')
      .select('config_value, updated_at')
      .eq('config_key', configKey)
      .maybeSingle();

    let value: any = !error && data?.config_value !== undefined && data?.config_value !== null
      ? data.config_value
      : null;
    let updatedAt: string | null = data?.updated_at ? String(data.updated_at) : null;

    // For acq_procurement_data, reconcile direct table edits in acq_fiscal_funds / acq_annual_budget_caps
    if (configKey === 'acq_procurement_data') {
      try {
        const [fundsRes, capsRes] = await Promise.all([
          supabase.from('acq_fiscal_funds').select('*'),
          supabase.from('acq_annual_budget_caps').select('*'),
        ]);
        const configMs = updatedAt ? Date.parse(updatedAt) : 0;

        if (!fundsRes.error && Array.isArray(fundsRes.data)) {
          const maxFundMs = fundsRes.data.reduce((max, row: any) => {
            const ms = row?.updated_at ? Date.parse(String(row.updated_at)) : 0;
            return Number.isFinite(ms) && ms > max ? ms : max;
          }, 0);

          // Overlay normalized funds if system_admin_configs is missing OR acq_fiscal_funds was edited directly later (>2s skew)
          if ((!value && fundsRes.data.length > 0) || (maxFundMs > configMs + 2000)) {
            const normalizedFunds = fundsRes.data.map((r: any) => ({
              id: String(r.id),
              fiscalYear: String(r.fiscal_year || '2569'),
              code: String(r.code || r.id),
              name: String(r.name || ''),
              category: String(r.project_category || 'โครงการส่งเสริมการอ่านห้องสมุดมีชีวิต'),
              allocatedAmount: num(r.allocated_amount),
              committedAmount: num(r.committed_amount),
              spentAmount: num(r.spent_amount),
              notes: r.notes ? String(r.notes) : undefined,
            }));
            value = {
              activeFiscalYear: value?.activeFiscalYear || '2569',
              annualBudgetCaps: value?.annualBudgetCaps || {},
              projectAnnualBudgetCaps: value?.projectAnnualBudgetCaps || {},
              purchaseOrders: Array.isArray(value?.purchaseOrders) ? value.purchaseOrders : [],
              goodsReceipts: Array.isArray(value?.goodsReceipts) ? value.goodsReceipts : [],
              vendorInvoices: Array.isArray(value?.vendorInvoices) ? value.vendorInvoices : [],
              paymentVouchers: Array.isArray(value?.paymentVouchers) ? value.paymentVouchers : [],
              substituteReceipts: Array.isArray(value?.substituteReceipts) ? value.substituteReceipts : [],
              ...(value || {}),
              funds: normalizedFunds,
            };
            if (maxFundMs > configMs) {
              updatedAt = new Date(maxFundMs).toISOString();
            }
          }
        }

        if (!capsRes.error && Array.isArray(capsRes.data) && capsRes.data.length > 0) {
          const maxCapMs = capsRes.data.reduce((max, row: any) => {
            const ms = row?.updated_at ? Date.parse(String(row.updated_at)) : 0;
            return Number.isFinite(ms) && ms > max ? ms : max;
          }, 0);

          if (!value || maxCapMs > configMs + 2000) {
            const nextProjectCaps: Record<string, Record<string, number>> = {
              ...(value?.projectAnnualBudgetCaps || {}),
            };
            const nextAnnualCaps: Record<string, number> = {
              ...(value?.annualBudgetCaps || {}),
            };
            for (const row of capsRes.data as any[]) {
              const fy = String(row.fiscal_year || '2569');
              const proj = String(row.project_name || '').trim();
              const amount = num(row.cap_amount);
              if (proj === 'งบประมาณรวมประจำปี' || !proj) {
                nextAnnualCaps[fy] = amount;
              } else {
                nextProjectCaps[fy] = { ...(nextProjectCaps[fy] || {}), [proj]: amount };
              }
            }
            value = {
              activeFiscalYear: value?.activeFiscalYear || '2569',
              funds: Array.isArray(value?.funds) ? value.funds : [],
              purchaseOrders: Array.isArray(value?.purchaseOrders) ? value.purchaseOrders : [],
              goodsReceipts: Array.isArray(value?.goodsReceipts) ? value.goodsReceipts : [],
              vendorInvoices: Array.isArray(value?.vendorInvoices) ? value.vendorInvoices : [],
              paymentVouchers: Array.isArray(value?.paymentVouchers) ? value.paymentVouchers : [],
              substituteReceipts: Array.isArray(value?.substituteReceipts) ? value.substituteReceipts : [],
              ...(value || {}),
              annualBudgetCaps: nextAnnualCaps,
              projectAnnualBudgetCaps: nextProjectCaps,
            };
            if (maxCapMs > configMs) {
              updatedAt = new Date(maxCapMs).toISOString();
            }
          }
        }
      } catch {
        // Ignore if normalized tables don't exist yet
      }
    }

    if (value === null || value === undefined) return null;
    return { value: value as T, updatedAt };
  } catch {
    return null;
  }
}

export async function supabaseSaveConfigAndSync(configKey: string, value: unknown): Promise<boolean> {
  if (!supabase || !isValidKey(configKey)) return false;
  const nowIso = new Date().toISOString();

  // 1. Always upsert into system_admin_configs (master JSON store on Supabase)
  let kvOk = false;
  try {
    const { error } = await supabase.from('system_admin_configs').upsert(
      [{ config_key: configKey, config_value: value, updated_at: nowIso }],
      { onConflict: 'config_key' }
    );
    kvOk = !error;
  } catch {
    kvOk = false;
  }

  // 2. Sync dedicated normalized tables on Supabase (best-effort if tables exist)
  try {
    switch (configKey) {
      case 'acq_procurement_data':
        await syncProcurementToSupabase(value);
        break;
      case 'acq_cashflow_data':
        await syncCashflowToSupabase(value);
        break;
      case 'acq_billing_pos_data':
        await syncBillingPosToSupabase(value);
        break;
      case 'acq_budget_documents':
        await syncBudgetDocumentsToSupabase(value);
        break;
      case 'acq_master_settings':
        await syncAcqMasterSettingsToSupabase(value);
        break;
      case 'finance_report_settings':
        await syncFinanceReportSettingsToSupabase(value);
        break;
      case 'acq_project_management':
        await syncProjectManagementToSupabase(value);
        break;
      case 'articles_news':
        await syncArticlesNewsToSupabase(value);
        break;
      case 'opac_settings':
        await syncOpacSettingsToSupabase(value);
        break;
      case 'system_screen_settings':
        await syncSystemScreenSettingsToSupabase(value);
        break;
      case 'notification_settings':
        await syncNotificationSettingsToSupabase(value);
        break;
      case 'branch_accession_configs':
        await syncBranchAccessionConfigsToSupabase(value);
        break;
      case 'system_admin_audit_logs':
        if (supabase && Array.isArray(value)) {
          await upsertSystemAdminAuditLogs(supabase, value);
        }
        break;
      case 'system_admin_full': {
        if (value && typeof value === 'object') {
          const d = value as Record<string, any>;
          const entries: Array<{ config_key: string; config_value: unknown; updated_at: string }> = [];
          const pushIfDefined = (key: string, val: unknown) => {
            if (val !== undefined) {
              entries.push({ config_key: key, config_value: val, updated_at: nowIso });
            }
          };
          pushIfDefined('library_settings', d.librarySettings);
          pushIfDefined('user_groups', d.userGroups);
          if (Array.isArray(d.systemUsers)) {
            pushIfDefined(
              'system_users',
              d.systemUsers.map((u: any) => {
                const { password: _p, pwd: _raw, ...safeUser } = u || {};
                return safeUser;
              })
            );
          }
          pushIfDefined('grades_positions', d.gradesPositions);
          pushIfDefined('holidays', d.holidays);
          pushIfDefined('holiday_types', d.holidayTypes);
          pushIfDefined('holiday_type_colors', d.holidayTypeColors);
          pushIfDefined('resource_types', d.resourceTypes);
          pushIfDefined('storage_locations', d.storageLocations);
          pushIfDefined('branches', d.branches);
          pushIfDefined('member_types', d.memberTypes);
          pushIfDefined('privileges', d.privileges);
          pushIfDefined('barcode_config', d.barcodeConfig);
          if (entries.length > 0 && supabase) {
            await supabase.from('system_admin_configs').upsert(entries, { onConflict: 'config_key' });
          }
          if (Array.isArray(d.auditLogs) && supabase) {
            await upsertSystemAdminAuditLogs(supabase, d.auditLogs);
          }
        }
        break;
      }
      default:
        break;
    }
  } catch {}

  return kvOk;
}

export async function supabaseInsertAttendance(entry: any): Promise<boolean> {
  if (!supabase || !entry?.id) return false;
  return upsertSingleRow('library_attendance_logs', {
    id: str(entry.id, 64),
    mbrid: Math.round(num(entry.mbrid, 0)),
    barcode: str(entry.barcode || '', 64),
    member_name: str(entry.member_name || entry.memberName || '', 255),
    degree: optStr(entry.degree, 160),
    member_class: optStr(entry.member_class || entry.memberClass, 120),
    image_url: optStr(entry.image_url || entry.imageUrl),
    purpose: optStr(entry.purpose, 255),
    checked_in_at: toIsoDateTime(entry.checked_in_at || entry.checkedInAt) || new Date().toISOString(),
  });
}

export async function supabaseDeleteAttendance(id: string): Promise<boolean> {
  if (!supabase || !id) return false;
  try {
    const { error } = await supabase.from('library_attendance_logs').delete().eq('id', str(id, 64));
    return !error;
  } catch {
    return false;
  }
}

export async function supabaseUpsertComputerUsage(entry: any): Promise<boolean> {
  if (!supabase || !entry?.id) return false;
  return upsertSingleRow('library_computer_usage_logs', {
    id: str(entry.id, 64),
    station_id: str(entry.station_id || entry.stationId || 'PC-01', 32),
    mbrid: Math.round(num(entry.mbrid, 0)),
    barcode: str(entry.barcode || '', 64),
    member_name: str(entry.member_name || entry.memberName || '', 255),
    degree: optStr(entry.degree, 160),
    purpose: optStr(entry.purpose, 255),
    started_at: toIsoDateTime(entry.started_at || entry.startedAt) || new Date().toISOString(),
    ended_at: toIsoDateTime(entry.ended_at || entry.endedAt),
    status: entry.status === 'completed' ? 'completed' : 'active',
  });
}

export async function supabaseCheckoutComputerUsage(id: string, endedAt?: string): Promise<boolean> {
  if (!supabase || !id) return false;
  try {
    const { error } = await supabase
      .from('library_computer_usage_logs')
      .update({
        status: 'completed',
        ended_at: toIsoDateTime(endedAt) || new Date().toISOString(),
      })
      .eq('id', str(id, 64));
    return !error;
  } catch {
    return false;
  }
}

export async function supabaseSyncRecommendedBooks(bookIds: string[]): Promise<boolean> {
  if (!supabase || !Array.isArray(bookIds)) return false;
  const nowIso = new Date().toISOString();
  const rows = bookIds.map((id, idx) => ({
    book_id: str(id, 80),
    sort_order: idx + 1,
    updated_at: nowIso,
  }));
  return replaceTableRows('recommended_books', rows, 'book_id');
}

export async function supabaseInsertSystemUsageLog(entry: any): Promise<boolean> {
  if (!supabase || !entry?.id || !entry?.activity) return false;
  const nowIso = new Date().toISOString();
  const tableOk = await upsertSingleRow('system_usage_logs', {
    id: str(entry.id, 64),
    activity: str(entry.activity, 500),
    user_name: str(entry.userName || 'system', 120),
    ip_address: optStr(entry.ipAddress, 64),
    category: str(entry.category || 'system', 64),
    logged_at: toIsoDateTime(entry.timestamp) || nowIso,
  });

  // Also keep rolling snapshot in system_admin_configs so it always persists even before DDL is executed
  try {
    const { data: existingRow } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'system_usage_logs')
      .maybeSingle();
    const prev = Array.isArray(existingRow?.config_value) ? existingRow.config_value : [];
    const next = [entry, ...prev.filter((x: any) => x?.id !== entry.id)].slice(0, 1000);
    await supabase.from('system_admin_configs').upsert(
      [{ config_key: 'system_usage_logs', config_value: next, updated_at: nowIso }],
      { onConflict: 'config_key' }
    );
    return true;
  } catch {
    return tableOk;
  }
}

export async function supabaseInsertNotificationDeliveryLog(entry: any): Promise<boolean> {
  if (!supabase || !entry?.id) return false;
  const nowIso = new Date().toISOString();
  const tableOk = await upsertSingleRow('notification_delivery_logs', {
    id: str(entry.id, 64),
    template_id: optStr(entry.templateId, 64),
    template_title: str(entry.templateTitle || '', 255),
    channel: entry.channel === 'Email' ? 'Email' : 'LINE',
    recipient_name: str(entry.recipientName || '', 255),
    recipient_barcode: optStr(entry.recipientBarcode, 64),
    recipient_contact: optStr(entry.recipientContact, 255),
    book_title: optStr(entry.bookTitle, 500),
    status: str(entry.status || 'sent', 64),
    delivery_mode: entry.mode === 'live' ? 'live' : 'preview',
    sent_at: toIsoDateTime(entry.sentAt) || nowIso,
  });

  try {
    const { data: existingRow } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'notification_delivery_logs')
      .maybeSingle();
    const prev = Array.isArray(existingRow?.config_value) ? existingRow.config_value : [];
    const next = [entry, ...prev.filter((x: any) => x?.id !== entry.id)].slice(0, 1000);
    await supabase.from('system_admin_configs').upsert(
      [{ config_key: 'notification_delivery_logs', config_value: next, updated_at: nowIso }],
      { onConflict: 'config_key' }
    );
    return true;
  } catch {
    return tableOk;
  }
}

export async function supabaseUpsertDamagedBookNotes(
  notesMap: Record<string, string>,
  updatedBy?: string
): Promise<boolean> {
  if (!supabase || !notesMap || typeof notesMap !== 'object') return false;
  const nowIso = new Date().toISOString();

  for (const [bookId, noteText] of Object.entries(notesMap)) {
    if (!bookId.trim()) continue;
    try {
      if (!String(noteText || '').trim()) {
        await supabase.from('catalog_damaged_books_notes').delete().eq('book_id', str(bookId, 80));
      } else {
        await supabase.from('catalog_damaged_books_notes').upsert(
          [
            {
              book_id: str(bookId, 80),
              note_text: str(noteText),
              updated_by: optStr(updatedBy, 120),
              updated_at: nowIso,
            },
          ],
          { onConflict: 'book_id' }
        );
      }
    } catch {}
  }

  // Always merge into system_admin_configs as guaranteed fallback store
  try {
    const { data: existingRow } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'catalog_damaged_books_notes')
      .maybeSingle();
    const prev =
      existingRow?.config_value && typeof existingRow.config_value === 'object'
        ? { ...(existingRow.config_value as Record<string, any>) }
        : {};
    for (const [bookId, noteText] of Object.entries(notesMap)) {
      if (!bookId.trim()) continue;
      if (!String(noteText || '').trim()) {
        delete prev[bookId];
      } else {
        prev[bookId] = { note: str(noteText), updatedAt: nowIso };
      }
    }
    const { error } = await supabase.from('system_admin_configs').upsert(
      [{ config_key: 'catalog_damaged_books_notes', config_value: prev, updated_at: nowIso }],
      { onConflict: 'config_key' }
    );
    return !error;
  } catch {
    return false;
  }
}

export async function supabaseInsertOpacSearchKeyword(entry: {
  keyword: string;
  searchScope?: string;
  resultCount?: number;
}): Promise<boolean> {
  const kw = str(entry?.keyword || '').trim();
  if (!supabase || !kw) return false;
  const nowIso = new Date().toISOString();

  try {
    await supabase.from('opac_search_keyword_logs').insert([
      {
        keyword: str(kw, 255),
        search_scope: str(entry.searchScope || 'all', 32),
        result_count: Math.max(0, Math.round(num(entry.resultCount, 0))),
        searched_at: nowIso,
      },
    ]);
  } catch {}

  try {
    const { data: existingRow } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'opac_search_keyword_logs')
      .maybeSingle();
    const prev = Array.isArray(existingRow?.config_value) ? existingRow.config_value : [];
    const next = [
      { keyword: str(kw, 255), scope: str(entry.searchScope || 'all', 32), searchedAt: nowIso },
      ...prev,
    ].slice(0, 500);
    const { error } = await supabase.from('system_admin_configs').upsert(
      [{ config_key: 'opac_search_keyword_logs', config_value: next, updated_at: nowIso }],
      { onConflict: 'config_key' }
    );
    return !error;
  } catch {
    return false;
  }
}

export async function supabaseUpsertOpacBibView(bookId: string, count?: number): Promise<boolean> {
  if (!supabase || !bookId?.trim()) return false;
  const id = str(bookId, 80);
  const nowIso = new Date().toISOString();

  try {
    const { data: cur } = await supabase
      .from('opac_bib_view_counts')
      .select('view_count')
      .eq('book_id', id)
      .maybeSingle();
    const prevCount = num(cur?.view_count, 0);
    const nextCount =
      typeof count === 'number' && Number.isFinite(count) && count >= 0
        ? Math.max(prevCount, Math.round(count))
        : prevCount + 1;
    await supabase.from('opac_bib_view_counts').upsert(
      [{ book_id: id, view_count: nextCount, last_viewed_at: nowIso }],
      { onConflict: 'book_id' }
    );
  } catch {}

  try {
    const { data: existingRow } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'opac_bib_view_counts')
      .maybeSingle();
    const prev =
      existingRow?.config_value && typeof existingRow.config_value === 'object'
        ? { ...(existingRow.config_value as Record<string, any>) }
        : {};
    const curVal = num(prev[id]?.views ?? prev[id], 0);
    const nextVal =
      typeof count === 'number' && Number.isFinite(count) && count >= 0
        ? Math.max(curVal, Math.round(count))
        : curVal + 1;
    prev[id] = { views: nextVal, lastViewedAt: nowIso };
    const { error } = await supabase.from('system_admin_configs').upsert(
      [{ config_key: 'opac_bib_view_counts', config_value: prev, updated_at: nowIso }],
      { onConflict: 'config_key' }
    );
    return !error;
  } catch {
    return false;
  }
}

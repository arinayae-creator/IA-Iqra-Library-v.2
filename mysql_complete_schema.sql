-- =============================================================================
-- สคริปต์สร้างตารางฐานข้อมูล MySQL / MariaDB ฉบับสมบูรณ์สำหรับทุกโมดูลของระบบ
-- (IAB IQRA LIBRARY — Complete MySQL 8.0 / MariaDB 10.6+ Schema)
-- ครอบคลุมส่วนที่ยังไม่มีตารางแยกจัดเก็บในฐานข้อมูลทั้งหมด:
--   หมวด A: งานจัดหาทรัพยากร จัดซื้อจัดจ้าง และควบคุมงบประมาณ (Acquisition & Procurement)
--   หมวด B: การเงิน กระแสเงินสด ปิดยอดประจำวัน และ POS ค่าปรับ (Finance, Cash Flow & Billing)
--   หมวด C: ระบบบริหารโครงการและรายงานผล PDCA (Project Management)
--   หมวด D: งานดูแลระบบส่วนเสริม พอร์ทัล OPAC แจ้งเตือน และบันทึกกิจกรรม (Portal, Attendance & Logs)
--   หมวด E: ข้อมูลทรัพยากรเสริมและสถิติ OPAC ที่เดิมเก็บเฉพาะ localStorage
--   หมวด F: ตารางกลางเชื่อมต่อและตารางหลัก mylib2020 (System Admin & Core Mirror)
-- =============================================================================

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
SET time_zone = "+07:00";
SET NAMES utf8mb4;

-- =============================================================================
-- หมวด A: งานจัดหาทรัพยากร จัดซื้อจัดจ้าง และควบคุมงบประมาณ (Acquisition & Procurement)
-- =============================================================================

-- A1. เพดานงบประมาณประจำปี (แยกตามปีงบประมาณและโครงการ)
CREATE TABLE IF NOT EXISTS `acq_annual_budget_caps` (
  `fiscal_year` VARCHAR(10) NOT NULL,
  `project_name` VARCHAR(255) NOT NULL,
  `cap_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`fiscal_year`, `project_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A2. ทะเบียนคุมวงเงินงบประมาณประจำปี / หมวดงบประมาณและประเภทค่าใช้จ่าย
CREATE TABLE IF NOT EXISTS `acq_fiscal_funds` (
  `id` VARCHAR(64) NOT NULL,
  `fiscal_year` VARCHAR(10) NOT NULL DEFAULT '2569',
  `code` VARCHAR(64) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `project_category` VARCHAR(255) NOT NULL,
  `allocated_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `committed_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `spent_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `notes` TEXT DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_acq_funds_fy` (`fiscal_year`),
  INDEX `idx_acq_funds_code` (`code`),
  INDEX `idx_acq_funds_project` (`project_category`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A3. ใบสั่งซื้อทรัพยากร (Purchase Orders)
-- รองรับขั้นตอนสถานะ: draft -> pending_approval -> approved -> ordered (ตัดยอด) -> received / cancelled
CREATE TABLE IF NOT EXISTS `acq_purchase_orders` (
  `id` VARCHAR(64) NOT NULL,
  `po_number` VARCHAR(64) NOT NULL,
  `fiscal_year` VARCHAR(10) NOT NULL DEFAULT '2569',
  `vendor_name` VARCHAR(255) NOT NULL,
  `vendor_contact` VARCHAR(255) DEFAULT NULL,
  `fund_id` VARCHAR(64) NOT NULL,
  `fund_name` VARCHAR(255) NOT NULL,
  `order_date` DATE NOT NULL,
  `expected_date` DATE DEFAULT NULL,
  `status` ENUM('draft','pending_approval','approved','ordered','received','cancelled') NOT NULL DEFAULT 'pending_approval',
  `subtotal` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `discount_total` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `net_total` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `notes` TEXT DEFAULT NULL,
  `created_by` VARCHAR(120) NOT NULL,
  `approved_by` VARCHAR(120) DEFAULT NULL,
  `approved_at` DATETIME DEFAULT NULL,
  `receipt_image_name` VARCHAR(255) DEFAULT NULL,
  `receipt_image_mime_type` VARCHAR(100) DEFAULT NULL,
  `receipt_image_data_url` LONGTEXT DEFAULT NULL,
  `vendor_logo_data_url` LONGTEXT DEFAULT NULL,
  `vendor_header_name` VARCHAR(255) DEFAULT NULL,
  `vendor_header_address` TEXT DEFAULT NULL,
  `vendor_header_contact` VARCHAR(255) DEFAULT NULL,
  `substitute_receipt_id` VARCHAR(64) DEFAULT NULL,
  `substitute_receipt_no` VARCHAR(64) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_acq_po_number` (`po_number`),
  INDEX `idx_acq_po_fy` (`fiscal_year`),
  INDEX `idx_acq_po_fund` (`fund_id`),
  INDEX `idx_acq_po_status` (`status`),
  INDEX `idx_acq_po_order_date` (`order_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A4. รายการทรัพยากรในใบสั่งซื้อ (Purchase Order Line Items)
CREATE TABLE IF NOT EXISTS `acq_purchase_order_items` (
  `id` VARCHAR(64) NOT NULL,
  `po_id` VARCHAR(64) NOT NULL,
  `line_order` INT NOT NULL DEFAULT 1,
  `title` VARCHAR(500) NOT NULL,
  `author` VARCHAR(255) DEFAULT NULL,
  `isbn` VARCHAR(64) DEFAULT NULL,
  `quantity` INT NOT NULL DEFAULT 1,
  `unit_price` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `discount_percent` DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  `line_total` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (`id`),
  INDEX `idx_acq_poi_po_id` (`po_id`),
  CONSTRAINT `fk_acq_poi_po` FOREIGN KEY (`po_id`) REFERENCES `acq_purchase_orders` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A5. ใบตรวจรับทรัพยากร / ใบส่งของ (Goods Receipts)
CREATE TABLE IF NOT EXISTS `acq_goods_receipts` (
  `id` VARCHAR(64) NOT NULL,
  `receipt_no` VARCHAR(64) NOT NULL,
  `po_id` VARCHAR(64) NOT NULL,
  `po_number` VARCHAR(64) NOT NULL,
  `delivery_note_no` VARCHAR(120) NOT NULL,
  `vendor_name` VARCHAR(255) NOT NULL,
  `received_date` DATE NOT NULL,
  `received_by` VARCHAR(120) NOT NULL,
  `total_qty_received` INT NOT NULL DEFAULT 0,
  `receipt_condition` VARCHAR(64) NOT NULL DEFAULT 'complete',
  `items_summary` TEXT DEFAULT NULL,
  `notes` TEXT DEFAULT NULL,
  `receipt_image_name` VARCHAR(255) DEFAULT NULL,
  `receipt_image_mime_type` VARCHAR(100) DEFAULT NULL,
  `receipt_image_data_url` LONGTEXT DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_acq_gr_no` (`receipt_no`),
  INDEX `idx_acq_gr_po_id` (`po_id`),
  INDEX `idx_acq_gr_date` (`received_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A6. ใบแจ้งหนี้จากผู้ขาย (Vendor Invoices)
CREATE TABLE IF NOT EXISTS `acq_vendor_invoices` (
  `id` VARCHAR(64) NOT NULL,
  `invoice_no` VARCHAR(64) NOT NULL,
  `po_id` VARCHAR(64) NOT NULL,
  `po_number` VARCHAR(64) NOT NULL,
  `delivery_note_no` VARCHAR(120) DEFAULT NULL,
  `vendor_name` VARCHAR(255) NOT NULL,
  `invoice_date` DATE NOT NULL,
  `due_date` DATE DEFAULT NULL,
  `amount_before_vat` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `vat_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `net_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `status` ENUM('unpaid','paid') NOT NULL DEFAULT 'unpaid',
  `notes` TEXT DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_acq_vi_po_id` (`po_id`),
  INDEX `idx_acq_vi_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A7. ใบสำคัญจ่าย / หลักฐานการชำระเงิน (Payment Vouchers)
CREATE TABLE IF NOT EXISTS `acq_payment_vouchers` (
  `id` VARCHAR(64) NOT NULL,
  `voucher_no` VARCHAR(64) NOT NULL,
  `invoice_id` VARCHAR(64) DEFAULT NULL,
  `invoice_no` VARCHAR(64) DEFAULT NULL,
  `po_id` VARCHAR(64) NOT NULL,
  `po_number` VARCHAR(64) NOT NULL,
  `vendor_name` VARCHAR(255) NOT NULL,
  `payment_date` DATE NOT NULL,
  `payment_method` VARCHAR(64) NOT NULL,
  `reference_no` VARCHAR(120) DEFAULT NULL,
  `amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `paid_by` VARCHAR(120) NOT NULL,
  `proof_file_name` VARCHAR(255) DEFAULT NULL,
  `proof_mime_type` VARCHAR(100) DEFAULT NULL,
  `proof_data_url` LONGTEXT DEFAULT NULL,
  `substitute_receipt_id` VARCHAR(64) DEFAULT NULL,
  `substitute_receipt_no` VARCHAR(64) DEFAULT NULL,
  `notes` TEXT DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_acq_pv_no` (`voucher_no`),
  INDEX `idx_acq_pv_po_id` (`po_id`),
  INDEX `idx_acq_pv_date` (`payment_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A8. บิลเงินสด / ใบเสร็จรับเงินกรณีร้านค้าไม่มีใบเสร็จ (Substitute Receipts)
CREATE TABLE IF NOT EXISTS `acq_substitute_receipts` (
  `id` VARCHAR(64) NOT NULL,
  `receipt_no` VARCHAR(64) NOT NULL,
  `fiscal_year` VARCHAR(10) NOT NULL DEFAULT '2569',
  `po_id` VARCHAR(64) DEFAULT NULL,
  `po_number` VARCHAR(64) DEFAULT NULL,
  `payment_voucher_id` VARCHAR(64) DEFAULT NULL,
  `payment_voucher_no` VARCHAR(64) DEFAULT NULL,
  `receipt_date` DATE NOT NULL,
  `vendor_logo_data_url` LONGTEXT DEFAULT NULL,
  `vendor_header_name` VARCHAR(255) DEFAULT NULL,
  `vendor_header_address` TEXT DEFAULT NULL,
  `vendor_header_contact` VARCHAR(255) DEFAULT NULL,
  `payee_name` VARCHAR(255) NOT NULL,
  `payee_id_card` VARCHAR(64) DEFAULT NULL,
  `payee_address` TEXT DEFAULT NULL,
  `payee_phone` VARCHAR(64) DEFAULT NULL,
  `payment_method` VARCHAR(64) NOT NULL,
  `payment_method_label` VARCHAR(120) DEFAULT NULL,
  `total_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `reason` TEXT DEFAULT NULL,
  `payer_name` VARCHAR(120) DEFAULT NULL,
  `approver_name` VARCHAR(120) DEFAULT NULL,
  `notes` TEXT DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_acq_sr_no` (`receipt_no`),
  INDEX `idx_acq_sr_po_id` (`po_id`),
  INDEX `idx_acq_sr_fy` (`fiscal_year`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A9. รายการสินค้าในบิลเงินสด / ใบเสร็จรับเงิน
CREATE TABLE IF NOT EXISTS `acq_substitute_receipt_items` (
  `id` VARCHAR(64) NOT NULL,
  `substitute_receipt_id` VARCHAR(64) NOT NULL,
  `line_order` INT NOT NULL DEFAULT 1,
  `description` VARCHAR(500) NOT NULL,
  `quantity` DECIMAL(12, 2) NOT NULL DEFAULT 1.00,
  `unit` VARCHAR(64) DEFAULT 'เล่ม',
  `unit_price` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (`id`),
  INDEX `idx_acq_sri_sr_id` (`substitute_receipt_id`),
  CONSTRAINT `fk_acq_sri_sr` FOREIGN KEY (`substitute_receipt_id`) REFERENCES `acq_substitute_receipts` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A10. คลังจัดเก็บเอกสารงบประมาณ / หนังสือขออนุมัติ / ใบสำคัญรับเงิน
CREATE TABLE IF NOT EXISTS `acq_budget_documents` (
  `id` VARCHAR(64) NOT NULL,
  `fiscal_year` VARCHAR(10) NOT NULL DEFAULT '2569',
  `category` ENUM('budget_doc','approval_letter','receipt_voucher','official_receipt','procurement_doc','project_report') NOT NULL,
  `document_no` VARCHAR(120) NOT NULL,
  `document_date` DATE NOT NULL,
  `title` VARCHAR(500) NOT NULL,
  `department` VARCHAR(160) DEFAULT NULL,
  `reference_no` VARCHAR(120) DEFAULT NULL,
  `amount` DECIMAL(14, 2) DEFAULT NULL,
  `notes` TEXT DEFAULT NULL,
  `file_name` VARCHAR(255) DEFAULT NULL,
  `file_mime_type` VARCHAR(100) DEFAULT NULL,
  `file_data_url` LONGTEXT DEFAULT NULL,
  `file_size` BIGINT DEFAULT NULL,
  `uploaded_by` VARCHAR(120) NOT NULL,
  `uploaded_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_acq_bdoc_fy` (`fiscal_year`),
  INDEX `idx_acq_bdoc_cat` (`category`),
  INDEX `idx_acq_bdoc_date` (`document_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A11. การตั้งค่าข้อมูลหลักงานจัดหา / จัดซื้อ / การเงิน (Master Settings)
CREATE TABLE IF NOT EXISTS `acq_master_settings` (
  `id` TINYINT NOT NULL DEFAULT 1,
  `receipt_conditions_json` LONGTEXT NOT NULL,
  `account_categories_json` LONGTEXT NOT NULL,
  `expense_categories_json` LONGTEXT NOT NULL,
  `budget_categories_json` LONGTEXT NOT NULL,
  `payment_methods_json` LONGTEXT NOT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- =============================================================================
-- หมวด B: การเงิน กระแสเงินสด ปิดยอดประจำวัน และ POS ค่าปรับ (Finance & Billing POS)
-- =============================================================================

-- B1. สมุดบัญชีรายรับ-รายจ่าย / กระแสเงินสด (Cash Flow Entries)
CREATE TABLE IF NOT EXISTS `fin_cashflow_entries` (
  `id` VARCHAR(80) NOT NULL,
  `entry_type` ENUM('income','expense') NOT NULL,
  `entry_date` DATE NOT NULL,
  `document_date` DATE DEFAULT NULL,
  `document_no` VARCHAR(120) DEFAULT NULL,
  `category` VARCHAR(160) NOT NULL,
  `item_type` VARCHAR(160) DEFAULT NULL,
  `title` VARCHAR(500) NOT NULL,
  `reference_no` VARCHAR(120) DEFAULT NULL,
  `payment_method` ENUM('cash','transfer','qr','cheque') NOT NULL DEFAULT 'cash',
  `payment_method_label` VARCHAR(120) DEFAULT NULL,
  `amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `fund_id` VARCHAR(64) DEFAULT NULL,
  `linked_receipt_id` VARCHAR(64) DEFAULT NULL,
  `linked_po_id` VARCHAR(64) DEFAULT NULL,
  `linked_member_account_key` VARCHAR(120) DEFAULT NULL,
  `member_mbrid` INT DEFAULT NULL,
  `member_barcode` VARCHAR(64) DEFAULT NULL,
  `member_name` VARCHAR(255) DEFAULT NULL,
  `member_department` VARCHAR(160) DEFAULT NULL,
  `attachment_name` VARCHAR(255) DEFAULT NULL,
  `attachment_mime_type` VARCHAR(100) DEFAULT NULL,
  `attachment_data_url` LONGTEXT DEFAULT NULL,
  `recorded_by` VARCHAR(120) NOT NULL,
  `notes` TEXT DEFAULT NULL,
  `is_voided` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_fin_cf_date` (`entry_date`),
  INDEX `idx_fin_cf_type` (`entry_type`),
  INDEX `idx_fin_cf_cat` (`category`),
  INDEX `idx_fin_cf_po` (`linked_po_id`),
  INDEX `idx_fin_cf_member` (`member_mbrid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- B2. รายงานปิดยอดเงินสดประจำวัน (Daily Cash Closings)
CREATE TABLE IF NOT EXISTS `fin_daily_cash_closings` (
  `id` VARCHAR(64) NOT NULL,
  `closing_date` DATE NOT NULL,
  `opening_float` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `expected_cash_income` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `expected_cash_expense` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `expected_transfer_income` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `expected_transfer_expense` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `expected_net_transfer` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `expected_expense` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `counted_drawer_cash` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `counted_bank_transfer` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `cash_variance` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `transfer_variance` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `variance` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `receipt_count` INT NOT NULL DEFAULT 0,
  `closed_by` VARCHAR(120) NOT NULL,
  `closed_at` DATETIME NOT NULL,
  `notes` TEXT DEFAULT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_fin_close_date` (`closing_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- B3. เอกสารสรุปยอดรับชำระค่าปรับ (Fine Summary Archives)
CREATE TABLE IF NOT EXISTS `fin_fine_summary_archives` (
  `id` VARCHAR(64) NOT NULL,
  `doc_no` VARCHAR(64) NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `start_date` DATE NOT NULL,
  `end_date` DATE NOT NULL,
  `category_filter` VARCHAR(120) DEFAULT NULL,
  `created_at` DATETIME NOT NULL,
  `created_by` VARCHAR(120) NOT NULL,
  `total_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `record_count` INT NOT NULL DEFAULT 0,
  `notes` TEXT DEFAULT NULL,
  `records_json` LONGTEXT NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_fin_fsa_doc_no` (`doc_no`),
  INDEX `idx_fin_fsa_dates` (`start_date`, `end_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- B4. ใบแจ้งหนี้ค่าปรับ / หนังสือชำรุด-สูญหาย / ค่าบริการ (Billing Notices)
CREATE TABLE IF NOT EXISTS `fin_billing_notices` (
  `id` VARCHAR(64) NOT NULL,
  `notice_no` VARCHAR(64) NOT NULL,
  `member_mbrid` INT DEFAULT NULL,
  `member_barcode` VARCHAR(64) NOT NULL,
  `member_name` VARCHAR(255) NOT NULL,
  `member_class` VARCHAR(120) DEFAULT NULL,
  `reason_type` ENUM('overdue_fine','damaged_lost','membership_fee','printing_service','other') NOT NULL,
  `account_category` VARCHAR(160) DEFAULT NULL,
  `incident_subtype` ENUM('lost','damaged') DEFAULT NULL,
  `book_title` VARCHAR(500) DEFAULT NULL,
  `books_json` LONGTEXT DEFAULT NULL,
  `overdue_days` INT DEFAULT 0,
  `overdue_fine_amount` DECIMAL(14, 2) DEFAULT 0.00,
  `book_replacement_amount` DECIMAL(14, 2) DEFAULT 0.00,
  `processing_fee` DECIMAL(14, 2) DEFAULT 0.00,
  `compensation_option` ENUM('pay_money','replace_book','undecided') DEFAULT NULL,
  `librarian_name` VARCHAR(120) DEFAULT NULL,
  `description` TEXT NOT NULL,
  `original_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `waived_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `net_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `status` ENUM('unpaid','paid','waived','voided') NOT NULL DEFAULT 'unpaid',
  `created_at` DATETIME NOT NULL,
  `due_date` DATE NOT NULL,
  `receipt_no` VARCHAR(64) DEFAULT NULL,
  `backend_fine_id` VARCHAR(64) DEFAULT NULL,
  `waiver_reason` TEXT DEFAULT NULL,
  `approved_by` VARCHAR(120) DEFAULT NULL,
  `payload_json` LONGTEXT DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_fin_notice_no` (`notice_no`),
  INDEX `idx_fin_notice_member` (`member_barcode`),
  INDEX `idx_fin_notice_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- B5. ใบเสร็จรับเงิน POS / E-Receipt (Financial Receipts)
CREATE TABLE IF NOT EXISTS `fin_receipts` (
  `id` VARCHAR(64) NOT NULL,
  `receipt_no` VARCHAR(64) NOT NULL,
  `notice_id` VARCHAR(64) DEFAULT NULL,
  `notice_no` VARCHAR(64) DEFAULT NULL,
  `payer_name` VARCHAR(255) NOT NULL,
  `payer_code` VARCHAR(64) NOT NULL,
  `payer_class` VARCHAR(120) DEFAULT NULL,
  `account_category` VARCHAR(160) DEFAULT NULL,
  `items_json` LONGTEXT NOT NULL,
  `total_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `payment_method` ENUM('cash','transfer','qr') NOT NULL DEFAULT 'cash',
  `payment_method_label` VARCHAR(120) DEFAULT NULL,
  `receipt_format` ENUM('paper','e_receipt') NOT NULL DEFAULT 'paper',
  `issued_at` DATETIME NOT NULL,
  `issued_by` VARCHAR(120) NOT NULL,
  `status` ENUM('issued','voided') NOT NULL DEFAULT 'issued',
  `notes` TEXT DEFAULT NULL,
  `void_reason` TEXT DEFAULT NULL,
  `voided_by` VARCHAR(120) DEFAULT NULL,
  `voided_at` DATETIME DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_fin_receipt_no` (`receipt_no`),
  INDEX `idx_fin_rcp_notice` (`notice_id`),
  INDEX `idx_fin_rcp_status` (`status`),
  INDEX `idx_fin_rcp_issued` (`issued_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- B6. ประวัติการยกเลิกใบเสร็จ / ยกเว้นค่าปรับ (Void & Waiver Audit Logs)
CREATE TABLE IF NOT EXISTS `fin_void_waiver_audit_logs` (
  `id` VARCHAR(64) NOT NULL,
  `action_type` ENUM('void_receipt','waive_fine','void_notice') NOT NULL,
  `document_no` VARCHAR(64) NOT NULL,
  `target_name` VARCHAR(255) NOT NULL,
  `original_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `adjusted_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `reason` TEXT NOT NULL,
  `approved_by` VARCHAR(120) NOT NULL,
  `logged_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_fin_vwal_doc` (`document_no`),
  INDEX `idx_fin_vwal_time` (`logged_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- B7. การตั้งค่ารายงานการเงินและการปิดยอด (Finance Report Settings)
CREATE TABLE IF NOT EXISTS `fin_report_settings` (
  `id` TINYINT NOT NULL DEFAULT 1,
  `default_opening_float` DECIMAL(14, 2) NOT NULL DEFAULT 1000.00,
  `variance_alert_threshold` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `require_note_on_variance` TINYINT(1) NOT NULL DEFAULT 1,
  `auto_sync_member_fines` TINYINT(1) NOT NULL DEFAULT 1,
  `fine_summary_prefix` VARCHAR(16) NOT NULL DEFAULT 'FNS',
  `closing_approver_title` VARCHAR(255) DEFAULT NULL,
  `fine_summary_footer_note` TEXT DEFAULT NULL,
  `notice_prefix` VARCHAR(16) NOT NULL DEFAULT 'INV',
  `lost_notice_prefix` VARCHAR(16) NOT NULL DEFAULT 'LIB',
  `receipt_prefix` VARCHAR(16) NOT NULL DEFAULT 'RCP',
  `default_processing_fee` DECIMAL(14, 2) NOT NULL DEFAULT 50.00,
  `default_due_days` INT NOT NULL DEFAULT 14,
  `require_approver_for_waiver_void` TINYINT(1) NOT NULL DEFAULT 1,
  `bank_name` VARCHAR(160) DEFAULT NULL,
  `bank_account_no` VARCHAR(64) DEFAULT NULL,
  `bank_account_name` VARCHAR(255) DEFAULT NULL,
  `prompt_pay_id` VARCHAR(64) DEFAULT NULL,
  `notice_footer_note` TEXT DEFAULT NULL,
  `receipt_footer_note` TEXT DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- =============================================================================
-- หมวด C: ระบบบริหารโครงการและรายงานผล PDCA (School Project Management)
-- =============================================================================

-- C1. แบบเสนอโครงการ (Project Proposals)
CREATE TABLE IF NOT EXISTS `school_project_proposals` (
  `id` VARCHAR(64) NOT NULL,
  `fiscal_year` VARCHAR(10) NOT NULL DEFAULT '2569',
  `sequence_no` VARCHAR(32) DEFAULT NULL,
  `catalog_project_id` VARCHAR(64) DEFAULT NULL,
  `title` VARCHAR(500) NOT NULL,
  `responsible_name` VARCHAR(255) NOT NULL,
  `responsible_position` VARCHAR(255) DEFAULT NULL,
  `department` VARCHAR(64) NOT NULL DEFAULT 'งานสนับสนุน',
  `plan_level` VARCHAR(64) NOT NULL DEFAULT 'ทั้งสองระดับ',
  `nature` VARCHAR(64) NOT NULL DEFAULT 'โครงการต่อเนื่อง',
  `status` ENUM('draft','pending_approval','approved','completed') NOT NULL DEFAULT 'draft',
  `linked_fund_id` VARCHAR(255) DEFAULT NULL,
  `linked_fund_code` VARCHAR(255) DEFAULT NULL,
  `linked_fund_name` VARCHAR(255) DEFAULT NULL,
  `total_planned_income` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `total_planned_expense` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `target_average_percent` DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  `policy_alignment_json` LONGTEXT DEFAULT NULL,
  `rationale` LONGTEXT DEFAULT NULL,
  `activities_json` LONGTEXT DEFAULT NULL,
  `pdca_phases_json` LONGTEXT DEFAULT NULL,
  `income_items_json` LONGTEXT DEFAULT NULL,
  `expense_groups_json` LONGTEXT DEFAULT NULL,
  `support_info_json` LONGTEXT DEFAULT NULL,
  `expected_benefits_json` LONGTEXT DEFAULT NULL,
  `executive_approvals_json` LONGTEXT DEFAULT NULL,
  `payload_json` LONGTEXT NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_spp_fy` (`fiscal_year`),
  INDEX `idx_spp_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- C2. รายงานผลการดำเนินงานและประเมินโครงการ (Project Evaluation Reports)
CREATE TABLE IF NOT EXISTS `school_project_evaluations` (
  `id` VARCHAR(64) NOT NULL,
  `proposal_id` VARCHAR(64) NOT NULL,
  `fiscal_year` VARCHAR(10) NOT NULL DEFAULT '2569',
  `memo_doc_no` VARCHAR(120) DEFAULT NULL,
  `memo_date` DATE DEFAULT NULL,
  `objective_achieved` ENUM('achieved','not_achieved') NOT NULL DEFAULT 'achieved',
  `schedule_status` ENUM('on_time','delayed') NOT NULL DEFAULT 'on_time',
  `planned_expense_total` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `actual_expense_total` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `outcome_average_percent` DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  `opec_quality_level` TINYINT NOT NULL DEFAULT 5,
  `opec_quality_label` VARCHAR(120) DEFAULT NULL,
  `income_rows_json` LONGTEXT DEFAULT NULL,
  `expense_rows_json` LONGTEXT DEFAULT NULL,
  `output_rows_json` LONGTEXT DEFAULT NULL,
  `outcome_rows_json` LONGTEXT DEFAULT NULL,
  `community_participation_json` LONGTEXT DEFAULT NULL,
  `summary_notes_json` LONGTEXT DEFAULT NULL,
  `photos_json` LONGTEXT DEFAULT NULL,
  `attachments_json` LONGTEXT DEFAULT NULL,
  `payload_json` LONGTEXT NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_spe_proposal` (`proposal_id`),
  INDEX `idx_spe_fy` (`fiscal_year`),
  CONSTRAINT `fk_spe_proposal` FOREIGN KEY (`proposal_id`) REFERENCES `school_project_proposals` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- =============================================================================
-- หมวด D: งานดูแลระบบส่วนเสริม พอร์ทัล OPAC แจ้งเตือน และบันทึกกิจกรรมห้องสมุด
-- =============================================================================

-- D1. บทความและข่าวประชาสัมพันธ์ห้องสมุด (Articles & News)
CREATE TABLE IF NOT EXISTS `portal_articles_news` (
  `id` VARCHAR(64) NOT NULL,
  `title` VARCHAR(500) NOT NULL,
  `category` VARCHAR(120) NOT NULL,
  `tags_json` TEXT DEFAULT NULL,
  `summary` TEXT DEFAULT NULL,
  `content` LONGTEXT DEFAULT NULL,
  `cover_image_url` LONGTEXT DEFAULT NULL,
  `media_url` TEXT DEFAULT NULL,
  `attachments_json` LONGTEXT DEFAULT NULL,
  `linked_books_json` LONGTEXT DEFAULT NULL,
  `author` VARCHAR(120) DEFAULT NULL,
  `published_at` VARCHAR(32) DEFAULT NULL,
  `publish_status` ENUM('draft','published','scheduled','archived') NOT NULL DEFAULT 'published',
  `scheduled_at` VARCHAR(32) DEFAULT NULL,
  `expires_at` VARCHAR(32) DEFAULT NULL,
  `is_published` TINYINT(1) NOT NULL DEFAULT 1,
  `is_pinned` TINYINT(1) NOT NULL DEFAULT 0,
  `featured_on_opac` TINYINT(1) NOT NULL DEFAULT 0,
  `views` INT NOT NULL DEFAULT 0,
  `last_viewed_at` DATETIME DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_pan_cat` (`category`),
  INDEX `idx_pan_status` (`publish_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- D2. การตั้งค่าหน้าสืบค้น OPAC (OPAC Settings)
CREATE TABLE IF NOT EXISTS `portal_opac_settings` (
  `id` TINYINT NOT NULL DEFAULT 1,
  `opac_title` VARCHAR(255) NOT NULL,
  `opac_subtitle` TEXT DEFAULT NULL,
  `opac_welcome_banner` TEXT DEFAULT NULL,
  `opac_url` TEXT DEFAULT NULL,
  `default_search_scope` VARCHAR(32) NOT NULL DEFAULT 'all',
  `results_per_page` INT NOT NULL DEFAULT 20,
  `config_json` LONGTEXT NOT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- D3. การตั้งค่าธีมและหน้าจอระบบ (System Screen Settings)
CREATE TABLE IF NOT EXISTS `portal_system_screen_settings` (
  `id` TINYINT NOT NULL DEFAULT 1,
  `layout_template` VARCHAR(64) NOT NULL DEFAULT 'classic_portal',
  `accent_theme` VARCHAR(32) NOT NULL DEFAULT 'amber',
  `font_family` VARCHAR(64) NOT NULL DEFAULT 'Prompt',
  `banner_title` VARCHAR(255) DEFAULT NULL,
  `config_json` LONGTEXT NOT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- D4. การตั้งค่าการแจ้งเตือน LINE / Email และเทมเพลต (Notification Settings)
CREATE TABLE IF NOT EXISTS `portal_notification_settings` (
  `id` TINYINT NOT NULL DEFAULT 1,
  `line_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `line_provider` VARCHAR(32) NOT NULL DEFAULT 'messaging_api',
  `line_sender_name` VARCHAR(120) DEFAULT NULL,
  `email_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `email_sender_name` VARCHAR(160) DEFAULT NULL,
  `email_sender_address` VARCHAR(160) DEFAULT NULL,
  `smtp_host` VARCHAR(160) DEFAULT NULL,
  `smtp_port` INT NOT NULL DEFAULT 587,
  `auto_send_daily_time` VARCHAR(10) DEFAULT '08:30',
  `templates_json` LONGTEXT NOT NULL,
  `config_json` LONGTEXT NOT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- D5. บันทึกการเข้าใช้บริการห้องสมุด (Library Attendance Check-in)
CREATE TABLE IF NOT EXISTS `library_attendance_logs` (
  `id` VARCHAR(64) NOT NULL,
  `mbrid` INT NOT NULL DEFAULT 0,
  `barcode` VARCHAR(64) NOT NULL,
  `member_name` VARCHAR(255) NOT NULL,
  `degree` VARCHAR(160) DEFAULT NULL,
  `member_class` VARCHAR(120) DEFAULT NULL,
  `image_url` LONGTEXT DEFAULT NULL,
  `purpose` VARCHAR(255) DEFAULT NULL,
  `checked_in_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_att_barcode` (`barcode`),
  INDEX `idx_att_time` (`checked_in_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- D6. บันทึกการใช้บริการเครื่องคอมพิวเตอร์ (Computer Usage Logs)
CREATE TABLE IF NOT EXISTS `library_computer_usage_logs` (
  `id` VARCHAR(64) NOT NULL,
  `station_id` VARCHAR(32) NOT NULL,
  `mbrid` INT NOT NULL DEFAULT 0,
  `barcode` VARCHAR(64) NOT NULL,
  `member_name` VARCHAR(255) NOT NULL,
  `degree` VARCHAR(160) DEFAULT NULL,
  `purpose` VARCHAR(255) DEFAULT NULL,
  `started_at` DATETIME NOT NULL,
  `ended_at` DATETIME DEFAULT NULL,
  `status` ENUM('active','completed') NOT NULL DEFAULT 'active',
  PRIMARY KEY (`id`),
  INDEX `idx_pc_station` (`station_id`, `status`),
  INDEX `idx_pc_start` (`started_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- D7. บันทึกประวัติการใช้งานระบบ (System Usage Activity Logs - เดิมเก็บเฉพาะ localStorage)
CREATE TABLE IF NOT EXISTS `system_usage_logs` (
  `id` VARCHAR(64) NOT NULL,
  `activity` VARCHAR(500) NOT NULL,
  `user_name` VARCHAR(120) NOT NULL,
  `ip_address` VARCHAR(64) DEFAULT NULL,
  `category` VARCHAR(64) NOT NULL DEFAULT 'system',
  `logged_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_sul_time` (`logged_at`),
  INDEX `idx_sul_user` (`user_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- D8. บันทึกประวัติการส่งแจ้งเตือน LINE / Email (Notification Delivery Logs - เดิมเก็บเฉพาะ localStorage)
CREATE TABLE IF NOT EXISTS `notification_delivery_logs` (
  `id` VARCHAR(64) NOT NULL,
  `template_id` VARCHAR(64) DEFAULT NULL,
  `template_title` VARCHAR(255) NOT NULL,
  `channel` ENUM('LINE','Email') NOT NULL,
  `recipient_name` VARCHAR(255) NOT NULL,
  `recipient_barcode` VARCHAR(64) DEFAULT NULL,
  `recipient_contact` VARCHAR(255) DEFAULT NULL,
  `book_title` VARCHAR(500) DEFAULT NULL,
  `status` VARCHAR(64) NOT NULL,
  `delivery_mode` ENUM('live','preview') NOT NULL DEFAULT 'preview',
  `sent_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_ndl_time` (`sent_at`),
  INDEX `idx_ndl_channel` (`channel`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- =============================================================================
-- หมวด E: ข้อมูลงานทรัพยากรเสริม & สถิติ OPAC ที่เดิมเก็บเฉพาะ localStorage
-- =============================================================================

-- E1. หมายเหตุหนังสือชำรุด / ซ่อมแซม (Damaged Books Repair Notes)
CREATE TABLE IF NOT EXISTS `catalog_damaged_books_notes` (
  `book_id` VARCHAR(80) NOT NULL,
  `note_text` TEXT NOT NULL,
  `updated_by` VARCHAR(120) DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`book_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E2. สถิติคำค้นหาบนหน้า OPAC (OPAC Search Keyword Logs)
CREATE TABLE IF NOT EXISTS `opac_search_keyword_logs` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `keyword` VARCHAR(255) NOT NULL,
  `search_scope` VARCHAR(32) NOT NULL DEFAULT 'all',
  `result_count` INT NOT NULL DEFAULT 0,
  `searched_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_oskl_kw` (`keyword`),
  INDEX `idx_oskl_time` (`searched_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E3. สถิติยอดเข้าชมรายละเอียดหนังสือบน OPAC (OPAC Bib View Counts)
CREATE TABLE IF NOT EXISTS `opac_bib_view_counts` (
  `book_id` VARCHAR(80) NOT NULL,
  `view_count` INT NOT NULL DEFAULT 0,
  `last_viewed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`book_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E4. การตั้งค่าเลขทะเบียนหนังสือแยกตามสาขา (Branch Accession Configs)
CREATE TABLE IF NOT EXISTS `branch_accession_configs` (
  `branch_name` VARCHAR(160) NOT NULL,
  `prefix` VARCHAR(32) DEFAULT '',
  `digits` INT NOT NULL DEFAULT 10,
  `next_number` VARCHAR(64) NOT NULL DEFAULT '0000000001',
  `config_json` TEXT DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`branch_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E5. รายการหนังสือแนะนำ (Recommended Books)
CREATE TABLE IF NOT EXISTS `recommended_books` (
  `book_id` VARCHAR(80) NOT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`book_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- =============================================================================
-- หมวด F: ตารางกลาง Master Sync & ตารางหลักสำหรับจัดเก็บทุกฟอร์มลง MySQL
-- =============================================================================

-- F1. ตาราง Master Config Key-Value (รองรับทุก config key ของระบบ)
CREATE TABLE IF NOT EXISTS `system_admin_configs` (
  `config_key` VARCHAR(64) NOT NULL,
  `config_value` LONGTEXT NOT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`config_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- F2. ตารางตั้งค่าเลขทะเบียนและบาร์โค้ด (settings_sbs)
CREATE TABLE IF NOT EXISTS `settings_sbs` (
  `fld_id` VARCHAR(100) NOT NULL,
  `fld_value` VARCHAR(250) NOT NULL,
  PRIMARY KEY (`fld_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- F3. ตารางหนังสือหลัก (books) และตารางทำงาน MARC 21 (marc21_records)
CREATE TABLE IF NOT EXISTS `books` (
  `id` VARCHAR(80) NOT NULL,
  `title` TEXT NOT NULL,
  `subtitle` TEXT DEFAULT NULL,
  `author` TEXT DEFAULT NULL,
  `co_authors` TEXT DEFAULT NULL,
  `isbn` VARCHAR(64) DEFAULT NULL,
  `barcode` VARCHAR(64) DEFAULT NULL,
  `accession_no` VARCHAR(64) DEFAULT NULL,
  `publisher` VARCHAR(255) DEFAULT NULL,
  `publication_place` VARCHAR(160) DEFAULT NULL,
  `publication_year` VARCHAR(32) DEFAULT NULL,
  `edition` VARCHAR(120) DEFAULT NULL,
  `pages` VARCHAR(120) DEFAULT NULL,
  `language` VARCHAR(64) DEFAULT 'ไทย',
  `category` VARCHAR(160) DEFAULT NULL,
  `storage_location` VARCHAR(160) DEFAULT NULL,
  `resource_type` VARCHAR(160) DEFAULT NULL,
  `library_branch` VARCHAR(160) DEFAULT NULL,
  `subject` TEXT DEFAULT NULL,
  `keywords` TEXT DEFAULT NULL,
  `call_number` VARCHAR(120) DEFAULT NULL,
  `ddc` VARCHAR(64) DEFAULT NULL,
  `price` VARCHAR(64) DEFAULT NULL,
  `series` VARCHAR(255) DEFAULT NULL,
  `translator` VARCHAR(255) DEFAULT NULL,
  `illustration` TEXT DEFAULT NULL,
  `cover_image` LONGTEXT DEFAULT NULL,
  `cover_source` VARCHAR(120) DEFAULT NULL,
  `description` LONGTEXT DEFAULT NULL,
  `status` VARCHAR(64) DEFAULT 'พร้อมให้บริการ',
  `source` VARCHAR(120) DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_books_barcode` (`barcode`),
  INDEX `idx_books_accession` (`accession_no`),
  INDEX `idx_books_isbn` (`isbn`),
  INDEX `idx_books_branch` (`library_branch`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `marc21_records` (
  `id` VARCHAR(80) NOT NULL,
  `accession_no` VARCHAR(64) DEFAULT NULL,
  `isbn` VARCHAR(64) DEFAULT NULL,
  `title_245a` TEXT NOT NULL,
  `author_personal` TEXT DEFAULT NULL,
  `library_branch` VARCHAR(160) DEFAULT NULL,
  `resource_type` VARCHAR(160) DEFAULT NULL,
  `storage_location` VARCHAR(160) DEFAULT NULL,
  `status` VARCHAR(64) DEFAULT 'พร้อมให้บริการ',
  `marc_tags_json` LONGTEXT DEFAULT NULL,
  `payload_json` LONGTEXT NOT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_marc21_acc` (`accession_no`),
  INDEX `idx_marc21_isbn` (`isbn`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- F4. ตารางสมาชิกและบัญชีค่าปรับสมาชิก (member, member_account, biblio_hold)
CREATE TABLE IF NOT EXISTS `member` (
  `mbrid` INT NOT NULL,
  `barcode_nmbr` VARCHAR(64) NOT NULL,
  `create_dt` DATETIME DEFAULT NULL,
  `last_change_dt` DATETIME DEFAULT NULL,
  `last_name` VARCHAR(120) DEFAULT NULL,
  `first_name` VARCHAR(120) DEFAULT NULL,
  `address` TEXT DEFAULT NULL,
  `home_phone` VARCHAR(64) DEFAULT NULL,
  `work_phone` VARCHAR(64) DEFAULT NULL,
  `email` VARCHAR(160) DEFAULT NULL,
  `classification` SMALLINT DEFAULT 1,
  `degree_cd` SMALLINT DEFAULT 1,
  `payload_json` LONGTEXT DEFAULT NULL,
  PRIMARY KEY (`mbrid`),
  INDEX `idx_member_barcode` (`barcode_nmbr`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `member_account` (
  `mbrid` INT NOT NULL,
  `transid` INT NOT NULL,
  `create_dt` DATETIME NOT NULL,
  `create_userid` INT NOT NULL DEFAULT 1,
  `transaction_type_cd` VARCHAR(8) NOT NULL,
  `amount` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  `description` VARCHAR(255) DEFAULT NULL,
  PRIMARY KEY (`mbrid`, `transid`),
  INDEX `idx_ma_create_dt` (`create_dt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `biblio_hold` (
  `holdid` VARCHAR(64) NOT NULL,
  `bibid` VARCHAR(80) DEFAULT NULL,
  `copyid` VARCHAR(80) DEFAULT NULL,
  `mbrid` INT NOT NULL,
  `hold_begin_dt` DATETIME NOT NULL,
  `expires_at` DATETIME DEFAULT NULL,
  `status` ENUM('active','fulfilled','cancelled') NOT NULL DEFAULT 'active',
  `payload_json` LONGTEXT DEFAULT NULL,
  PRIMARY KEY (`holdid`),
  INDEX `idx_bh_mbrid` (`mbrid`),
  INDEX `idx_bh_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- F5. ตารางควบคุมรายการชื่อและประวัติการสแกน (authority_control, scan_history)
CREATE TABLE IF NOT EXISTS `authority_control` (
  `id` VARCHAR(80) NOT NULL,
  `heading_type` VARCHAR(64) DEFAULT NULL,
  `authorized_heading` VARCHAR(500) NOT NULL,
  `payload_json` LONGTEXT DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_ac_heading` (`authorized_heading`(191))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `scan_history` (
  `id` VARCHAR(80) NOT NULL,
  `image_url` LONGTEXT DEFAULT NULL,
  `extracted_text` LONGTEXT DEFAULT NULL,
  `detected_title` VARCHAR(500) DEFAULT NULL,
  `detected_author` VARCHAR(255) DEFAULT NULL,
  `matched_book_id` VARCHAR(80) DEFAULT NULL,
  `similarity_score` DECIMAL(6, 4) DEFAULT NULL,
  `search_status` VARCHAR(64) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_sh_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

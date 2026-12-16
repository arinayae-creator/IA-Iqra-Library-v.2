import mysql, { type Pool, type PoolConnection, type RowDataPacket } from 'mysql2/promise';
import fs from 'fs';
import path from 'path';

let pool: Pool | null = null;
let schemaInitialized = false;
let schemaInitPromise: Promise<boolean> | null = null;
let lastConnectionFailureAt = 0;
let lastConnectionFailureLogAt = 0;

const MYSQL_RETRY_BACKOFF_MS = 60_000;
const DEFAULT_MYSQL_DATABASE = 'library@iabs';

const VALID_CONFIG_KEY_RE = /^[a-z0-9_]{1,64}$/;
const PRIVATE_CONFIG_KEYS = new Set([
  'admin_auth_secret',
  'admin_session_secret',
  'staff_profiles',
  'member_notifications_store',
  'member_profiles_audit',
]);

export function isValidConfigKey(key: string): boolean {
  if (typeof key !== 'string' || !VALID_CONFIG_KEY_RE.test(key)) return false;
  if (PRIVATE_CONFIG_KEYS.has(key)) return false;
  if (key.startsWith('admin_auth_') || key.includes('secret')) return false;
  return true;
}

export function getMySqlDatabaseName(): string {
  return process.env.MYSQL_DATABASE?.trim() || DEFAULT_MYSQL_DATABASE;
}

export function isMySqlConfigured(): boolean {
  return Boolean(
    process.env.MYSQL_HOST?.trim() &&
      process.env.MYSQL_USER?.trim() &&
      getMySqlDatabaseName()
  );
}

function isInFailureBackoff(): boolean {
  return lastConnectionFailureAt > 0 && Date.now() - lastConnectionFailureAt < MYSQL_RETRY_BACKOFF_MS;
}

function recordConnectionFailure(context: string, err: unknown): void {
  const now = Date.now();
  lastConnectionFailureAt = now;
  if (now - lastConnectionFailureLogAt > MYSQL_RETRY_BACKOFF_MS) {
    lastConnectionFailureLogAt = now;
    const msg = err instanceof Error ? err.message : 'connection error';
    console.warn(`[MySQL] ${context} unavailable (${msg}); backing off for ${MYSQL_RETRY_BACKOFF_MS / 1000}s and using Supabase fallback.`);
  }
}

function getPool(): Pool | null {
  if (!isMySqlConfigured()) return null;
  if (!pool) {
    const port = Number(process.env.MYSQL_PORT || 3306);
    const useSsl = String(process.env.MYSQL_SSL || '').toLowerCase() === 'true';
    pool = mysql.createPool({
      host: process.env.MYSQL_HOST?.trim(),
      port: Number.isFinite(port) && port > 0 ? port : 3306,
      user: process.env.MYSQL_USER?.trim(),
      password: process.env.MYSQL_PASSWORD || '',
      database: getMySqlDatabaseName(),
      charset: 'utf8mb4',
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      connectTimeout: 5000,
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    });
    // Prevent idle/dropped MySQL socket errors from crashing the server process
    const rawPool = (pool as unknown as { pool?: { on?: (event: string, listener: (err: Error) => void) => void } }).pool;
    rawPool?.on?.('error', (err: Error) => {
      recordConnectionFailure('Pool socket', err);
    });
  }
  return pool;
}

function toSqlDate(val: unknown): string | null {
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

function formatBangkokSqlDateTime(dt: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(dt);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')}:${get('second')}`;
}

function toSqlDateTime(val: unknown): string | null {
  if (!val) return null;
  const raw = String(val).trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(raw)) {
    const clean = raw.slice(0, 19).replace('T', ' ');
    const y = parseInt(clean.slice(0, 4), 10);
    if (y > 2400) return `${y - 543}${clean.slice(4)}`;
    return clean;
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    const dateOnly = toSqlDate(raw);
    return dateOnly ? `${dateOnly} 00:00:00` : null;
  }
  return formatBangkokSqlDateTime(d);
}

function nowSqlDateTime(): string {
  return formatBangkokSqlDateTime(new Date());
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

function jsonStr(val: unknown): string {
  try {
    return JSON.stringify(val ?? null);
  } catch {
    return 'null';
  }
}

function safeEnum<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  const s = String(val || '').trim() as T;
  return allowed.includes(s) ? s : fallback;
}

// Core mylib2020 System Admin DDL (guaranteed to exist when syncing System Admin to MySQL)
const CORE_ADMIN_DDL_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS \`settings\` (
    \`id\` INT NOT NULL DEFAULT 1,
    \`library_name\` VARCHAR(128) DEFAULT 'IAB IQRA LIBRARY',
    \`library_name_en\` VARCHAR(255) DEFAULT NULL,
    \`institution_name\` VARCHAR(255) DEFAULT NULL,
    \`tax_id\` VARCHAR(64) DEFAULT NULL,
    \`library_code\` VARCHAR(50) DEFAULT NULL,
    \`marc_org_code\` VARCHAR(50) DEFAULT NULL,
    \`library_address\` TEXT DEFAULT NULL,
    \`library_image_url\` LONGTEXT DEFAULT NULL,
    \`library_hours\` VARCHAR(128) DEFAULT NULL,
    \`library_hours_weekend\` VARCHAR(128) DEFAULT NULL,
    \`library_phone\` VARCHAR(64) DEFAULT NULL,
    \`line_id\` VARCHAR(120) DEFAULT NULL,
    \`library_url\` TEXT DEFAULT NULL,
    \`opac_url\` TEXT DEFAULT NULL,
    \`email_settings\` VARCHAR(250) DEFAULT NULL,
    \`session_timeout\` SMALLINT NOT NULL DEFAULT 120,
    \`items_per_page\` SMALLINT NOT NULL DEFAULT 30,
    \`hold_max_days\` SMALLINT NOT NULL DEFAULT 7,
    \`font_normal\` VARCHAR(40) DEFAULT 'Prompt',
    \`font_size\` SMALLINT DEFAULT 16,
    \`payload_json\` LONGTEXT DEFAULT NULL,
    \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS \`branch_dm\` (
    \`code\` SMALLINT NOT NULL,
    \`branch_code\` VARCHAR(32) DEFAULT NULL,
    \`description\` VARCHAR(120) NOT NULL,
    \`default_flg\` VARCHAR(10) DEFAULT 'N',
    \`building\` TEXT DEFAULT NULL,
    \`librarian\` TEXT DEFAULT NULL,
    \`phone\` VARCHAR(64) DEFAULT NULL,
    \`open_hours\` TEXT DEFAULT NULL,
    \`status\` VARCHAR(40) DEFAULT 'เปิดให้บริการ',
    \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`code\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS \`collection_dm\` (
    \`code\` SMALLINT NOT NULL,
    \`description\` VARCHAR(120) NOT NULL,
    \`default_flg\` CHAR(1) NOT NULL DEFAULT 'N',
    \`days_due_back\` SMALLINT NOT NULL DEFAULT 5,
    \`daily_late_fee\` DECIMAL(6,2) NOT NULL DEFAULT 1.00,
    \`color1\` VARCHAR(15) DEFAULT NULL,
    \`color2\` VARCHAR(15) DEFAULT NULL,
    \`has_color2\` TINYINT(1) DEFAULT 0,
    \`no_color\` TINYINT(1) DEFAULT 0,
    \`item_count\` INT DEFAULT 0,
    \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`code\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS \`material_type_dm\` (
    \`code\` SMALLINT NOT NULL,
    \`description\` VARCHAR(120) NOT NULL,
    \`default_flg\` CHAR(1) NOT NULL DEFAULT 'N',
    \`image_file\` VARCHAR(128) DEFAULT 'catalog.png',
    \`item_count\` INT DEFAULT 0,
    \`marc_fields_json\` LONGTEXT DEFAULT NULL,
    \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`code\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS \`mbr_classify_dm\` (
    \`code\` SMALLINT NOT NULL,
    \`description\` VARCHAR(120) NOT NULL,
    \`default_flg\` CHAR(1) NOT NULL DEFAULT 'N',
    \`max_fines\` DECIMAL(8,2) NOT NULL DEFAULT 500.00,
    \`max_books\` INT NOT NULL DEFAULT 6,
    \`loan_days\` INT NOT NULL DEFAULT 7,
    \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`code\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS \`mbr_degree_dm\` (
    \`code\` SMALLINT NOT NULL,
    \`degree_code\` VARCHAR(32) DEFAULT NULL,
    \`description\` VARCHAR(120) NOT NULL,
    \`default_flg\` CHAR(1) NOT NULL DEFAULT 'N',
    \`mapped_member_type\` VARCHAR(120) DEFAULT NULL,
    PRIMARY KEY (\`code\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS \`calendar_dm\` (
    \`code\` SMALLINT NOT NULL,
    \`description\` VARCHAR(120) NOT NULL,
    \`default_flg\` CHAR(1) NOT NULL DEFAULT 'N',
    PRIMARY KEY (\`code\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS \`calendar\` (
    \`id\` INT NOT NULL,
    \`calendar_dt\` DATE NOT NULL,
    \`calendar_type_cd\` SMALLINT NOT NULL DEFAULT 1,
    \`description\` VARCHAR(255) DEFAULT NULL,
    \`skip_fine\` TINYINT(1) NOT NULL DEFAULT 1,
    \`branch\` VARCHAR(120) DEFAULT 'ทุกสาขา',
    PRIMARY KEY (\`id\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS \`checkout_privs\` (
    \`material_cd\` SMALLINT NOT NULL,
    \`classification\` SMALLINT NOT NULL,
    \`member_type\` VARCHAR(120) DEFAULT NULL,
    \`resource_type\` VARCHAR(120) DEFAULT NULL,
    \`checkout_limit\` SMALLINT NOT NULL DEFAULT 6,
    \`renewal_limit\` SMALLINT NOT NULL DEFAULT 3,
    \`loan_days\` SMALLINT NOT NULL DEFAULT 7,
    \`fine_per_day\` DECIMAL(8,2) NOT NULL DEFAULT 1.00,
    \`max_reservations\` SMALLINT NOT NULL DEFAULT 3,
    PRIMARY KEY (\`material_cd\`, \`classification\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS \`staff_group\` (
    \`groupid\` INT NOT NULL,
    \`group_code\` VARCHAR(32) DEFAULT NULL,
    \`description\` VARCHAR(120) NOT NULL,
    \`suspended_flg\` CHAR(1) NOT NULL DEFAULT 'N',
    \`admin_flg\` CHAR(1) NOT NULL DEFAULT 'N',
    \`circ_flg\` CHAR(1) NOT NULL DEFAULT 'N',
    \`circ_mbr_flg\` CHAR(1) NOT NULL DEFAULT 'N',
    \`catalog_flg\` CHAR(1) NOT NULL DEFAULT 'N',
    \`reports_flg\` CHAR(1) NOT NULL DEFAULT 'N',
    \`permissions_json\` LONGTEXT DEFAULT NULL,
    \`notes\` TEXT DEFAULT NULL,
    PRIMARY KEY (\`groupid\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS \`staff\` (
    \`userid\` INT NOT NULL,
    \`username\` VARCHAR(64) NOT NULL,
    \`last_name\` VARCHAR(120) DEFAULT NULL,
    \`first_name\` VARCHAR(120) DEFAULT NULL,
    \`suspended_flg\` CHAR(1) NOT NULL DEFAULT 'N',
    \`admin_flg\` CHAR(1) NOT NULL DEFAULT 'N',
    \`email\` VARCHAR(160) DEFAULT NULL,
    \`phone\` VARCHAR(64) DEFAULT NULL,
    \`branch\` VARCHAR(120) DEFAULT 'ทุกสาขา',
    \`group_name\` VARCHAR(120) DEFAULT NULL,
    PRIMARY KEY (\`userid\`),
    UNIQUE KEY \`uq_staff_username\` (\`username\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

function splitSqlStatements(sqlText: string): string[] {
  const cleaned = sqlText
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  return cleaned
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export async function ensureMySqlSchema(force = false): Promise<boolean> {
  const db = getPool();
  if (!db) return false;
  if (schemaInitialized && !force) return true;
  if (!force && isInFailureBackoff()) return false;
  if (schemaInitPromise && !force) return schemaInitPromise;

  if (force) {
    lastConnectionFailureAt = 0;
  }

  schemaInitPromise = (async () => {
    let conn: PoolConnection | null = null;
    try {
      conn = await db.getConnection();
      const schemaPath = path.resolve(process.cwd(), 'mysql_complete_schema.sql');
      if (fs.existsSync(schemaPath)) {
        const sqlContent = fs.readFileSync(schemaPath, 'utf8');
        const statements = splitSqlStatements(sqlContent);
        for (const stmt of statements) {
          await conn.query(stmt);
        }
      }
      for (const stmt of CORE_ADMIN_DDL_STATEMENTS) {
        await conn.query(stmt);
      }
      schemaInitialized = true;
      lastConnectionFailureAt = 0;
      return true;
    } catch (err) {
      recordConnectionFailure('Schema initialization', err);
      return false;
    } finally {
      if (conn) {
        try {
          conn.release();
        } catch {}
      }
      schemaInitPromise = null;
    }
  })();

  return schemaInitPromise;
}

export async function getMySqlStatus(): Promise<{
  configured: boolean;
  connected: boolean;
  schemaReady: boolean;
  tableCount: number;
}> {
  const configured = isMySqlConfigured();
  if (!configured) {
    return { configured: false, connected: false, schemaReady: false, tableCount: 0 };
  }
  if (isInFailureBackoff()) {
    return { configured: true, connected: false, schemaReady: false, tableCount: 0 };
  }
  const db = getPool();
  if (!db) {
    return { configured: false, connected: false, schemaReady: false, tableCount: 0 };
  }
  try {
    await db.query('SELECT 1');
    lastConnectionFailureAt = 0;
    const ready = await ensureMySqlSchema();
    const [rows] = await db.query<RowDataPacket[]>('SHOW TABLES');
    return {
      configured: true,
      connected: true,
      schemaReady: ready,
      tableCount: Array.isArray(rows) ? rows.length : 0,
    };
  } catch (err) {
    recordConnectionFailure('Health check', err);
    return { configured: true, connected: false, schemaReady: false, tableCount: 0 };
  }
}

async function withTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T | null> {
  const db = getPool();
  if (!db) return null;
  if (isInFailureBackoff()) return null;
  const ok = await ensureMySqlSchema();
  if (!ok) return null;
  let conn: PoolConnection | null = null;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    if (conn) {
      await conn.rollback().catch(() => {});
    }
    recordConnectionFailure('Transaction', err);
    return null;
  } finally {
    if (conn) {
      try {
        conn.release();
      } catch {}
    }
  }
}

// ============================================================================
// Normalized Syncers for Config Payloads (Acquisition, Finance, Projects, Portal)
// ============================================================================

async function syncProcurementData(conn: PoolConnection, data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;

  // A1. Annual budget caps (merge legacy annualBudgetCaps + per-project projectAnnualBudgetCaps)
  const caps = data.annualBudgetCaps;
  const projectCaps = data.projectAnnualBudgetCaps;
  if ((caps && typeof caps === 'object') || (projectCaps && typeof projectCaps === 'object')) {
    await conn.execute('DELETE FROM `acq_annual_budget_caps`');
    if (caps && typeof caps === 'object') {
      for (const [key, val] of Object.entries(caps)) {
        if (val && typeof val === 'object') {
          for (const [projectName, amount] of Object.entries(val as Record<string, unknown>)) {
            await conn.execute(
              `INSERT INTO \`acq_annual_budget_caps\` (\`fiscal_year\`, \`project_name\`, \`cap_amount\`)
               VALUES (?, ?, ?)
               ON DUPLICATE KEY UPDATE \`cap_amount\` = VALUES(\`cap_amount\`)`,
              [str(key, 10), str(projectName, 255), num(amount)]
            );
          }
        } else {
          const parts = String(key).split('::');
          const fy = parts[0] || '2569';
          const proj = parts[1] || 'งบประมาณรวมประจำปี';
          await conn.execute(
            `INSERT INTO \`acq_annual_budget_caps\` (\`fiscal_year\`, \`project_name\`, \`cap_amount\`)
             VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE \`cap_amount\` = VALUES(\`cap_amount\`)`,
            [str(fy, 10), str(proj, 255), num(val)]
          );
        }
      }
    }
    if (projectCaps && typeof projectCaps === 'object') {
      for (const [fyKey, byProject] of Object.entries(projectCaps)) {
        if (!byProject || typeof byProject !== 'object') continue;
        for (const [projectName, amount] of Object.entries(byProject as Record<string, unknown>)) {
          await conn.execute(
            `INSERT INTO \`acq_annual_budget_caps\` (\`fiscal_year\`, \`project_name\`, \`cap_amount\`)
             VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE \`cap_amount\` = VALUES(\`cap_amount\`)`,
            [str(fyKey, 10), str(projectName, 255), num(amount)]
          );
        }
      }
    }
  }

  // A2. Fiscal Funds
  if (Array.isArray(data.funds)) {
    await conn.execute('DELETE FROM `acq_fiscal_funds`');
    for (const f of data.funds) {
      if (!f?.id) continue;
      await conn.execute(
        `INSERT INTO \`acq_fiscal_funds\` (
          \`id\`, \`fiscal_year\`, \`code\`, \`name\`, \`project_category\`,
          \`allocated_amount\`, \`committed_amount\`, \`spent_amount\`, \`notes\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          str(f.id, 64),
          str(f.fiscalYear || '2569', 10),
          str(f.code || f.id, 64),
          str(f.name || '', 255),
          str(f.category || f.projectCategory || 'ทั่วไป', 255),
          num(f.allocatedAmount),
          num(f.committedAmount),
          num(f.spentAmount),
          optStr(f.notes),
        ]
      );
    }
  }

  // A3 & A4. Purchase Orders + Line Items
  if (Array.isArray(data.purchaseOrders)) {
    await conn.execute('DELETE FROM `acq_purchase_order_items`');
    await conn.execute('DELETE FROM `acq_purchase_orders`');
    for (const po of data.purchaseOrders) {
      if (!po?.id) continue;
      const status = safeEnum(
        po.status,
        ['draft', 'pending_approval', 'approved', 'ordered', 'received', 'cancelled'] as const,
        'pending_approval'
      );
      await conn.execute(
        `INSERT INTO \`acq_purchase_orders\` (
          \`id\`, \`po_number\`, \`fiscal_year\`, \`vendor_name\`, \`vendor_contact\`,
          \`fund_id\`, \`fund_name\`, \`order_date\`, \`expected_date\`, \`status\`,
          \`subtotal\`, \`discount_total\`, \`net_total\`, \`notes\`,
          \`created_by\`, \`approved_by\`, \`approved_at\`,
          \`receipt_image_name\`, \`receipt_image_mime_type\`, \`receipt_image_data_url\`,
          \`vendor_logo_data_url\`, \`vendor_header_name\`, \`vendor_header_address\`, \`vendor_header_contact\`,
          \`substitute_receipt_id\`, \`substitute_receipt_no\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          str(po.id, 64),
          str(po.poNumber || po.id, 64),
          str(po.fiscalYear || '2569', 10),
          str(po.vendorName || '', 255),
          optStr(po.vendorContact, 255),
          str(po.fundId || '', 64),
          str(po.fundName || '', 255),
          toSqlDate(po.orderDate) || toSqlDate(new Date())!,
          toSqlDate(po.expectedDate),
          status,
          num(po.subtotal),
          num(po.discountTotal),
          num(po.netTotal),
          optStr(po.notes),
          str(po.createdBy || 'เจ้าหน้าที่จัดหา', 120),
          optStr(po.approvedBy, 120),
          toSqlDateTime(po.approvedAt),
          optStr(po.receiptImageName, 255),
          optStr(po.receiptImageMimeType, 100),
          optStr(po.receiptImageDataUrl),
          optStr(po.vendorLogoDataUrl),
          optStr(po.vendorHeaderName, 255),
          optStr(po.vendorHeaderAddress),
          optStr(po.vendorHeaderContact, 255),
          optStr(po.substituteReceiptId, 64),
          optStr(po.substituteReceiptNo, 64),
        ]
      );

      const items = Array.isArray(po.items) ? po.items : [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const itemId = str(it?.id || `${po.id}_item_${i + 1}`, 64);
        await conn.execute(
          `INSERT INTO \`acq_purchase_order_items\` (
            \`id\`, \`po_id\`, \`line_order\`, \`title\`, \`author\`, \`isbn\`,
            \`quantity\`, \`unit_price\`, \`discount_percent\`, \`line_total\`
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            itemId,
            str(po.id, 64),
            i + 1,
            str(it?.title || '', 500),
            optStr(it?.author, 255),
            optStr(it?.isbn, 64),
            Math.max(0, Math.round(num(it?.quantity, 1))),
            num(it?.unitPrice),
            num(it?.discountPercent),
            num(it?.lineTotal),
          ]
        );
      }
    }
  }

  // A5. Goods Receipts
  if (Array.isArray(data.goodsReceipts)) {
    await conn.execute('DELETE FROM `acq_goods_receipts`');
    for (const gr of data.goodsReceipts) {
      if (!gr?.id) continue;
      await conn.execute(
        `INSERT INTO \`acq_goods_receipts\` (
          \`id\`, \`receipt_no\`, \`po_id\`, \`po_number\`, \`delivery_note_no\`,
          \`vendor_name\`, \`received_date\`, \`received_by\`, \`total_qty_received\`,
          \`receipt_condition\`, \`items_summary\`, \`notes\`,
          \`receipt_image_name\`, \`receipt_image_mime_type\`, \`receipt_image_data_url\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          str(gr.id, 64),
          str(gr.receiptNo || gr.id, 64),
          str(gr.poId || '', 64),
          str(gr.poNumber || '', 64),
          str(gr.deliveryNoteNo || '', 120),
          str(gr.vendorName || '', 255),
          toSqlDate(gr.receivedDate) || toSqlDate(new Date())!,
          str(gr.receivedBy || '', 120),
          Math.max(0, Math.round(num(gr.totalQtyReceived))),
          str(gr.condition || gr.receiptCondition || 'complete', 64),
          optStr(gr.itemsSummary),
          optStr(gr.notes),
          optStr(gr.receiptImageName, 255),
          optStr(gr.receiptImageMimeType, 100),
          optStr(gr.receiptImageDataUrl),
        ]
      );
    }
  }

  // A6. Vendor Invoices
  if (Array.isArray(data.vendorInvoices)) {
    await conn.execute('DELETE FROM `acq_vendor_invoices`');
    for (const inv of data.vendorInvoices) {
      if (!inv?.id) continue;
      await conn.execute(
        `INSERT INTO \`acq_vendor_invoices\` (
          \`id\`, \`invoice_no\`, \`po_id\`, \`po_number\`, \`delivery_note_no\`,
          \`vendor_name\`, \`invoice_date\`, \`due_date\`,
          \`amount_before_vat\`, \`vat_amount\`, \`net_amount\`, \`status\`, \`notes\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          str(inv.id, 64),
          str(inv.invoiceNo || inv.id, 64),
          str(inv.poId || '', 64),
          str(inv.poNumber || '', 64),
          optStr(inv.deliveryNoteNo, 120),
          str(inv.vendorName || '', 255),
          toSqlDate(inv.invoiceDate) || toSqlDate(new Date())!,
          toSqlDate(inv.dueDate),
          num(inv.amountBeforeVat),
          num(inv.vatAmount),
          num(inv.netAmount),
          safeEnum(inv.status, ['unpaid', 'paid'] as const, 'unpaid'),
          optStr(inv.notes),
        ]
      );
    }
  }

  // A7. Payment Vouchers
  if (Array.isArray(data.paymentVouchers)) {
    await conn.execute('DELETE FROM `acq_payment_vouchers`');
    for (const pv of data.paymentVouchers) {
      if (!pv?.id) continue;
      await conn.execute(
        `INSERT INTO \`acq_payment_vouchers\` (
          \`id\`, \`voucher_no\`, \`invoice_id\`, \`invoice_no\`, \`po_id\`, \`po_number\`,
          \`vendor_name\`, \`payment_date\`, \`payment_method\`, \`reference_no\`, \`amount\`,
          \`paid_by\`, \`proof_file_name\`, \`proof_mime_type\`, \`proof_data_url\`,
          \`substitute_receipt_id\`, \`substitute_receipt_no\`, \`notes\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          str(pv.id, 64),
          str(pv.voucherNo || pv.id, 64),
          optStr(pv.invoiceId, 64),
          optStr(pv.invoiceNo, 64),
          str(pv.poId || '', 64),
          str(pv.poNumber || '', 64),
          str(pv.vendorName || '', 255),
          toSqlDate(pv.paymentDate) || toSqlDate(new Date())!,
          str(pv.paymentMethod || 'transfer', 64),
          optStr(pv.referenceNo, 120),
          num(pv.amount),
          str(pv.paidBy || '', 120),
          optStr(pv.proofFileName, 255),
          optStr(pv.proofMimeType, 100),
          optStr(pv.proofDataUrl),
          optStr(pv.substituteReceiptId, 64),
          optStr(pv.substituteReceiptNo, 64),
          optStr(pv.notes),
        ]
      );
    }
  }

  // A8 & A9. Substitute Receipts + Items
  if (Array.isArray(data.substituteReceipts)) {
    await conn.execute('DELETE FROM `acq_substitute_receipt_items`');
    await conn.execute('DELETE FROM `acq_substitute_receipts`');
    for (const sr of data.substituteReceipts) {
      if (!sr?.id) continue;
      await conn.execute(
        `INSERT INTO \`acq_substitute_receipts\` (
          \`id\`, \`receipt_no\`, \`fiscal_year\`, \`po_id\`, \`po_number\`,
          \`payment_voucher_id\`, \`payment_voucher_no\`, \`receipt_date\`,
          \`vendor_logo_data_url\`, \`vendor_header_name\`, \`vendor_header_address\`, \`vendor_header_contact\`,
          \`payee_name\`, \`payee_id_card\`, \`payee_address\`, \`payee_phone\`,
          \`payment_method\`, \`payment_method_label\`, \`total_amount\`,
          \`reason\`, \`payer_name\`, \`approver_name\`, \`notes\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          str(sr.id, 64),
          str(sr.receiptNo || sr.id, 64),
          str(sr.fiscalYear || '2569', 10),
          optStr(sr.poId, 64),
          optStr(sr.poNumber, 64),
          optStr(sr.paymentVoucherId, 64),
          optStr(sr.paymentVoucherNo, 64),
          toSqlDate(sr.receiptDate) || toSqlDate(new Date())!,
          optStr(sr.vendorLogoDataUrl),
          optStr(sr.vendorHeaderName, 255),
          optStr(sr.vendorHeaderAddress),
          optStr(sr.vendorHeaderContact, 255),
          str(sr.payeeName || '', 255),
          optStr(sr.payeeIdCard, 64),
          optStr(sr.payeeAddress),
          optStr(sr.payeePhone, 64),
          str(sr.paymentMethod || 'cash', 64),
          optStr(sr.paymentMethodLabel, 120),
          num(sr.totalAmount),
          optStr(sr.reason),
          optStr(sr.payerName, 120),
          optStr(sr.approverName, 120),
          optStr(sr.notes),
        ]
      );

      const items = Array.isArray(sr.items) ? sr.items : [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        await conn.execute(
          `INSERT INTO \`acq_substitute_receipt_items\` (
            \`id\`, \`substitute_receipt_id\`, \`line_order\`, \`description\`,
            \`quantity\`, \`unit\`, \`unit_price\`, \`amount\`
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            str(it?.id || `${sr.id}_item_${i + 1}`, 64),
            str(sr.id, 64),
            i + 1,
            str(it?.description || '', 500),
            num(it?.quantity, 1),
            optStr(it?.unit, 64) || 'เล่ม',
            num(it?.unitPrice),
            num(it?.amount),
          ]
        );
      }
    }
  }
}

async function syncCashflowData(conn: PoolConnection, data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;

  if (Array.isArray(data.entries)) {
    await conn.execute('DELETE FROM `fin_cashflow_entries`');
    for (const e of data.entries) {
      if (!e?.id) continue;
      await conn.execute(
        `INSERT INTO \`fin_cashflow_entries\` (
          \`id\`, \`entry_type\`, \`entry_date\`, \`document_date\`, \`document_no\`,
          \`category\`, \`item_type\`, \`title\`, \`reference_no\`,
          \`payment_method\`, \`payment_method_label\`, \`amount\`,
          \`fund_id\`, \`linked_receipt_id\`, \`linked_po_id\`, \`linked_member_account_key\`,
          \`member_mbrid\`, \`member_barcode\`, \`member_name\`, \`member_department\`,
          \`attachment_name\`, \`attachment_mime_type\`, \`attachment_data_url\`,
          \`recorded_by\`, \`notes\`, \`is_voided\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          str(e.id, 80),
          safeEnum(e.type, ['income', 'expense'] as const, 'income'),
          toSqlDate(e.date) || toSqlDate(new Date())!,
          toSqlDate(e.documentDate),
          optStr(e.documentNo, 120),
          str(e.category || 'อื่นๆ', 160),
          optStr(e.itemType, 160),
          str(e.title || '', 500),
          optStr(e.referenceNo, 120),
          safeEnum(e.paymentMethod, ['cash', 'transfer', 'qr', 'cheque'] as const, 'cash'),
          optStr(e.paymentMethodLabel, 120),
          num(e.amount),
          optStr(e.fundId, 64),
          optStr(e.linkedReceiptId, 64),
          optStr(e.linkedPoId, 64),
          optStr(e.linkedMemberAccountKey, 120),
          e.memberMbrid !== undefined && e.memberMbrid !== null ? Math.round(num(e.memberMbrid)) : null,
          optStr(e.memberBarcode, 64),
          optStr(e.memberName, 255),
          optStr(e.memberDepartment, 160),
          optStr(e.attachmentName, 255),
          optStr(e.attachmentMimeType, 100),
          optStr(e.attachmentDataUrl),
          str(e.recordedBy || 'เจ้าหน้าที่การเงิน', 120),
          optStr(e.notes),
          e.isVoided ? 1 : 0,
        ]
      );
    }
  }

  if (Array.isArray(data.closings)) {
    await conn.execute('DELETE FROM `fin_daily_cash_closings`');
    for (const c of data.closings) {
      if (!c?.id) continue;
      await conn.execute(
        `INSERT INTO \`fin_daily_cash_closings\` (
          \`id\`, \`closing_date\`, \`opening_float\`,
          \`expected_cash_income\`, \`expected_cash_expense\`,
          \`expected_transfer_income\`, \`expected_transfer_expense\`,
          \`expected_net_transfer\`, \`expected_expense\`,
          \`counted_drawer_cash\`, \`counted_bank_transfer\`,
          \`cash_variance\`, \`transfer_variance\`, \`variance\`,
          \`receipt_count\`, \`closed_by\`, \`closed_at\`, \`notes\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          str(c.id, 64),
          toSqlDate(c.closingDate) || toSqlDate(new Date())!,
          num(c.openingFloat),
          num(c.expectedCashIncome),
          num(c.expectedCashExpense),
          num(c.expectedTransferIncome),
          num(c.expectedTransferExpense),
          num(c.expectedNetTransfer),
          num(c.expectedExpense),
          num(c.countedDrawerCash),
          num(c.countedBankTransfer),
          num(c.cashVariance),
          num(c.transferVariance),
          num(c.variance),
          Math.max(0, Math.round(num(c.receiptCount))),
          str(c.closedBy || '', 120),
          toSqlDateTime(c.closedAt) || nowSqlDateTime(),
          optStr(c.notes),
        ]
      );
    }
  }

  if (Array.isArray(data.fineSummaryArchives)) {
    await conn.execute('DELETE FROM `fin_fine_summary_archives`');
    for (const a of data.fineSummaryArchives) {
      if (!a?.id) continue;
      await conn.execute(
        `INSERT INTO \`fin_fine_summary_archives\` (
          \`id\`, \`doc_no\`, \`title\`, \`start_date\`, \`end_date\`,
          \`category_filter\`, \`created_at\`, \`created_by\`,
          \`total_amount\`, \`record_count\`, \`notes\`, \`records_json\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          str(a.id, 64),
          str(a.docNo || a.id, 64),
          str(a.title || '', 255),
          toSqlDate(a.startDate) || toSqlDate(new Date())!,
          toSqlDate(a.endDate) || toSqlDate(new Date())!,
          optStr(a.categoryFilter, 120),
          toSqlDateTime(a.createdAt) || nowSqlDateTime(),
          str(a.createdBy || '', 120),
          num(a.totalAmount),
          Math.max(0, Math.round(num(a.recordCount))),
          optStr(a.notes),
          jsonStr(a.records || []),
        ]
      );
    }
  }
}

async function syncBillingPosData(conn: PoolConnection, data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;

  if (Array.isArray(data.notices)) {
    await conn.execute('DELETE FROM `fin_billing_notices`');
    for (const n of data.notices) {
      if (!n?.id) continue;
      await conn.execute(
        `INSERT INTO \`fin_billing_notices\` (
          \`id\`, \`notice_no\`, \`member_mbrid\`, \`member_barcode\`, \`member_name\`, \`member_class\`,
          \`reason_type\`, \`account_category\`, \`incident_subtype\`, \`book_title\`, \`books_json\`,
          \`overdue_days\`, \`overdue_fine_amount\`, \`book_replacement_amount\`, \`processing_fee\`,
          \`compensation_option\`, \`librarian_name\`, \`description\`,
          \`original_amount\`, \`waived_amount\`, \`net_amount\`, \`status\`,
          \`created_at\`, \`due_date\`, \`receipt_no\`, \`backend_fine_id\`,
          \`waiver_reason\`, \`approved_by\`, \`payload_json\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          str(n.id, 64),
          str(n.noticeNo || n.id, 64),
          n.memberMbrid !== undefined && n.memberMbrid !== null ? Math.round(num(n.memberMbrid)) : null,
          str(n.memberBarcode || '', 64),
          str(n.memberName || '', 255),
          optStr(n.memberClass, 120),
          safeEnum(
            n.reasonType,
            ['overdue_fine', 'damaged_lost', 'membership_fee', 'printing_service', 'other'] as const,
            'other'
          ),
          optStr(n.accountCategory, 160),
          n.incidentSubtype === 'lost' || n.incidentSubtype === 'damaged' ? n.incidentSubtype : null,
          optStr(n.bookTitle, 500),
          n.books ? jsonStr(n.books) : null,
          Math.max(0, Math.round(num(n.overdueDays))),
          num(n.overdueFineAmount),
          num(n.bookReplacementAmount),
          num(n.processingFee),
          n.compensationOption === 'pay_money' ||
          n.compensationOption === 'replace_book' ||
          n.compensationOption === 'found_book' ||
          n.compensationOption === 'undecided'
            ? n.compensationOption === 'found_book'
              ? 'undecided'
              : n.compensationOption
            : null,
          optStr(n.librarianName, 120),
          str(n.description || ''),
          num(n.originalAmount),
          num(n.waivedAmount),
          num(n.netAmount),
          safeEnum(n.status, ['unpaid', 'paid', 'waived', 'voided'] as const, 'unpaid'),
          toSqlDateTime(n.createdAt) || nowSqlDateTime(),
          toSqlDate(n.dueDate) || toSqlDate(new Date())!,
          optStr(n.receiptNo, 64),
          optStr(n.backendFineId, 64),
          optStr(n.waiverReason),
          optStr(n.approvedBy, 120),
          jsonStr(n),
        ]
      );
    }
  }

  if (Array.isArray(data.receipts)) {
    await conn.execute('DELETE FROM `fin_receipts`');
    for (const r of data.receipts) {
      if (!r?.id) continue;
      await conn.execute(
        `INSERT INTO \`fin_receipts\` (
          \`id\`, \`receipt_no\`, \`notice_id\`, \`notice_no\`,
          \`payer_name\`, \`payer_code\`, \`payer_class\`, \`account_category\`,
          \`items_json\`, \`total_amount\`, \`payment_method\`, \`payment_method_label\`,
          \`receipt_format\`, \`issued_at\`, \`issued_by\`, \`status\`,
          \`notes\`, \`void_reason\`, \`voided_by\`, \`voided_at\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          str(r.id, 64),
          str(r.receiptNo || r.id, 64),
          optStr(r.noticeId, 64),
          optStr(r.noticeNo, 64),
          str(r.payerName || '', 255),
          str(r.payerCode || '', 64),
          optStr(r.payerClass, 120),
          optStr(r.accountCategory, 160),
          jsonStr(r.items || []),
          num(r.totalAmount),
          safeEnum(r.paymentMethod, ['cash', 'transfer', 'qr'] as const, 'cash'),
          optStr(r.paymentMethodLabel, 120),
          safeEnum(r.format, ['paper', 'e_receipt'] as const, 'paper'),
          toSqlDateTime(r.issuedAt) || nowSqlDateTime(),
          str(r.issuedBy || '', 120),
          safeEnum(r.status, ['issued', 'voided'] as const, 'issued'),
          optStr(r.notes),
          optStr(r.voidReason),
          optStr(r.voidedBy, 120),
          toSqlDateTime(r.voidedAt),
        ]
      );
    }
  }

  if (Array.isArray(data.auditLogs)) {
    await conn.execute('DELETE FROM `fin_void_waiver_audit_logs`');
    for (const log of data.auditLogs) {
      if (!log?.id) continue;
      await conn.execute(
        `INSERT INTO \`fin_void_waiver_audit_logs\` (
          \`id\`, \`action_type\`, \`document_no\`, \`target_name\`,
          \`original_amount\`, \`adjusted_amount\`, \`reason\`, \`approved_by\`, \`logged_at\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          str(log.id, 64),
          safeEnum(log.actionType, ['void_receipt', 'waive_fine', 'void_notice'] as const, 'void_receipt'),
          str(log.documentNo || '', 64),
          str(log.targetName || '', 255),
          num(log.originalAmount),
          num(log.adjustedAmount),
          str(log.reason || ''),
          str(log.approvedBy || '', 120),
          toSqlDateTime(log.timestamp || log.loggedAt) || nowSqlDateTime(),
        ]
      );
    }
  }
}

async function syncBudgetDocuments(conn: PoolConnection, data: any): Promise<void> {
  const docs = Array.isArray(data) ? data : Array.isArray(data?.documents) ? data.documents : null;
  if (!docs) return;
  await conn.execute('DELETE FROM `acq_budget_documents`');
  for (const d of docs) {
    if (!d?.id) continue;
    await conn.execute(
      `INSERT INTO \`acq_budget_documents\` (
        \`id\`, \`fiscal_year\`, \`category\`, \`document_no\`, \`document_date\`,
        \`title\`, \`department\`, \`reference_no\`, \`amount\`, \`notes\`,
        \`file_name\`, \`file_mime_type\`, \`file_data_url\`, \`file_size\`,
        \`uploaded_by\`, \`uploaded_at\`
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        str(d.id, 64),
        str(d.fiscalYear || '2569', 10),
        safeEnum(
          d.category,
          ['budget_doc', 'approval_letter', 'receipt_voucher', 'official_receipt', 'procurement_doc', 'project_report'] as const,
          'budget_doc'
        ),
        str(d.documentNo || d.id, 120),
        toSqlDate(d.documentDate) || toSqlDate(new Date())!,
        str(d.title || '', 500),
        optStr(d.department, 160),
        optStr(d.referenceNo, 120),
        d.amount !== undefined && d.amount !== null ? num(d.amount) : null,
        optStr(d.notes),
        optStr(d.fileName, 255),
        optStr(d.fileMimeType, 100),
        optStr(d.fileDataUrl),
        d.fileSize !== undefined && d.fileSize !== null ? Math.round(num(d.fileSize)) : null,
        str(d.uploadedBy || 'เจ้าหน้าที่การเงิน', 120),
        toSqlDateTime(d.uploadedAt) || nowSqlDateTime(),
      ]
    );
  }
}

async function syncAcqMasterSettings(conn: PoolConnection, data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;
  await conn.execute(
    `INSERT INTO \`acq_master_settings\` (
      \`id\`, \`receipt_conditions_json\`, \`account_categories_json\`,
      \`expense_categories_json\`, \`budget_categories_json\`, \`payment_methods_json\`
    ) VALUES (1, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      \`receipt_conditions_json\` = VALUES(\`receipt_conditions_json\`),
      \`account_categories_json\` = VALUES(\`account_categories_json\`),
      \`expense_categories_json\` = VALUES(\`expense_categories_json\`),
      \`budget_categories_json\` = VALUES(\`budget_categories_json\`),
      \`payment_methods_json\` = VALUES(\`payment_methods_json\`)`,
    [
      jsonStr(data.receiptConditions || []),
      jsonStr(data.accountCategories || []),
      jsonStr(data.expenseCategories || []),
      jsonStr(data.budgetCategories || []),
      jsonStr(data.paymentMethods || []),
    ]
  );
}

async function syncFinanceReportSettings(conn: PoolConnection, data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;
  await conn.execute(
    `INSERT INTO \`fin_report_settings\` (
      \`id\`, \`default_opening_float\`, \`variance_alert_threshold\`, \`require_note_on_variance\`,
      \`auto_sync_member_fines\`, \`fine_summary_prefix\`, \`closing_approver_title\`, \`fine_summary_footer_note\`,
      \`notice_prefix\`, \`lost_notice_prefix\`, \`receipt_prefix\`, \`default_processing_fee\`,
      \`default_due_days\`, \`require_approver_for_waiver_void\`,
      \`bank_name\`, \`bank_account_no\`, \`bank_account_name\`, \`prompt_pay_id\`,
      \`notice_footer_note\`, \`receipt_footer_note\`
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      \`default_opening_float\` = VALUES(\`default_opening_float\`),
      \`variance_alert_threshold\` = VALUES(\`variance_alert_threshold\`),
      \`require_note_on_variance\` = VALUES(\`require_note_on_variance\`),
      \`auto_sync_member_fines\` = VALUES(\`auto_sync_member_fines\`),
      \`fine_summary_prefix\` = VALUES(\`fine_summary_prefix\`),
      \`closing_approver_title\` = VALUES(\`closing_approver_title\`),
      \`fine_summary_footer_note\` = VALUES(\`fine_summary_footer_note\`),
      \`notice_prefix\` = VALUES(\`notice_prefix\`),
      \`lost_notice_prefix\` = VALUES(\`lost_notice_prefix\`),
      \`receipt_prefix\` = VALUES(\`receipt_prefix\`),
      \`default_processing_fee\` = VALUES(\`default_processing_fee\`),
      \`default_due_days\` = VALUES(\`default_due_days\`),
      \`require_approver_for_waiver_void\` = VALUES(\`require_approver_for_waiver_void\`),
      \`bank_name\` = VALUES(\`bank_name\`),
      \`bank_account_no\` = VALUES(\`bank_account_no\`),
      \`bank_account_name\` = VALUES(\`bank_account_name\`),
      \`prompt_pay_id\` = VALUES(\`prompt_pay_id\`),
      \`notice_footer_note\` = VALUES(\`notice_footer_note\`),
      \`receipt_footer_note\` = VALUES(\`receipt_footer_note\`)`,
    [
      num(data.defaultOpeningFloat, 1000),
      num(data.varianceAlertThreshold, 0),
      data.requireNoteOnVariance !== false ? 1 : 0,
      data.autoSyncMemberFines !== false ? 1 : 0,
      str(data.fineSummaryPrefix || 'FNS', 16),
      optStr(data.closingApproverTitle, 255),
      optStr(data.fineSummaryFooterNote),
      str(data.noticePrefix || 'INV', 16),
      str(data.lostNoticePrefix || 'LIB', 16),
      str(data.receiptPrefix || 'RCP', 16),
      num(data.defaultProcessingFee, 50),
      Math.max(1, Math.round(num(data.defaultDueDays, 14))),
      data.requireApproverForWaiverVoid !== false ? 1 : 0,
      optStr(data.bankName, 160),
      optStr(data.bankAccountNo, 64),
      optStr(data.bankAccountName, 255),
      optStr(data.promptPayId, 64),
      optStr(data.noticeFooterNote),
      optStr(data.receiptFooterNote),
    ]
  );
}

async function syncProjectManagementData(conn: PoolConnection, data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;
  const proposals = Array.isArray(data.proposals) ? data.proposals : [];
  const evaluations = Array.isArray(data.evaluations) ? data.evaluations : [];

  await conn.execute('DELETE FROM `school_project_evaluations`');
  await conn.execute('DELETE FROM `school_project_proposals`');

  for (const p of proposals) {
    if (!p?.id) continue;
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

    await conn.execute(
      `INSERT INTO \`school_project_proposals\` (
        \`id\`, \`fiscal_year\`, \`sequence_no\`, \`catalog_project_id\`, \`title\`,
        \`responsible_name\`, \`responsible_position\`, \`department\`, \`plan_level\`, \`nature\`, \`status\`,
        \`linked_fund_id\`, \`linked_fund_code\`, \`linked_fund_name\`,
        \`total_planned_income\`, \`total_planned_expense\`, \`target_average_percent\`,
        \`policy_alignment_json\`, \`rationale\`, \`activities_json\`, \`pdca_phases_json\`,
        \`income_items_json\`, \`expense_groups_json\`, \`support_info_json\`,
        \`expected_benefits_json\`, \`executive_approvals_json\`, \`payload_json\`
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        str(p.id, 64),
        str(p.fiscalYear || '2569', 10),
        optStr(p.sequenceNo, 32),
        optStr(p.catalogProjectId, 64),
        str(p.title || '', 500),
        str(p.responsibleName || '', 255),
        optStr(p.responsiblePosition, 255),
        str(p.department || 'งานสนับสนุน', 64),
        str(p.planLevel || 'ทั้งสองระดับ', 64),
        str(p.nature || 'โครงการต่อเนื่อง', 64),
        safeEnum(p.status, ['draft', 'pending_approval', 'approved', 'completed'] as const, 'draft'),
        optStr(p.linkedFundId, 255),
        optStr(p.linkedFundCode, 255),
        optStr(p.linkedFundName, 255),
        totalIncome,
        totalExpense,
        num(p.targetAveragePercent, 0),
        jsonStr({
          missionIds: p.missionIds || [],
          internalStandardsSummary: p.internalStandardsSummary || '',
          iabCharacterIds: p.iabCharacterIds || [],
          pattaniOpecStrategyIds: p.pattaniOpecStrategyIds || [],
          opecStrategyIds: p.opecStrategyIds || [],
          pattaniMoeStrategyIds: p.pattaniMoeStrategyIds || [],
          onesqaStandardIds: p.onesqaStandardIds || [],
        }),
        optStr(p.rationale),
        jsonStr(p.activities || []),
        jsonStr(p.pdcaPhases || []),
        jsonStr(p.incomeItems || []),
        jsonStr(p.expenseGroups || []),
        jsonStr({
          quantitative: p.supportQuantitative || '',
          qualitative: p.supportQualitative || '',
          location: p.supportLocation || '',
          duration: p.supportDuration || '',
        }),
        jsonStr(p.expectedBenefits || []),
        jsonStr(p.executiveApprovals || []),
        jsonStr(p),
      ]
    );
  }

  for (const ev of evaluations) {
    if (!ev?.id || !ev?.proposalId) continue;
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

    await conn.execute(
      `INSERT INTO \`school_project_evaluations\` (
        \`id\`, \`proposal_id\`, \`fiscal_year\`, \`memo_doc_no\`, \`memo_date\`,
        \`objective_achieved\`, \`schedule_status\`, \`planned_expense_total\`, \`actual_expense_total\`,
        \`outcome_average_percent\`, \`opec_quality_level\`, \`opec_quality_label\`,
        \`income_rows_json\`, \`expense_rows_json\`, \`output_rows_json\`, \`outcome_rows_json\`,
        \`community_participation_json\`, \`summary_notes_json\`, \`photos_json\`, \`attachments_json\`, \`payload_json\`
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        str(ev.id, 64),
        str(ev.proposalId, 64),
        str(ev.fiscalYear || '2569', 10),
        optStr(ev.memoDocNo, 120),
        toSqlDate(ev.memoDate),
        safeEnum(ev.objectiveAchieved, ['achieved', 'not_achieved'] as const, 'achieved'),
        safeEnum(ev.scheduleStatus, ['on_time', 'delayed'] as const, 'on_time'),
        plannedExp,
        actualExp,
        Number(avgOutcome.toFixed(2)),
        Math.min(5, Math.max(1, Math.round(num(ev.opecQualityLevel, 5)))),
        optStr(ev.opecQualityLabel, 120),
        jsonStr(ev.incomeRows || []),
        jsonStr(ev.expenseRows || []),
        jsonStr(ev.outputRows || []),
        jsonStr(outcomeRows),
        jsonStr(ev.communityParticipation || []),
        jsonStr({
          strengths: ev.strengths || '',
          improvements: ev.improvements || '',
          recommendations: ev.recommendations || '',
        }),
        jsonStr(ev.photos || []),
        jsonStr(ev.attachments || {}),
        jsonStr(ev),
      ]
    );
  }
}

async function syncArticlesNews(conn: PoolConnection, data: any): Promise<void> {
  if (!Array.isArray(data)) return;
  await conn.execute('DELETE FROM `portal_articles_news`');
  for (const a of data) {
    if (!a?.id) continue;
    await conn.execute(
      `INSERT INTO \`portal_articles_news\` (
        \`id\`, \`title\`, \`category\`, \`tags_json\`, \`summary\`, \`content\`,
        \`cover_image_url\`, \`media_url\`, \`attachments_json\`, \`linked_books_json\`,
        \`author\`, \`published_at\`, \`publish_status\`, \`scheduled_at\`, \`expires_at\`,
        \`is_published\`, \`is_pinned\`, \`featured_on_opac\`, \`views\`, \`last_viewed_at\`
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        str(a.id, 64),
        str(a.title || '', 500),
        str(a.category || 'ข่าวประชาสัมพันธ์', 120),
        jsonStr(a.tags || []),
        optStr(a.summary),
        optStr(a.content),
        optStr(a.coverImageUrl),
        optStr(a.mediaUrl),
        jsonStr(a.attachments || []),
        jsonStr(a.linkedBooks || []),
        optStr(a.author, 120),
        optStr(a.publishedAt, 32),
        safeEnum(a.publishStatus, ['draft', 'published', 'scheduled', 'archived'] as const, 'published'),
        optStr(a.scheduledAt, 32),
        optStr(a.expiresAt, 32),
        a.isPublished !== false ? 1 : 0,
        a.isPinned ? 1 : 0,
        a.featuredOnOpac ? 1 : 0,
        Math.max(0, Math.round(num(a.views))),
        toSqlDateTime(a.lastViewedAt),
      ]
    );
  }
}

async function syncOpacSettings(conn: PoolConnection, data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;
  await conn.execute(
    `INSERT INTO \`portal_opac_settings\` (
      \`id\`, \`opac_title\`, \`opac_subtitle\`, \`opac_welcome_banner\`, \`opac_url\`,
      \`default_search_scope\`, \`results_per_page\`, \`config_json\`
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      \`opac_title\` = VALUES(\`opac_title\`),
      \`opac_subtitle\` = VALUES(\`opac_subtitle\`),
      \`opac_welcome_banner\` = VALUES(\`opac_welcome_banner\`),
      \`opac_url\` = VALUES(\`opac_url\`),
      \`default_search_scope\` = VALUES(\`default_search_scope\`),
      \`results_per_page\` = VALUES(\`results_per_page\`),
      \`config_json\` = VALUES(\`config_json\`)`,
    [
      str(data.opacTitle || 'OPAC', 255),
      optStr(data.opacSubtitle),
      optStr(data.opacWelcomeBanner),
      optStr(data.opacUrl),
      str(data.defaultSearchScope || 'all', 32),
      Math.max(1, Math.round(num(data.resultsPerPage, 20))),
      jsonStr(data),
    ]
  );
}

async function syncSystemScreenSettings(conn: PoolConnection, data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;
  await conn.execute(
    `INSERT INTO \`portal_system_screen_settings\` (
      \`id\`, \`layout_template\`, \`accent_theme\`, \`font_family\`, \`banner_title\`, \`config_json\`
    ) VALUES (1, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      \`layout_template\` = VALUES(\`layout_template\`),
      \`accent_theme\` = VALUES(\`accent_theme\`),
      \`font_family\` = VALUES(\`font_family\`),
      \`banner_title\` = VALUES(\`banner_title\`),
      \`config_json\` = VALUES(\`config_json\`)`,
    [
      str(data.layoutTemplate || 'classic_portal', 64),
      str(data.accentTheme || 'amber', 32),
      str(data.fontFamily || 'Prompt', 64),
      optStr(data.bannerTitle, 255),
      jsonStr(data),
    ]
  );
}

async function syncNotificationSettings(conn: PoolConnection, data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;
  // Exclude secret channel access tokens from plain config dump if needed; keep non-secret config structured
  const sanitized = { ...data };
  if ('lineChannelAccessToken' in sanitized) {
    sanitized.lineChannelAccessToken = sanitized.lineChannelAccessToken ? '[CONFIGURED]' : '';
  }
  await conn.execute(
    `INSERT INTO \`portal_notification_settings\` (
      \`id\`, \`line_enabled\`, \`line_provider\`, \`line_sender_name\`,
      \`email_enabled\`, \`email_sender_name\`, \`email_sender_address\`,
      \`smtp_host\`, \`smtp_port\`, \`auto_send_daily_time\`, \`templates_json\`, \`config_json\`
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      \`line_enabled\` = VALUES(\`line_enabled\`),
      \`line_provider\` = VALUES(\`line_provider\`),
      \`line_sender_name\` = VALUES(\`line_sender_name\`),
      \`email_enabled\` = VALUES(\`email_enabled\`),
      \`email_sender_name\` = VALUES(\`email_sender_name\`),
      \`email_sender_address\` = VALUES(\`email_sender_address\`),
      \`smtp_host\` = VALUES(\`smtp_host\`),
      \`smtp_port\` = VALUES(\`smtp_port\`),
      \`auto_send_daily_time\` = VALUES(\`auto_send_daily_time\`),
      \`templates_json\` = VALUES(\`templates_json\`),
      \`config_json\` = VALUES(\`config_json\`)`,
    [
      data.lineEnabled !== false ? 1 : 0,
      str(data.lineProvider || 'messaging_api', 32),
      optStr(data.lineSenderName, 120),
      data.emailEnabled !== false ? 1 : 0,
      optStr(data.emailSenderName, 160),
      optStr(data.emailSenderAddress, 160),
      optStr(data.smtpHost, 160),
      Math.max(1, Math.round(num(data.smtpPort, 587))),
      optStr(data.autoSendDailyTime, 10) || '08:30',
      jsonStr(data.templates || []),
      jsonStr(sanitized),
    ]
  );
}

async function syncBranchAccessionConfigs(conn: PoolConnection, data: any): Promise<void> {
  if (!data || typeof data !== 'object') return;
  for (const [branchName, cfg] of Object.entries(data as Record<string, any>)) {
    if (!branchName.trim() || !cfg || typeof cfg !== 'object') continue;
    await conn.execute(
      `INSERT INTO \`branch_accession_configs\` (
        \`branch_name\`, \`prefix\`, \`digits\`, \`next_number\`, \`config_json\`
      ) VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        \`prefix\` = VALUES(\`prefix\`),
        \`digits\` = VALUES(\`digits\`),
        \`next_number\` = VALUES(\`next_number\`),
        \`config_json\` = VALUES(\`config_json\`)`,
      [
        str(branchName, 160),
        str(cfg.prefix || '', 32),
        Math.max(1, Math.round(num(cfg.digits ?? cfg.accessionDigits, 10))),
        str(cfg.nextNumber || cfg.nextAccessionNumber || '0000000001', 64),
        jsonStr(cfg),
      ]
    );
  }
}

export async function mysqlGetConfigWithMeta<T = unknown>(
  configKey: string
): Promise<{ value: T; updatedAt: string | null } | null> {
  if (!isValidConfigKey(configKey)) return null;
  if (isInFailureBackoff()) return null;
  const db = getPool();
  if (!db) return null;
  const ok = await ensureMySqlSchema();
  if (!ok) return null;
  try {
    const [rows] = await db.execute<RowDataPacket[]>(
      'SELECT `config_value`, `updated_at` FROM `system_admin_configs` WHERE `config_key` = ? LIMIT 1',
      [configKey]
    );
    if (!rows || rows.length === 0) return null;
    const raw = rows[0].config_value;
    const value = typeof raw === 'string' ? (JSON.parse(raw) as T) : (raw as T);
    const updatedAt = rows[0].updated_at ? new Date(rows[0].updated_at).toISOString() : null;
    return { value, updatedAt };
  } catch (err) {
    recordConnectionFailure('Config read', err);
    return null;
  }
}

export async function mysqlGetConfig<T = unknown>(configKey: string): Promise<T | null> {
  const res = await mysqlGetConfigWithMeta<T>(configKey);
  return res ? res.value : null;
}

export async function mysqlSaveConfigAndSync(configKey: string, value: unknown): Promise<boolean> {
  if (!isValidConfigKey(configKey)) return false;
  const res = await withTransaction(async (conn) => {
    await conn.execute(
      `INSERT INTO \`system_admin_configs\` (\`config_key\`, \`config_value\`)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE \`config_value\` = VALUES(\`config_value\`)`,
      [configKey, jsonStr(value)]
    );

    switch (configKey) {
      case 'acq_procurement_data':
        await syncProcurementData(conn, value);
        break;
      case 'acq_cashflow_data':
        await syncCashflowData(conn, value);
        break;
      case 'acq_billing_pos_data':
        await syncBillingPosData(conn, value);
        break;
      case 'acq_budget_documents':
        await syncBudgetDocuments(conn, value);
        break;
      case 'acq_master_settings':
        await syncAcqMasterSettings(conn, value);
        break;
      case 'finance_report_settings':
        await syncFinanceReportSettings(conn, value);
        break;
      case 'acq_project_management':
        await syncProjectManagementData(conn, value);
        break;
      case 'articles_news':
        await syncArticlesNews(conn, value);
        break;
      case 'opac_settings':
        await syncOpacSettings(conn, value);
        break;
      case 'system_screen_settings':
        await syncSystemScreenSettings(conn, value);
        break;
      case 'notification_settings':
        await syncNotificationSettings(conn, value);
        break;
      case 'branch_accession_configs':
        await syncBranchAccessionConfigs(conn, value);
        break;
      default:
        break;
    }
    return true;
  });
  return res === true;
}

// ============================================================================
// System Admin Full Sync (settings, branch_dm, collection_dm, material_type_dm, etc.)
// ============================================================================

export async function mysqlSyncSystemAdmin(data: any): Promise<{ ok: boolean; syncedTables: string[] }> {
  const syncedTables: string[] = [];
  if (!data || typeof data !== 'object') return { ok: false, syncedTables };

  const res = await withTransaction(async (conn) => {
    // Master JSON snapshot
    await conn.execute(
      `INSERT INTO \`system_admin_configs\` (\`config_key\`, \`config_value\`)
       VALUES ('system_admin_full', ?)
       ON DUPLICATE KEY UPDATE \`config_value\` = VALUES(\`config_value\`)`,
      [jsonStr(data)]
    );
    syncedTables.push('system_admin_configs');

    const s = data.librarySettings || {};
    await conn.execute(
      `INSERT INTO \`settings\` (
        \`id\`, \`library_name\`, \`library_name_en\`, \`institution_name\`, \`tax_id\`,
        \`library_code\`, \`marc_org_code\`, \`library_address\`, \`library_image_url\`,
        \`library_hours\`, \`library_hours_weekend\`, \`library_phone\`, \`line_id\`,
        \`library_url\`, \`opac_url\`, \`email_settings\`, \`session_timeout\`, \`items_per_page\`,
        \`hold_max_days\`, \`font_normal\`, \`font_size\`, \`payload_json\`
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        \`library_name\` = VALUES(\`library_name\`),
        \`library_name_en\` = VALUES(\`library_name_en\`),
        \`institution_name\` = VALUES(\`institution_name\`),
        \`tax_id\` = VALUES(\`tax_id\`),
        \`library_code\` = VALUES(\`library_code\`),
        \`marc_org_code\` = VALUES(\`marc_org_code\`),
        \`library_address\` = VALUES(\`library_address\`),
        \`library_image_url\` = VALUES(\`library_image_url\`),
        \`library_hours\` = VALUES(\`library_hours\`),
        \`library_hours_weekend\` = VALUES(\`library_hours_weekend\`),
        \`library_phone\` = VALUES(\`library_phone\`),
        \`line_id\` = VALUES(\`line_id\`),
        \`library_url\` = VALUES(\`library_url\`),
        \`opac_url\` = VALUES(\`opac_url\`),
        \`email_settings\` = VALUES(\`email_settings\`),
        \`session_timeout\` = VALUES(\`session_timeout\`),
        \`items_per_page\` = VALUES(\`items_per_page\`),
        \`hold_max_days\` = VALUES(\`hold_max_days\`),
        \`font_normal\` = VALUES(\`font_normal\`),
        \`font_size\` = VALUES(\`font_size\`),
        \`payload_json\` = VALUES(\`payload_json\`)`,
      [
        str(s.libraryNameTh || 'IAB IQRA LIBRARY', 128),
        optStr(s.libraryNameEn, 255),
        optStr(s.institutionName, 255),
        optStr(s.taxId, 64),
        optStr(s.libraryCode, 50),
        optStr(s.marcOrgCode, 50),
        optStr(s.address),
        optStr(s.headerLogoUrl),
        optStr(s.openTimeWeekday, 128),
        optStr(s.openTimeWeekend, 128),
        optStr(s.phone, 64),
        optStr(s.lineId, 120),
        optStr(s.website),
        optStr(s.opacUrl),
        optStr(s.email || s.centralEmail, 250),
        Math.max(1, Math.round(num(s.sessionTimeoutMinutes, 120))),
        Math.max(1, Math.round(num(s.searchResultsPerPage, 30))),
        Math.max(1, Math.round(num(s.maxReservationDays, 7))),
        str(s.pdfFontFamily || 'Prompt', 40),
        Math.max(8, Math.round(num(s.pdfFontSize, 16))),
        jsonStr(s),
      ]
    );
    syncedTables.push('settings');

    const bc = data.barcodeConfig || {};
    const sbsPairs: [string, string][] = [
      ['accession_digits', str(bc.accessionDigits ?? 10, 250)],
      ['accession_prefix', str(bc.prefix ?? '', 250)],
      ['next_accession_number', str(bc.nextAccessionNumber ?? '0000003200', 250)],
      ['barcode_symbology', str(bc.barcodeSymbology ?? 'Code 128 (ISO/IEC 15417)', 250)],
      ['spine_label_format', str(bc.spineLabelFormat ?? '', 250)],
    ];
    for (const [k, v] of sbsPairs) {
      await conn.execute(
        `INSERT INTO \`settings_sbs\` (\`fld_id\`, \`fld_value\`) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE \`fld_value\` = VALUES(\`fld_value\`)`,
        [k, v]
      );
    }
    syncedTables.push('settings_sbs');

    if (Array.isArray(data.branches)) {
      await conn.execute('DELETE FROM `branch_dm`');
      for (let i = 0; i < data.branches.length; i++) {
        const b = data.branches[i];
        await conn.execute(
          `INSERT INTO \`branch_dm\` (\`code\`, \`branch_code\`, \`description\`, \`default_flg\`, \`building\`, \`librarian\`, \`phone\`, \`open_hours\`, \`status\`)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            Math.round(num(b.branch_cd ?? i + 1)),
            optStr(b.code || `BR-0${i + 1}`, 32),
            str(b.name || b.description || `สาขา ${i + 1}`, 120),
            i === 0 ? 'Y' : 'N',
            optStr(b.building),
            optStr(b.librarian),
            optStr(b.phone, 64),
            optStr(b.openHours),
            str(b.status || 'เปิดให้บริการ', 40),
          ]
        );
      }
      syncedTables.push('branch_dm');
    }

    if (Array.isArray(data.storageLocations)) {
      await conn.execute('DELETE FROM `collection_dm`');
      for (let i = 0; i < data.storageLocations.length; i++) {
        const l = data.storageLocations[i];
        await conn.execute(
          `INSERT INTO \`collection_dm\` (\`code\`, \`description\`, \`default_flg\`, \`days_due_back\`, \`daily_late_fee\`, \`color1\`, \`color2\`, \`has_color2\`, \`no_color\`, \`item_count\`)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            Math.round(num(l.collection_cd ?? i + 1)),
            str(l.description || l.name || `สถานที่ ${i + 1}`, 120),
            l.defaultFlg === 'Y' ? 'Y' : 'N',
            Math.round(num(l.daysDueBack, 5)),
            num(l.dailyLateFee, 1),
            optStr(l.color1, 15),
            optStr(l.color2, 15),
            l.hasColor2 ? 1 : 0,
            l.noColor ? 1 : 0,
            Math.round(num(l.itemCount, 0)),
          ]
        );
      }
      syncedTables.push('collection_dm');
    }

    if (Array.isArray(data.resourceTypes)) {
      await conn.execute('DELETE FROM `material_type_dm`');
      for (let i = 0; i < data.resourceTypes.length; i++) {
        const r = data.resourceTypes[i];
        await conn.execute(
          `INSERT INTO \`material_type_dm\` (\`code\`, \`description\`, \`default_flg\`, \`image_file\`, \`item_count\`, \`marc_fields_json\`)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            Math.round(num(r.material_cd ?? i + 1)),
            str(r.description || r.name || `ประเภท ${i + 1}`, 120),
            r.defaultFlg === 'Y' ? 'Y' : 'N',
            str(r.imageFile || 'catalog.png', 128),
            Math.round(num(r.itemCount, 0)),
            jsonStr(r.marcFields || []),
          ]
        );
      }
      syncedTables.push('material_type_dm');
    }

    if (Array.isArray(data.memberTypes)) {
      await conn.execute('DELETE FROM `mbr_classify_dm`');
      for (let i = 0; i < data.memberTypes.length; i++) {
        const m = data.memberTypes[i];
        await conn.execute(
          `INSERT INTO \`mbr_classify_dm\` (\`code\`, \`description\`, \`default_flg\`, \`max_fines\`, \`max_books\`, \`loan_days\`)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            Math.round(num(m.classification ?? i + 1)),
            str(m.name || m.description || `ประเภทสมาชิก ${i + 1}`, 120),
            i === 0 ? 'Y' : 'N',
            num(m.maxFines, 500),
            Math.round(num(m.maxBooks, 6)),
            Math.round(num(m.loanDays, 7)),
          ]
        );
      }
      syncedTables.push('mbr_classify_dm');
    }

    if (Array.isArray(data.gradePositions)) {
      await conn.execute('DELETE FROM `mbr_degree_dm`');
      for (let i = 0; i < data.gradePositions.length; i++) {
        const gp = data.gradePositions[i];
        await conn.execute(
          `INSERT INTO \`mbr_degree_dm\` (\`code\`, \`degree_code\`, \`description\`, \`default_flg\`, \`mapped_member_type\`)
           VALUES (?, ?, ?, ?, ?)`,
          [
            Math.round(num(gp.degree_cd ?? i + 1)),
            optStr(gp.code || `DG-${i + 1}`, 32),
            str(gp.name || gp.description || `ระดับชั้น ${i + 1}`, 120),
            i === 0 ? 'Y' : 'N',
            optStr(gp.mappedMemberType, 120),
          ]
        );
      }
      syncedTables.push('mbr_degree_dm');
    }

    if (Array.isArray(data.holidayTypes)) {
      await conn.execute('DELETE FROM `calendar_dm`');
      for (let i = 0; i < data.holidayTypes.length; i++) {
        await conn.execute(
          `INSERT INTO \`calendar_dm\` (\`code\`, \`description\`, \`default_flg\`) VALUES (?, ?, ?)`,
          [i + 1, str(data.holidayTypes[i], 120), i === 0 ? 'Y' : 'N']
        );
      }
      syncedTables.push('calendar_dm');
    }

    if (Array.isArray(data.holidays)) {
      await conn.execute('DELETE FROM `calendar`');
      const holidayTypes: string[] = Array.isArray(data.holidayTypes) ? data.holidayTypes : [];
      for (let i = 0; i < data.holidays.length; i++) {
        const h = data.holidays[i];
        const typeIdx = Math.max(1, holidayTypes.indexOf(h.type) + 1);
        await conn.execute(
          `INSERT INTO \`calendar\` (\`id\`, \`calendar_dt\`, \`calendar_type_cd\`, \`description\`, \`skip_fine\`, \`branch\`)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            i + 1,
            toSqlDate(h.date) || toSqlDate(new Date())!,
            typeIdx,
            optStr(h.name, 255),
            h.skipFine !== false ? 1 : 0,
            str(h.branch || 'ทุกสาขา', 120),
          ]
        );
      }
      syncedTables.push('calendar');
    }

    if (Array.isArray(data.privileges)) {
      await conn.execute('DELETE FROM `checkout_privs`');
      for (let i = 0; i < data.privileges.length; i++) {
        const p = data.privileges[i];
        await conn.execute(
          `INSERT INTO \`checkout_privs\` (\`material_cd\`, \`classification\`, \`member_type\`, \`resource_type\`, \`checkout_limit\`, \`renewal_limit\`, \`loan_days\`, \`fine_per_day\`, \`max_reservations\`)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             \`checkout_limit\` = VALUES(\`checkout_limit\`),
             \`renewal_limit\` = VALUES(\`renewal_limit\`),
             \`loan_days\` = VALUES(\`loan_days\`),
             \`fine_per_day\` = VALUES(\`fine_per_day\`),
             \`max_reservations\` = VALUES(\`max_reservations\`)`,
          [
            Math.round(num(p.material_cd ?? i + 1)),
            Math.round(num(p.classification ?? i + 1)),
            optStr(p.memberType, 120),
            optStr(p.resourceType, 120),
            Math.round(num(p.maxBooks, 6)),
            Math.round(num(p.maxRenewals, 3)),
            Math.round(num(p.loanDays, 7)),
            num(p.finePerDay, 1),
            Math.round(num(p.maxReservations, 3)),
          ]
        );
      }
      syncedTables.push('checkout_privs');
    }

    if (Array.isArray(data.userGroups)) {
      await conn.execute('DELETE FROM `staff_group`');
      for (let i = 0; i < data.userGroups.length; i++) {
        const g = data.userGroups[i];
        const perms: string[] = Array.isArray(g.permissions) ? g.permissions : [];
        await conn.execute(
          `INSERT INTO \`staff_group\` (\`groupid\`, \`group_code\`, \`description\`, \`suspended_flg\`, \`admin_flg\`, \`circ_flg\`, \`circ_mbr_flg\`, \`catalog_flg\`, \`reports_flg\`, \`permissions_json\`, \`notes\`)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            i + 1,
            optStr(g.code || `GRP-0${i + 1}`, 32),
            str(g.name || '', 120),
            g.status === 'ระงับชั่วคราว' ? 'Y' : 'N',
            perms.includes('ตั้งค่าดูแลระบบ') || perms.includes('งานดูแลระบบ') ? 'Y' : 'N',
            perms.includes('บริการยืม-คืน') ? 'Y' : 'N',
            perms.includes('จัดการสมาชิก') || perms.includes('สมาชิกภาพ') ? 'Y' : 'N',
            perms.includes('จัดการหนังสือ') || perms.includes('สร้าง MARC 21') ? 'Y' : 'N',
            perms.includes('รายงานสถิติ') ? 'Y' : 'N',
            jsonStr(perms),
            optStr(g.description),
          ]
        );
      }
      syncedTables.push('staff_group');
    }

    if (Array.isArray(data.systemUsers)) {
      await conn.execute('DELETE FROM `staff`');
      for (let i = 0; i < data.systemUsers.length; i++) {
        const u = data.systemUsers[i];
        const parts = String(u.fullName || '').trim().split(/\s+/);
        const firstName = parts[0] || u.username || '';
        const lastName = parts.slice(1).join(' ') || '-';
        await conn.execute(
          `INSERT INTO \`staff\` (\`userid\`, \`username\`, \`last_name\`, \`first_name\`, \`suspended_flg\`, \`admin_flg\`, \`email\`, \`phone\`, \`branch\`, \`group_name\`)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            i + 1,
            str(u.username || `user_${i + 1}`, 64),
            str(lastName, 120),
            str(firstName, 120),
            u.status === 'ระงับชั่วคราว' ? 'Y' : 'N',
            String(u.groupName || '').includes('ผู้ดูแลระบบ') ? 'Y' : 'N',
            optStr(u.email, 160),
            optStr(u.phone, 64),
            str(u.branch || 'ทุกสาขา', 120),
            optStr(u.groupName, 120),
          ]
        );
      }
      syncedTables.push('staff');
    }

    return true;
  });

  return { ok: res === true, syncedTables };
}

// ============================================================================
// Core Operational Mirrors (Books, MARC21, Members, Fines, Holds, Attendance, Logs, OPAC)
// ============================================================================

export async function mysqlUpsertBook(book: any): Promise<boolean> {
  if (!book?.id) return false;
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute(
      `INSERT INTO \`books\` (
        \`id\`, \`title\`, \`subtitle\`, \`author\`, \`co_authors\`, \`isbn\`, \`barcode\`, \`accession_no\`,
        \`publisher\`, \`publication_place\`, \`publication_year\`, \`edition\`, \`pages\`, \`language\`,
        \`category\`, \`storage_location\`, \`resource_type\`, \`library_branch\`, \`subject\`, \`keywords\`,
        \`call_number\`, \`ddc\`, \`price\`, \`series\`, \`translator\`, \`illustration\`,
        \`cover_image\`, \`cover_source\`, \`description\`, \`status\`, \`source\`
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        \`title\` = VALUES(\`title\`),
        \`subtitle\` = VALUES(\`subtitle\`),
        \`author\` = VALUES(\`author\`),
        \`co_authors\` = VALUES(\`co_authors\`),
        \`isbn\` = VALUES(\`isbn\`),
        \`barcode\` = VALUES(\`barcode\`),
        \`accession_no\` = VALUES(\`accession_no\`),
        \`publisher\` = VALUES(\`publisher\`),
        \`publication_place\` = VALUES(\`publication_place\`),
        \`publication_year\` = VALUES(\`publication_year\`),
        \`edition\` = VALUES(\`edition\`),
        \`pages\` = VALUES(\`pages\`),
        \`language\` = VALUES(\`language\`),
        \`category\` = VALUES(\`category\`),
        \`storage_location\` = VALUES(\`storage_location\`),
        \`resource_type\` = VALUES(\`resource_type\`),
        \`library_branch\` = VALUES(\`library_branch\`),
        \`subject\` = VALUES(\`subject\`),
        \`keywords\` = VALUES(\`keywords\`),
        \`call_number\` = VALUES(\`call_number\`),
        \`ddc\` = VALUES(\`ddc\`),
        \`price\` = VALUES(\`price\`),
        \`series\` = VALUES(\`series\`),
        \`translator\` = VALUES(\`translator\`),
        \`illustration\` = VALUES(\`illustration\`),
        \`cover_image\` = VALUES(\`cover_image\`),
        \`cover_source\` = VALUES(\`cover_source\`),
        \`description\` = VALUES(\`description\`),
        \`status\` = VALUES(\`status\`),
        \`source\` = VALUES(\`source\`)`,
      [
        str(book.id, 80),
        str(book.title || 'ไม่มีชื่อเรื่อง'),
        optStr(book.subtitle),
        optStr(book.author),
        optStr(book.co_authors),
        optStr(book.isbn, 64),
        optStr(book.barcode, 64),
        optStr(book.accession_no, 64),
        optStr(book.publisher, 255),
        optStr(book.publication_place, 160),
        optStr(book.publication_year, 32),
        optStr(book.edition, 120),
        optStr(book.pages, 120),
        optStr(book.language, 64) || 'ไทย',
        optStr(book.category, 160),
        optStr(book.storage_location, 160),
        optStr(book.resource_type, 160),
        optStr(book.library_branch, 160),
        optStr(book.subject),
        optStr(book.keywords),
        optStr(book.call_number, 120),
        optStr(book.ddc, 64),
        optStr(book.price, 64),
        optStr(book.series, 255),
        optStr(book.translator, 255),
        optStr(book.illustration),
        optStr(book.cover_image),
        optStr(book.cover_source, 120),
        optStr(book.description),
        str(book.status || 'พร้อมให้บริการ', 64),
        optStr(book.source, 120),
      ]
    );
    return true;
  } catch {
    return false;
  }
}

export async function mysqlUpsertBooksBatch(books: any[]): Promise<boolean> {
  if (!Array.isArray(books) || books.length === 0) return false;
  const res = await withTransaction(async (conn) => {
    for (const book of books) {
      if (!book?.id) continue;
      await conn.execute(
        `INSERT INTO \`books\` (
          \`id\`, \`title\`, \`subtitle\`, \`author\`, \`isbn\`, \`barcode\`, \`accession_no\`,
          \`publisher\`, \`publication_year\`, \`category\`, \`storage_location\`, \`resource_type\`,
          \`library_branch\`, \`call_number\`, \`ddc\`, \`price\`, \`cover_image\`, \`description\`, \`status\`, \`source\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          \`title\` = VALUES(\`title\`),
          \`author\` = VALUES(\`author\`),
          \`isbn\` = VALUES(\`isbn\`),
          \`barcode\` = VALUES(\`barcode\`),
          \`accession_no\` = VALUES(\`accession_no\`),
          \`storage_location\` = VALUES(\`storage_location\`),
          \`resource_type\` = VALUES(\`resource_type\`),
          \`library_branch\` = VALUES(\`library_branch\`),
          \`call_number\` = VALUES(\`call_number\`),
          \`status\` = VALUES(\`status\`)`,
        [
          str(book.id, 80),
          str(book.title || 'ไม่มีชื่อเรื่อง'),
          optStr(book.subtitle),
          optStr(book.author),
          optStr(book.isbn, 64),
          optStr(book.barcode, 64),
          optStr(book.accession_no, 64),
          optStr(book.publisher, 255),
          optStr(book.publication_year, 32),
          optStr(book.category, 160),
          optStr(book.storage_location, 160),
          optStr(book.resource_type, 160),
          optStr(book.library_branch, 160),
          optStr(book.call_number, 120),
          optStr(book.ddc, 64),
          optStr(book.price, 64),
          optStr(book.cover_image),
          optStr(book.description),
          str(book.status || 'พร้อมให้บริการ', 64),
          optStr(book.source, 120),
        ]
      );
    }
    return true;
  });
  return res === true;
}

export async function mysqlDeleteBook(id: string): Promise<boolean> {
  if (!id) return false;
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute('DELETE FROM `books` WHERE `id` = ?', [str(id, 80)]);
    return true;
  } catch {
    return false;
  }
}

export async function mysqlUpsertMarc21Records(records: any[]): Promise<boolean> {
  if (!Array.isArray(records)) return false;
  const res = await withTransaction(async (conn) => {
    for (const r of records) {
      if (!r?.id) continue;
      await conn.execute(
        `INSERT INTO \`marc21_records\` (
          \`id\`, \`accession_no\`, \`isbn\`, \`title_245a\`, \`author_personal\`,
          \`library_branch\`, \`resource_type\`, \`storage_location\`, \`status\`,
          \`marc_tags_json\`, \`payload_json\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          \`accession_no\` = VALUES(\`accession_no\`),
          \`isbn\` = VALUES(\`isbn\`),
          \`title_245a\` = VALUES(\`title_245a\`),
          \`author_personal\` = VALUES(\`author_personal\`),
          \`library_branch\` = VALUES(\`library_branch\`),
          \`resource_type\` = VALUES(\`resource_type\`),
          \`storage_location\` = VALUES(\`storage_location\`),
          \`status\` = VALUES(\`status\`),
          \`marc_tags_json\` = VALUES(\`marc_tags_json\`),
          \`payload_json\` = VALUES(\`payload_json\`)`,
        [
          str(r.id, 80),
          optStr(r.accession_no, 64),
          optStr(r.isbn, 64),
          str(r.title_245a || r.title || 'ไม่มีชื่อเรื่อง'),
          optStr(r.author_personal || r.author),
          optStr(r.library_branch, 160),
          optStr(r.resource_type, 160),
          optStr(r.storage_location, 160),
          str(r.status || 'พร้อมให้บริการ', 64),
          jsonStr(r.marc_tags || []),
          jsonStr(r),
        ]
      );
    }
    return true;
  });
  return res === true;
}

export async function mysqlUpsertMember(member: any): Promise<boolean> {
  if (!member || member.mbrid === undefined || member.mbrid === null) return false;
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute(
      `INSERT INTO \`member\` (
        \`mbrid\`, \`barcode_nmbr\`, \`create_dt\`, \`last_change_dt\`,
        \`last_name\`, \`first_name\`, \`address\`, \`home_phone\`, \`work_phone\`,
        \`email\`, \`classification\`, \`degree_cd\`, \`payload_json\`
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        \`barcode_nmbr\` = VALUES(\`barcode_nmbr\`),
        \`last_change_dt\` = VALUES(\`last_change_dt\`),
        \`last_name\` = VALUES(\`last_name\`),
        \`first_name\` = VALUES(\`first_name\`),
        \`address\` = VALUES(\`address\`),
        \`home_phone\` = VALUES(\`home_phone\`),
        \`work_phone\` = VALUES(\`work_phone\`),
        \`email\` = VALUES(\`email\`),
        \`classification\` = VALUES(\`classification\`),
        \`degree_cd\` = VALUES(\`degree_cd\`),
        \`payload_json\` = VALUES(\`payload_json\`)`,
      [
        Math.round(num(member.mbrid)),
        str(member.barcode_nmbr || member.mbrid, 64),
        toSqlDateTime(member.create_dt) || nowSqlDateTime(),
        toSqlDateTime(member.last_change_dt) || nowSqlDateTime(),
        optStr(member.last_name, 120),
        optStr(member.first_name, 120),
        optStr(member.address),
        optStr(member.home_phone, 64),
        optStr(member.work_phone, 64),
        optStr(member.email, 160),
        Math.round(num(member.classification, 1)),
        Math.round(num(member.degree_cd, 1)),
        jsonStr(member),
      ]
    );
    return true;
  } catch {
    return false;
  }
}

export async function mysqlDeleteMember(mbrid: number): Promise<boolean> {
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute('DELETE FROM `member` WHERE `mbrid` = ?', [Math.round(mbrid)]);
    return true;
  } catch {
    return false;
  }
}

export async function mysqlUpsertMemberAccount(entry: any): Promise<boolean> {
  if (!entry || entry.mbrid === undefined || entry.transid === undefined) return false;
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute(
      `INSERT INTO \`member_account\` (
        \`mbrid\`, \`transid\`, \`create_dt\`, \`create_userid\`,
        \`transaction_type_cd\`, \`amount\`, \`description\`
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        \`transaction_type_cd\` = VALUES(\`transaction_type_cd\`),
        \`amount\` = VALUES(\`amount\`),
        \`description\` = VALUES(\`description\`)`,
      [
        Math.round(num(entry.mbrid)),
        Math.round(num(entry.transid)),
        toSqlDateTime(entry.create_dt) || nowSqlDateTime(),
        Math.round(num(entry.create_userid, 1)),
        str(entry.transaction_type_cd || '+c', 8),
        num(entry.amount),
        optStr(entry.description, 255),
      ]
    );
    return true;
  } catch {
    return false;
  }
}

export async function mysqlDeleteMemberAccount(mbrid: number, transid: number): Promise<boolean> {
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute('DELETE FROM `member_account` WHERE `mbrid` = ? AND `transid` = ?', [
      Math.round(mbrid),
      Math.round(transid),
    ]);
    return true;
  } catch {
    return false;
  }
}

export async function mysqlUpsertReservation(rec: any): Promise<boolean> {
  if (!rec?.id && !rec?.holdid) return false;
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute(
      `INSERT INTO \`biblio_hold\` (
        \`holdid\`, \`bibid\`, \`copyid\`, \`mbrid\`, \`hold_begin_dt\`, \`expires_at\`, \`status\`, \`payload_json\`
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        \`expires_at\` = VALUES(\`expires_at\`),
        \`status\` = VALUES(\`status\`),
        \`payload_json\` = VALUES(\`payload_json\`)`,
      [
        str(rec.holdid || rec.id, 64),
        optStr(rec.bibid || rec.book_id, 80),
        optStr(rec.copyid || rec.barcode, 80),
        Math.round(num(rec.mbrid, 0)),
        toSqlDateTime(rec.hold_begin_dt || rec.reserved_at) || nowSqlDateTime(),
        toSqlDateTime(rec.expires_at),
        safeEnum(rec.status, ['active', 'fulfilled', 'cancelled'] as const, 'active'),
        jsonStr(rec),
      ]
    );
    return true;
  } catch {
    return false;
  }
}

export async function mysqlDeleteReservation(id: string): Promise<boolean> {
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute('DELETE FROM `biblio_hold` WHERE `holdid` = ?', [str(id, 64)]);
    return true;
  } catch {
    return false;
  }
}

export async function mysqlInsertAttendance(entry: any): Promise<boolean> {
  if (!entry?.id) return false;
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute(
      `INSERT INTO \`library_attendance_logs\` (
        \`id\`, \`mbrid\`, \`barcode\`, \`member_name\`, \`degree\`, \`member_class\`, \`image_url\`, \`purpose\`, \`checked_in_at\`
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE \`purpose\` = VALUES(\`purpose\`)`,
      [
        str(entry.id, 64),
        Math.round(num(entry.mbrid, 0)),
        str(entry.barcode || '', 64),
        str(entry.member_name || '', 255),
        optStr(entry.degree, 160),
        optStr(entry.member_class, 120),
        optStr(entry.image_url),
        optStr(entry.purpose, 255),
        toSqlDateTime(entry.checked_in_at) || nowSqlDateTime(),
      ]
    );
    return true;
  } catch {
    return false;
  }
}

export async function mysqlDeleteAttendance(id: string): Promise<boolean> {
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute('DELETE FROM `library_attendance_logs` WHERE `id` = ?', [str(id, 64)]);
    return true;
  } catch {
    return false;
  }
}

export async function mysqlUpsertComputerUsage(entry: any): Promise<boolean> {
  if (!entry?.id) return false;
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute(
      `INSERT INTO \`library_computer_usage_logs\` (
        \`id\`, \`station_id\`, \`mbrid\`, \`barcode\`, \`member_name\`, \`degree\`, \`purpose\`, \`started_at\`, \`ended_at\`, \`status\`
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        \`ended_at\` = VALUES(\`ended_at\`),
        \`status\` = VALUES(\`status\`)`,
      [
        str(entry.id, 64),
        str(entry.station_id || 'PC-01', 32),
        Math.round(num(entry.mbrid, 0)),
        str(entry.barcode || '', 64),
        str(entry.member_name || '', 255),
        optStr(entry.degree, 160),
        optStr(entry.purpose, 255),
        toSqlDateTime(entry.started_at) || nowSqlDateTime(),
        toSqlDateTime(entry.ended_at),
        safeEnum(entry.status, ['active', 'completed'] as const, 'active'),
      ]
    );
    return true;
  } catch {
    return false;
  }
}

export async function mysqlCheckoutComputerUsage(id: string, endedAt?: string): Promise<boolean> {
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute(
      'UPDATE `library_computer_usage_logs` SET `status` = ?, `ended_at` = ? WHERE `id` = ?',
      ['completed', toSqlDateTime(endedAt) || nowSqlDateTime(), str(id, 64)]
    );
    return true;
  } catch {
    return false;
  }
}

export async function mysqlSyncRecommendedBooks(bookIds: string[]): Promise<boolean> {
  if (!Array.isArray(bookIds)) return false;
  const res = await withTransaction(async (conn) => {
    await conn.execute('DELETE FROM `recommended_books`');
    for (let i = 0; i < bookIds.length; i++) {
      await conn.execute(
        'INSERT INTO `recommended_books` (`book_id`, `sort_order`) VALUES (?, ?)',
        [str(bookIds[i], 80), i + 1]
      );
    }
    return true;
  });
  return res === true;
}

export async function mysqlUpsertAuthorityControl(items: any[]): Promise<boolean> {
  if (!Array.isArray(items)) return false;
  const res = await withTransaction(async (conn) => {
    for (const item of items) {
      if (!item?.id) continue;
      await conn.execute(
        `INSERT INTO \`authority_control\` (\`id\`, \`heading_type\`, \`authorized_heading\`, \`payload_json\`)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           \`heading_type\` = VALUES(\`heading_type\`),
           \`authorized_heading\` = VALUES(\`authorized_heading\`),
           \`payload_json\` = VALUES(\`payload_json\`)`,
        [
          str(item.id, 80),
          optStr(item.heading_type || item.type, 64),
          str(item.authorized_heading || item.heading || item.name || '', 500),
          jsonStr(item),
        ]
      );
    }
    return true;
  });
  return res === true;
}

export async function mysqlInsertScanHistory(entry: any): Promise<boolean> {
  if (!entry?.id) return false;
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute(
      `INSERT INTO \`scan_history\` (
        \`id\`, \`image_url\`, \`extracted_text\`, \`detected_title\`, \`detected_author\`,
        \`matched_book_id\`, \`similarity_score\`, \`search_status\`
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE \`search_status\` = VALUES(\`search_status\`)`,
      [
        str(entry.id, 80),
        optStr(entry.image_url),
        optStr(entry.extracted_text),
        optStr(entry.detected_title, 500),
        optStr(entry.detected_author, 255),
        optStr(entry.matched_book_id, 80),
        entry.similarity_score !== undefined && entry.similarity_score !== null ? num(entry.similarity_score) : null,
        optStr(entry.search_status, 64),
      ]
    );
    return true;
  } catch {
    return false;
  }
}

export async function mysqlInsertSystemUsageLog(entry: any): Promise<boolean> {
  if (!entry?.id || !entry?.activity) return false;
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute(
      `INSERT INTO \`system_usage_logs\` (\`id\`, \`activity\`, \`user_name\`, \`ip_address\`, \`category\`, \`logged_at\`)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE \`activity\` = VALUES(\`activity\`)`,
      [
        str(entry.id, 64),
        str(entry.activity, 500),
        str(entry.userName || 'system', 120),
        optStr(entry.ipAddress, 64),
        str(entry.category || 'system', 64),
        toSqlDateTime(entry.timestamp) || nowSqlDateTime(),
      ]
    );
    return true;
  } catch {
    return false;
  }
}

export async function mysqlInsertNotificationDeliveryLog(entry: any): Promise<boolean> {
  if (!entry?.id) return false;
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute(
      `INSERT INTO \`notification_delivery_logs\` (
        \`id\`, \`template_id\`, \`template_title\`, \`channel\`, \`recipient_name\`,
        \`recipient_barcode\`, \`recipient_contact\`, \`book_title\`, \`status\`, \`delivery_mode\`, \`sent_at\`
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE \`status\` = VALUES(\`status\`)`,
      [
        str(entry.id, 64),
        optStr(entry.templateId, 64),
        str(entry.templateTitle || '', 255),
        safeEnum(entry.channel, ['LINE', 'Email'] as const, 'LINE'),
        str(entry.recipientName || '', 255),
        optStr(entry.recipientBarcode, 64),
        optStr(entry.recipientContact, 255),
        optStr(entry.bookTitle, 500),
        str(entry.status || 'sent', 64),
        safeEnum(entry.mode, ['live', 'preview'] as const, 'preview'),
        toSqlDateTime(entry.sentAt) || nowSqlDateTime(),
      ]
    );
    return true;
  } catch {
    return false;
  }
}

export async function mysqlUpsertDamagedBookNotes(
  notesMap: Record<string, string>,
  updatedBy?: string
): Promise<boolean> {
  if (!notesMap || typeof notesMap !== 'object') return false;
  const res = await withTransaction(async (conn) => {
    for (const [bookId, noteText] of Object.entries(notesMap)) {
      if (!bookId.trim()) continue;
      if (!String(noteText || '').trim()) {
        await conn.execute('DELETE FROM `catalog_damaged_books_notes` WHERE `book_id` = ?', [str(bookId, 80)]);
      } else {
        await conn.execute(
          `INSERT INTO \`catalog_damaged_books_notes\` (\`book_id\`, \`note_text\`, \`updated_by\`)
           VALUES (?, ?, ?)
           ON DUPLICATE KEY UPDATE \`note_text\` = VALUES(\`note_text\`), \`updated_by\` = VALUES(\`updated_by\`)`,
          [str(bookId, 80), str(noteText), optStr(updatedBy, 120)]
        );
      }
    }
    return true;
  });
  return res === true;
}

export async function mysqlInsertOpacSearchKeyword(entry: {
  keyword: string;
  searchScope?: string;
  resultCount?: number;
}): Promise<boolean> {
  const kw = str(entry?.keyword || '').trim();
  if (!kw) return false;
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    await db.execute(
      'INSERT INTO `opac_search_keyword_logs` (`keyword`, `search_scope`, `result_count`) VALUES (?, ?, ?)',
      [str(kw, 255), str(entry.searchScope || 'all', 32), Math.max(0, Math.round(num(entry.resultCount, 0)))]
    );
    return true;
  } catch {
    return false;
  }
}

export async function mysqlIncrementOpacBibView(bookId: string, count?: number): Promise<boolean> {
  if (!bookId?.trim()) return false;
  const db = getPool();
  if (!db) return false;
  if (!(await ensureMySqlSchema())) return false;
  try {
    if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
      await db.execute(
        `INSERT INTO \`opac_bib_view_counts\` (\`book_id\`, \`view_count\`)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE \`view_count\` = GREATEST(\`view_count\`, VALUES(\`view_count\`))`,
        [str(bookId, 80), Math.round(count)]
      );
    } else {
      await db.execute(
        `INSERT INTO \`opac_bib_view_counts\` (\`book_id\`, \`view_count\`)
         VALUES (?, 1)
         ON DUPLICATE KEY UPDATE \`view_count\` = \`view_count\` + 1`,
        [str(bookId, 80)]
      );
    }
    return true;
  } catch {
    return false;
  }
}

-- =========================================================================
-- IAB IQRA LIBRARY — Dedicated High-Volume Tables Migration (PostgreSQL / Supabase)
-- รองรับประวัติแจ้งเตือนและบันทึกการใช้งานระบบสะสมระดับหลายพัน–แสนรายการ
-- วิธีใช้: คัดลอกคำสั่งทั้งหมดไปวางใน Supabase -> SQL Editor แล้วกด Run (รันซ้ำได้อย่างปลอดภัย)
-- =========================================================================

-- 1. ตารางประวัติการแจ้งเตือนสมาชิก OPAC (แยก 1 แถวต่อ 1 การแจ้งเตือน, mbrid = 0 คือประกาศถึงสมาชิกทุกคน)
CREATE TABLE IF NOT EXISTS member_notifications (
  id VARCHAR(120) PRIMARY KEY,
  mbrid INTEGER NOT NULL DEFAULT 0,
  type VARCHAR(48) NOT NULL DEFAULT 'info',
  severity VARCHAR(24) NOT NULL DEFAULT 'info',
  title VARCHAR(500) NOT NULL,
  message TEXT NOT NULL,
  book_id VARCHAR(80),
  book_title VARCHAR(500),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  is_dismissed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE member_notifications DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_member_notifications_mbrid_created
  ON member_notifications(mbrid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_member_notifications_mbrid_active
  ON member_notifications(mbrid, is_dismissed, is_read, created_at DESC);

-- 2. ตารางสถานะกระดิ่งแจ้งเตือนและการสมัคร Web Push รายสมาชิก (1 แถวต่อ 1 สมาชิก)
CREATE TABLE IF NOT EXISTS member_notification_states (
  mbrid INTEGER PRIMARY KEY,
  cleared_before_iso TIMESTAMP WITH TIME ZONE,
  read_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  dismissed_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  push_subscriptions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE member_notification_states DISABLE ROW LEVEL SECURITY;

-- 3. ตารางประวัติการแจ้งเตือนเจ้าหน้าที่หลังบ้าน (การจองด้วยตนเองและแจ้งเตือนระบบ)
CREATE TABLE IF NOT EXISTS admin_notifications (
  id VARCHAR(120) PRIMARY KEY,
  type VARCHAR(48) NOT NULL DEFAULT 'self_reserve',
  holdid INTEGER,
  bibid INTEGER,
  copyid INTEGER,
  mbrid INTEGER,
  member_name VARCHAR(255),
  member_barcode VARCHAR(64),
  member_class VARCHAR(120),
  book_id VARCHAR(80),
  book_title VARCHAR(500),
  book_barcode VARCHAR(64),
  call_number VARCHAR(120),
  storage_location VARCHAR(255),
  library_branch VARCHAR(160),
  book_status VARCHAR(64),
  is_on_shelf BOOLEAN NOT NULL DEFAULT FALSE,
  reserved_at VARCHAR(64),
  expires_at VARCHAR(64),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  is_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  acknowledged_by VARCHAR(120),
  acknowledged_at TIMESTAMP WITH TIME ZONE,
  is_dismissed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE admin_notifications DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_admin_notifications_created
  ON admin_notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_notifications_holdid
  ON admin_notifications(holdid);
CREATE INDEX IF NOT EXISTS idx_admin_notifications_active
  ON admin_notifications(is_dismissed, is_acknowledged, created_at DESC);

-- 4. ตารางสถานะการอ่าน/ล้างแจ้งเตือนแบบเรียลไทม์ของเจ้าหน้าที่ (เช่น ค้างส่งเกิน 14 วัน)
CREATE TABLE IF NOT EXISTS admin_notification_states (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  read_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  acknowledged_hold_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  dismissed_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  dismissed_hold_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE admin_notification_states DISABLE ROW LEVEL SECURITY;

-- 5. ตารางบันทึกประวัติการใช้งานและตรวจสอบย้อนหลังงานดูแลระบบ (System Admin Audit Logs)
CREATE TABLE IF NOT EXISTS system_admin_audit_logs (
  id VARCHAR(80) PRIMARY KEY,
  time_label VARCHAR(64) NOT NULL,
  actor VARCHAR(120) NOT NULL,
  action TEXT NOT NULL,
  module VARCHAR(120) NOT NULL DEFAULT 'งานดูแลระบบ',
  status VARCHAR(48) NOT NULL DEFAULT 'สำเร็จ',
  logged_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE system_admin_audit_logs DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_sys_audit_logs_logged_at
  ON system_admin_audit_logs(logged_at DESC);
CREATE INDEX IF NOT EXISTS idx_sys_audit_logs_module
  ON system_admin_audit_logs(module);
CREATE INDEX IF NOT EXISTS idx_sys_audit_logs_actor
  ON system_admin_audit_logs(actor);

-- 6. ย้ายข้อมูลเดิมจาก system_admin_configs (ถ้ามี) เข้าสู่ตารางใหม่โดยอัตโนมัติ (ไม่ลบข้อมูลเดิม)
DO $$
DECLARE
  v_member_store JSONB;
  v_admin_store JSONB;
  v_audit_logs JSONB;
  v_key TEXT;
  v_bucket JSONB;
  v_ev JSONB;
  v_mbrid INTEGER;
  v_alert JSONB;
  v_log JSONB;
BEGIN
  -- 6.1 Migrate member_notifications_store
  SELECT config_value INTO v_member_store
  FROM system_admin_configs
  WHERE config_key = 'member_notifications_store'
  LIMIT 1;

  IF v_member_store IS NOT NULL AND jsonb_typeof(v_member_store) = 'object' THEN
    FOR v_key, v_bucket IN SELECT * FROM jsonb_each(v_member_store)
    LOOP
      IF v_key = '_broadcasts' THEN
        v_mbrid := 0;
      ELSIF v_key ~ '^\d+$' THEN
        v_mbrid := v_key::INTEGER;
      ELSE
        CONTINUE;
      END IF;

      IF v_mbrid > 0 THEN
        INSERT INTO member_notification_states (
          mbrid,
          cleared_before_iso,
          read_ids_json,
          dismissed_ids_json,
          push_subscriptions_json,
          updated_at
        )
        VALUES (
          v_mbrid,
          CASE WHEN COALESCE(v_bucket->>'clearedBeforeIso', '') <> '' THEN (v_bucket->>'clearedBeforeIso')::TIMESTAMPTZ ELSE NULL END,
          COALESCE(v_bucket->'readIds', '[]'::jsonb),
          COALESCE(v_bucket->'dismissedIds', '[]'::jsonb),
          COALESCE(v_bucket->'pushSubscriptions', '[]'::jsonb),
          CURRENT_TIMESTAMP
        )
        ON CONFLICT (mbrid) DO NOTHING;
      END IF;

      IF jsonb_typeof(v_bucket->'events') = 'array' THEN
        FOR v_ev IN SELECT * FROM jsonb_array_elements(v_bucket->'events')
        LOOP
          IF COALESCE(v_ev->>'id', '') <> '' THEN
            INSERT INTO member_notifications (
              id, mbrid, type, severity, title, message, book_id, book_title, created_at
            )
            VALUES (
              LEFT(v_ev->>'id', 120),
              v_mbrid,
              LEFT(COALESCE(v_ev->>'type', 'info'), 48),
              LEFT(COALESCE(v_ev->>'severity', 'info'), 24),
              LEFT(COALESCE(v_ev->>'title', ''), 500),
              COALESCE(v_ev->>'message', ''),
              NULLIF(LEFT(COALESCE(v_ev->>'bookId', ''), 80), ''),
              NULLIF(LEFT(COALESCE(v_ev->>'bookTitle', ''), 500), ''),
              CASE WHEN COALESCE(v_ev->>'createdAt', '') <> '' THEN (v_ev->>'createdAt')::TIMESTAMPTZ ELSE CURRENT_TIMESTAMP END
            )
            ON CONFLICT (id) DO NOTHING;
          END IF;
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  -- 6.2 Migrate admin_notifications_store
  SELECT config_value INTO v_admin_store
  FROM system_admin_configs
  WHERE config_key = 'admin_notifications_store'
  LIMIT 1;

  IF v_admin_store IS NOT NULL AND jsonb_typeof(v_admin_store) = 'object' THEN
    INSERT INTO admin_notification_states (
      id, read_ids_json, acknowledged_hold_ids_json, dismissed_ids_json, dismissed_hold_ids_json, updated_at
    )
    VALUES (
      1,
      COALESCE(v_admin_store->'readIds', '[]'::jsonb),
      COALESCE(v_admin_store->'acknowledgedHoldIds', '[]'::jsonb),
      COALESCE(v_admin_store->'dismissedIds', '[]'::jsonb),
      COALESCE(v_admin_store->'dismissedHoldIds', '[]'::jsonb),
      CURRENT_TIMESTAMP
    )
    ON CONFLICT (id) DO NOTHING;

    IF jsonb_typeof(v_admin_store->'reserveAlerts') = 'array' THEN
      FOR v_alert IN SELECT * FROM jsonb_array_elements(v_admin_store->'reserveAlerts')
      LOOP
        IF COALESCE(v_alert->>'id', '') <> '' THEN
          INSERT INTO admin_notifications (
            id, type, holdid, bibid, copyid, mbrid,
            member_name, member_barcode, member_class,
            book_id, book_title, book_barcode, call_number,
            storage_location, library_branch, book_status, is_on_shelf,
            reserved_at, expires_at, is_acknowledged, acknowledged_by, acknowledged_at, created_at
          )
          VALUES (
            LEFT(v_alert->>'id', 120),
            LEFT(COALESCE(v_alert->>'type', 'self_reserve'), 48),
            NULLIF(COALESCE(v_alert->>'holdid', ''), '')::INTEGER,
            NULLIF(COALESCE(v_alert->>'bibid', ''), '')::INTEGER,
            NULLIF(COALESCE(v_alert->>'copyid', ''), '')::INTEGER,
            NULLIF(COALESCE(v_alert->>'mbrid', ''), '')::INTEGER,
            LEFT(COALESCE(v_alert->>'member_name', ''), 255),
            LEFT(COALESCE(v_alert->>'member_barcode', ''), 64),
            LEFT(COALESCE(v_alert->>'member_class', ''), 120),
            LEFT(COALESCE(v_alert->>'book_id', ''), 80),
            LEFT(COALESCE(v_alert->>'book_title', ''), 500),
            LEFT(COALESCE(v_alert->>'book_barcode', ''), 64),
            LEFT(COALESCE(v_alert->>'call_number', ''), 120),
            LEFT(COALESCE(v_alert->>'storage_location', ''), 255),
            LEFT(COALESCE(v_alert->>'library_branch', ''), 160),
            LEFT(COALESCE(v_alert->>'book_status', ''), 64),
            COALESCE((v_alert->>'is_on_shelf')::BOOLEAN, FALSE),
            LEFT(COALESCE(v_alert->>'reserved_at', ''), 64),
            LEFT(COALESCE(v_alert->>'expires_at', ''), 64),
            COALESCE((v_alert->>'acknowledged')::BOOLEAN, FALSE),
            NULLIF(LEFT(COALESCE(v_alert->>'acknowledged_by', ''), 120), ''),
            CASE WHEN COALESCE(v_alert->>'acknowledged_at', '') <> '' THEN (v_alert->>'acknowledged_at')::TIMESTAMPTZ ELSE NULL END,
            CASE WHEN COALESCE(v_alert->>'created_at', '') <> '' THEN (v_alert->>'created_at')::TIMESTAMPTZ ELSE CURRENT_TIMESTAMP END
          )
          ON CONFLICT (id) DO NOTHING;
        END IF;
      END LOOP;
    END IF;
  END IF;

  -- 6.3 Migrate system_admin_audit_logs
  SELECT config_value INTO v_audit_logs
  FROM system_admin_configs
  WHERE config_key = 'system_admin_audit_logs'
  LIMIT 1;

  IF v_audit_logs IS NOT NULL AND jsonb_typeof(v_audit_logs) = 'array' THEN
    FOR v_log IN SELECT * FROM jsonb_array_elements(v_audit_logs)
    LOOP
      IF COALESCE(v_log->>'id', '') <> '' THEN
        INSERT INTO system_admin_audit_logs (
          id, time_label, actor, action, module, status, logged_at
        )
        VALUES (
          LEFT(v_log->>'id', 80),
          LEFT(COALESCE(v_log->>'time', ''), 64),
          LEFT(COALESCE(v_log->>'actor', 'system'), 120),
          COALESCE(v_log->>'action', ''),
          LEFT(COALESCE(v_log->>'module', 'งานดูแลระบบ'), 120),
          LEFT(COALESCE(v_log->>'status', 'สำเร็จ'), 48),
          CURRENT_TIMESTAMP
        )
        ON CONFLICT (id) DO NOTHING;
      END IF;
    END LOOP;
  END IF;
END $$;

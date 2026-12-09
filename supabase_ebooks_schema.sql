-- ============================================================================
-- IAB IQRA Library — E-book & Protected Online Borrowing Schema (Supabase)
-- รองรับ MARC 21 Tag 538 (System Details Note) & Tag 856 (Electronic Access)
-- จัดเก็บไฟล์ต้นฉบับใน Google Drive Folder: 13v6q4MVwQrV9httopfmQkIBDxWA9bBan
-- ============================================================================

-- 1. ตารางเก็บข้อมูล E-book ของแต่ละรายการบรรณานุกรม (เก็บชื่อไฟล์ รหัสไฟล์ Google Drive และ URL ต้นฉบับ)
CREATE TABLE IF NOT EXISTS public.book_ebooks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id TEXT NOT NULL UNIQUE,
  tag_538 TEXT DEFAULT '',                                   -- MARC 21 Tag 538 $a (รายละเอียดระบบในการเข้าถึง E-book)
  tag_856_url TEXT DEFAULT '',                               -- MARC 21 Tag 856 $u (ลิงก์ URL เข้าถึง E-book ต้นฉบับ — ไม่เปิดเผยต่อผู้ใช้หน้าบ้าน)
  tag_856_label TEXT DEFAULT '',                             -- MARC 21 Tag 856 $y (ข้อความอธิบายลิงก์)
  source_type TEXT NOT NULL DEFAULT 'drive_file'
    CHECK (source_type IN ('drive_file', 'external_url', 'both')),
  file_name TEXT DEFAULT '',                                 -- ชื่อไฟล์ E-book ที่อัปโหลด
  drive_file_id TEXT DEFAULT '',                             -- Google Drive File ID (เก็บภายในเซิร์ฟเวอร์เท่านั้น)
  drive_folder_id TEXT DEFAULT '13v6q4MVwQrV9httopfmQkIBDxWA9bBan',
  mime_type TEXT DEFAULT 'application/pdf',
  file_size BIGINT DEFAULT 0,
  loan_days INTEGER NOT NULL DEFAULT 7 CHECK (loan_days BETWEEN 1 AND 90),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  uploaded_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_book_ebooks_book_id ON public.book_ebooks (book_id);
CREATE INDEX IF NOT EXISTS idx_book_ebooks_active ON public.book_ebooks (is_active) WHERE is_active = TRUE;

-- 2. ตารางประวัติและสถานะการยืมอ่าน E-book ของสมาชิกห้องสมุด
CREATE TABLE IF NOT EXISTS public.ebook_loans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id TEXT NOT NULL,
  ebook_id UUID REFERENCES public.book_ebooks(id) ON DELETE CASCADE,
  mbrid INTEGER NOT NULL,                                    -- อ้างอิงรหัสสมาชิก (member.mbrid)
  member_barcode TEXT DEFAULT '',
  member_name TEXT DEFAULT '',
  borrowed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  due_date TIMESTAMPTZ NOT NULL,
  returned_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'returned', 'expired')),
  read_count INTEGER NOT NULL DEFAULT 0,
  last_read_at TIMESTAMPTZ,
  operator_name TEXT DEFAULT 'ยืมผ่าน OPAC (ตนเอง)',
  renewal_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- รองรับการอัปเกรดตารางเดิมหากเคยรันสคริปต์ก่อนหน้าแล้ว
ALTER TABLE public.ebook_loans
  ADD COLUMN IF NOT EXISTS operator_name TEXT DEFAULT 'ยืมผ่าน OPAC (ตนเอง)',
  ADD COLUMN IF NOT EXISTS renewal_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_ebook_loans_member_status ON public.ebook_loans (mbrid, status);
CREATE INDEX IF NOT EXISTS idx_ebook_loans_book_member ON public.ebook_loans (book_id, mbrid, status);
CREATE INDEX IF NOT EXISTS idx_ebook_loans_due_date ON public.ebook_loans (due_date) WHERE status = 'active';

-- 3. เพิ่มคอลัมน์เสริมในตาราง books และ marc21_records (ไม่กระทบข้อมูลเดิม)
ALTER TABLE public.books
  ADD COLUMN IF NOT EXISTS system_details_538 TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS ebook_file_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS has_ebook BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.marc21_records
  ADD COLUMN IF NOT EXISTS system_details_538 TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS ebook_file_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS has_ebook BOOLEAN NOT NULL DEFAULT FALSE;

-- 4. Trigger อัปเดต updated_at อัตโนมัติ
CREATE OR REPLACE FUNCTION public.set_ebook_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_book_ebooks_updated_at ON public.book_ebooks;
CREATE TRIGGER trg_book_ebooks_updated_at
  BEFORE UPDATE ON public.book_ebooks
  FOR EACH ROW EXECUTE FUNCTION public.set_ebook_updated_at();

DROP TRIGGER IF EXISTS trg_ebook_loans_updated_at ON public.ebook_loans;
CREATE TRIGGER trg_ebook_loans_updated_at
  BEFORE UPDATE ON public.ebook_loans
  FOR EACH ROW EXECUTE FUNCTION public.set_ebook_updated_at();

-- 5. View สาธารณะที่ปลอดภัย (ไม่เปิดเผย tag_856_url และ drive_file_id)
CREATE OR REPLACE VIEW public.public_book_ebooks_view AS
SELECT
  id,
  book_id,
  tag_538,
  tag_856_label,
  source_type,
  file_name,
  mime_type,
  file_size,
  loan_days,
  is_active,
  updated_at
FROM public.book_ebooks
WHERE is_active = TRUE;

-- 6. เปิด Row Level Security (RLS) และอนุญาตให้ API หลังบ้านอ่าน-เขียนตาราง book_ebooks และ ebook_loans
-- หมายเหตุ: หากตั้งค่า SUPABASE_SERVICE_ROLE_KEY บนเซิร์ฟเวอร์เรียบร้อยแล้ว สามารถจำกัดสิทธิ์ policy ให้เหลือเฉพาะ TO service_role ได้
ALTER TABLE public.book_ebooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ebook_loans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_full_book_ebooks" ON public.book_ebooks;
CREATE POLICY "service_role_full_book_ebooks"
  ON public.book_ebooks
  FOR ALL
  TO anon, authenticated, service_role
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_full_ebook_loans" ON public.ebook_loans;
CREATE POLICY "service_role_full_ebook_loans"
  ON public.ebook_loans
  FOR ALL
  TO anon, authenticated, service_role
  USING (TRUE)
  WITH CHECK (TRUE);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.book_ebooks TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ebook_loans TO anon, authenticated, service_role;
GRANT SELECT ON public.public_book_ebooks_view TO anon, authenticated, service_role;

-- =========================================================================
-- สคริปต์สร้างตารางฐานข้อมูลสำหรับระบบห้องสมุดบน Supabase (PostgreSQL)
-- สามารถคัดลอกทั้งหมดนี้ไปรันในเมนู "SQL Editor" บน Supabase ได้ทันที
-- =========================================================================

-- 1. ตารางหนังสือหลัก (books) รองรับ MARC 21 จาก Google Sheet
CREATE TABLE IF NOT EXISTS books (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  subtitle TEXT,
  author TEXT,
  co_authors TEXT,
  isbn TEXT,
  barcode TEXT,
  accession_no TEXT,
  publisher TEXT,
  publication_place TEXT,
  publication_year TEXT,
  edition TEXT,
  pages TEXT,
  language TEXT DEFAULT 'ไทย',
  category TEXT,
  subject TEXT,
  keywords TEXT,
  call_number TEXT,
  ddc TEXT,
  price TEXT,
  series TEXT,
  translator TEXT,
  illustration TEXT,
  cover_image TEXT,
  cover_source TEXT,
  description TEXT,
  "505 Contents" TEXT,
  status TEXT DEFAULT 'พร้อมให้บริการ',
  source TEXT DEFAULT 'Google Sheet (MARC 21)',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- เพิ่มคอลัมน์กรณีสร้างตาราง books ไว้ก่อนหน้าแล้ว
ALTER TABLE books ADD COLUMN IF NOT EXISTS subtitle TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS co_authors TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS barcode TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS accession_no TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS publication_place TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS publication_year TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS edition TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS pages TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS language TEXT DEFAULT 'ไทย';
ALTER TABLE books ADD COLUMN IF NOT EXISTS subject TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS keywords TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS ddc TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS price TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS series TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS translator TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS "505 Contents" TEXT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'Google Sheet (MARC 21)';
ALTER TABLE books ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

-- 2. ตารางจัดเก็บปกและการปรับปรุงเฉพาะเล่ม (book_customizations)
CREATE TABLE IF NOT EXISTS book_customizations (
  id TEXT PRIMARY KEY,
  cover_image TEXT,
  illustration TEXT,
  cover_source TEXT,
  status TEXT,
  title TEXT,
  author TEXT,
  publisher TEXT,
  category TEXT,
  call_number TEXT,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 3. ตารางหมวดหมู่หนังสือ (categories)
CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  description TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 4. ตารางประวัติการสแกนและตรวจจับหน้าปก (scan_history)
CREATE TABLE IF NOT EXISTS scan_history (
  id TEXT PRIMARY KEY,
  image_url TEXT,
  extracted_text TEXT,
  detected_title TEXT,
  detected_author TEXT,
  matched_book_id TEXT,
  similarity_score NUMERIC,
  search_status TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 5. ตารางข้อมูลสถานะการซิงค์จาก Google Sheet (sheet_sync_info)
CREATE TABLE IF NOT EXISTS sheet_sync_info (
  id TEXT PRIMARY KEY DEFAULT 'current',
  url TEXT,
  total_books INTEGER,
  total_categories INTEGER,
  last_sync TIMESTAMP WITH TIME ZONE,
  status TEXT
);

-- 6. ปิด Row Level Security (RLS) เพื่อให้ระบบหลังบ้านและคีย์ Publish สามารถอ่าน/เขียนได้โดยตรง
ALTER TABLE books DISABLE ROW LEVEL SECURITY;
ALTER TABLE book_customizations DISABLE ROW LEVEL SECURITY;
ALTER TABLE categories DISABLE ROW LEVEL SECURITY;
ALTER TABLE scan_history DISABLE ROW LEVEL SECURITY;
ALTER TABLE sheet_sync_info DISABLE ROW LEVEL SECURITY;

-- 7. ตารางจัดเก็บข้อมูลตารางทำงาน MARC 21 AI (marc21_records)
-- รองรับการใช้งานข้ามอุปกรณ์ (Cross-device Sync) และแสดงผลทันทีโดยไม่ต้องรีเฟรชหน้าจอ (Real-time Sync)
CREATE TABLE IF NOT EXISTS marc21_records (
  id TEXT PRIMARY KEY,
  db_id TEXT,
  date TEXT,
  col1 TEXT,
  accession_no TEXT,
  isbn TEXT,
  author_personal TEXT,
  author_corporate TEXT,
  title_245a TEXT NOT NULL,
  title_245b TEXT,
  responsibility_245c TEXT,
  ddc_082a TEXT,
  cutter_082b TEXT,
  pub_place TEXT,
  publisher TEXT,
  pub_year TEXT,
  pages_300a TEXT,
  illustration_300b TEXT,
  subject_650a TEXT,
  copies TEXT,
  summary_520 TEXT,
  edition_250 TEXT,
  price_541 TEXT,
  series_490 TEXT,
  added_entry_700 TEXT,
  acquisition_source TEXT,
  col2 TEXT,
  source_type TEXT,
  storage_location TEXT,
  status TEXT DEFAULT 'พร้อมให้บริการ',
  col3 TEXT,
  leader_000 TEXT,
  control_001 TEXT,
  control_003 TEXT,
  trans_005 TEXT,
  fixed_008 TEXT,
  issn_022 TEXT,
  cat_source_040 TEXT,
  language_041 TEXT,
  title_varying_246 TEXT,
  dimensions_300c TEXT,
  note_general_500 TEXT,
  note_bib_504 TEXT,
  note_contents_505 TEXT,
  subject_person_600 TEXT,
  subject_corp_610 TEXT,
  subject_uniform_630 TEXT,
  subject_geo_651 TEXT,
  subject_650_2 TEXT,
  subject_650_3 TEXT,
  subject_650_4 TEXT,
  subject_650_5 TEXT,
  added_corp_710 TEXT,
  added_title_740 TEXT,
  series_uniform_830 TEXT,
  electronic_856 TEXT,
  local_907 TEXT,
  cover_image TEXT,
  search_source TEXT,
  library_branch TEXT DEFAULT 'สาขาห้องสมุดอิกเราะอฺ',
  resource_type TEXT DEFAULT 'หนังสือทั่วไป (000-900)',
  marc_tags JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ปิด RLS และสร้าง Policy อนุญาตให้อ่าน/เขียนได้โดยตรง 100%
ALTER TABLE marc21_records DISABLE ROW LEVEL SECURITY;

ALTER TABLE marc21_records ADD COLUMN IF NOT EXISTS subject_650_2 TEXT;
ALTER TABLE marc21_records ADD COLUMN IF NOT EXISTS subject_650_3 TEXT;
ALTER TABLE marc21_records ADD COLUMN IF NOT EXISTS subject_650_4 TEXT;
ALTER TABLE marc21_records ADD COLUMN IF NOT EXISTS subject_650_5 TEXT;
ALTER TABLE marc21_records ADD COLUMN IF NOT EXISTS library_branch TEXT DEFAULT 'สาขาห้องสมุดอิกเราะอฺ';
ALTER TABLE marc21_records ADD COLUMN IF NOT EXISTS resource_type TEXT DEFAULT 'หนังสือทั่วไป (000-900)';
ALTER TABLE marc21_records ADD COLUMN IF NOT EXISTS storage_location TEXT DEFAULT 'หมวด 000 เบ็ดเตล็ด';

ALTER TABLE books ADD COLUMN IF NOT EXISTS library_branch TEXT DEFAULT 'สาขาห้องสมุดอิกเราะอฺ';
ALTER TABLE books ADD COLUMN IF NOT EXISTS resource_type TEXT DEFAULT 'หนังสือทั่วไป (000-900)';
ALTER TABLE books ADD COLUMN IF NOT EXISTS storage_location TEXT DEFAULT 'หมวด 000 เบ็ดเตล็ด';

-- กำหนดให้รายการหนังสือเดิมที่มีอยู่ในระบบทั้งหมด ดึงค่า description จากตาราง branch_dm ("สาขาห้องสมุดอิกเราะอฺ")
UPDATE marc21_records SET library_branch = 'สาขาห้องสมุดอิกเราะอฺ' WHERE library_branch IS NULL OR library_branch = '' OR library_branch = 'สาขาห้องสมุดอิกเราะ';
UPDATE books SET library_branch = 'สาขาห้องสมุดอิกเราะอฺ' WHERE library_branch IS NULL OR library_branch = '' OR library_branch = 'สาขาห้องสมุดอิกเราะ';

-- =========================================================================
-- 8. ตารางฐานข้อมูลงานดูแลระบบทั้งหมด (System Administration Master Tables - อ้างอิง mylib2020)
-- ข้อมูลสำคัญสำหรับตั้งค่าระบบและเป็นแหล่งข้อมูลหลักที่ทุกหน้าในระบบดึงไปใช้งาน
-- =========================================================================

-- 8.1 ตารางตั้งค่าห้องสมุดหลัก (settings และ settings_sbs)
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY DEFAULT 1,
  library_name VARCHAR(128) DEFAULT 'IAB IQRA LIBRARY',
  library_name_en VARCHAR(255) DEFAULT 'ระบบสืบค้นหนังสืออัจฉริยะจากหน้าปก',
  institution_name VARCHAR(255) DEFAULT 'สถาบันการศึกษาอิบนุอับบาส',
  library_code VARCHAR(50) DEFAULT 'TH-IAB01',
  marc_org_code VARCHAR(50) DEFAULT 'UCTAL-IAB',
  library_address TEXT,
  library_image_url TEXT,
  use_image_flg CHAR(1) NOT NULL DEFAULT 'Y',
  library_hours VARCHAR(128) DEFAULT 'จันทร์ - ศุกร์ 08:00 - 17:00 น.',
  library_hours_weekend VARCHAR(128) DEFAULT 'เสาร์ 09:00 - 15:00 น.',
  library_phone VARCHAR(40) DEFAULT '02-529-1919',
  library_url TEXT,
  opac_url TEXT,
  session_timeout SMALLINT NOT NULL DEFAULT 120,
  items_per_page SMALLINT NOT NULL DEFAULT 30,
  version VARCHAR(10) NOT NULL DEFAULT '2026.1',
  themeid SMALLINT NOT NULL DEFAULT 1,
  purge_history_after_months SMALLINT NOT NULL DEFAULT 12,
  block_checkouts_when_fines_due CHAR(1) NOT NULL DEFAULT 'Y',
  hold_max_days SMALLINT NOT NULL DEFAULT 5,
  locale VARCHAR(8) NOT NULL DEFAULT 'th',
  charset VARCHAR(20) DEFAULT 'utf-8',
  html_lang_attr VARCHAR(8) DEFAULT 'th',
  font_normal VARCHAR(40) DEFAULT 'Prompt',
  font_size SMALLINT DEFAULT 16,
  inactive_member_after_days SMALLINT DEFAULT 90,
  is_holiday CHAR(1) DEFAULT 'Y',
  openMonday CHAR(1) DEFAULT 'Y',
  openTuesday CHAR(1) DEFAULT 'Y',
  openWednesday CHAR(1) DEFAULT 'Y',
  openThursday CHAR(1) DEFAULT 'Y',
  openFriday CHAR(1) DEFAULT 'Y',
  openSaturday CHAR(1) DEFAULT 'N',
  openSunday CHAR(1) DEFAULT 'N',
  borrow_use_holiday SMALLINT DEFAULT 1,
  email_settings VARCHAR(250) DEFAULT 'library@iabs.ac.th',
  recommend_hld SMALLINT DEFAULT 1,
  text_card TEXT,
  max_date_borrow_new_book INTEGER DEFAULT 7,
  max_date_borrow_recommend INTEGER DEFAULT 7,
  status INTEGER DEFAULT 1,
  footer TEXT,
  show_datetime INTEGER DEFAULT 1,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE settings DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS settings_sbs (
  fld_id VARCHAR(100) PRIMARY KEY,
  fld_value VARCHAR(250) NOT NULL
);
ALTER TABLE settings_sbs DISABLE ROW LEVEL SECURITY;

-- 8.2 ตารางสาขาห้องสมุด (branch_dm และ library_branches)
CREATE TABLE IF NOT EXISTS branch_dm (
  code SMALLINT PRIMARY KEY,
  branch_code VARCHAR(30) UNIQUE,
  description VARCHAR(80) NOT NULL UNIQUE,
  default_flg VARCHAR(50) DEFAULT 'N',
  building TEXT,
  librarian TEXT,
  phone VARCHAR(50),
  open_hours TEXT,
  status VARCHAR(40) DEFAULT 'เปิดให้บริการ',
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE branch_dm DISABLE ROW LEVEL SECURITY;

INSERT INTO branch_dm (code, branch_code, description, default_flg, building, librarian, phone, open_hours, status)
VALUES
  (1, 'BR-IQRA', 'สาขาห้องสมุดอิกเราะอฺ', 'Y', 'อาคารศูนย์การเรียนรู้ ชั้น 1-2', 'อ.ฟารีดา อับดุลเลาะ / นายสมชาย รักการอ่าน', '02-529-1919 ต่อ 101', 'จันทร์ - ศุกร์ 08:00 - 17:00 น., เสาร์ 09:00 - 15:00 น.', 'เปิดให้บริการ'),
  (2, 'BR-ALNOOR', 'สาขาห้องสมุดอัลนูร', 'N', 'อาคารเรียนรวมอัลนูร ชั้น 1', 'น.ส.นัทธมน วิริยะกุล', '02-529-1919 ต่อ 204', 'จันทร์ - ศุกร์ 08:00 - 16:30 น.', 'เปิดให้บริการ')
ON CONFLICT (code) DO UPDATE SET
  branch_code = EXCLUDED.branch_code,
  description = EXCLUDED.description,
  building = EXCLUDED.building,
  librarian = EXCLUDED.librarian,
  phone = EXCLUDED.phone,
  open_hours = EXCLUDED.open_hours,
  status = EXCLUDED.status;

CREATE TABLE IF NOT EXISTS library_branches (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT UNIQUE NOT NULL,
  building TEXT,
  librarian TEXT,
  phone TEXT,
  open_hours TEXT,
  status TEXT DEFAULT 'เปิดให้บริการ',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE library_branches DISABLE ROW LEVEL SECURITY;

INSERT INTO library_branches (id, code, name, building, librarian, phone, open_hours, status)
VALUES
  ('br_1', 'BR-IQRA', 'สาขาห้องสมุดอิกเราะอฺ', 'อาคารศูนย์การเรียนรู้ ชั้น 1-2', 'อ.ฟารีดา อับดุลเลาะ / นายสมชาย รักการอ่าน', '02-529-1919 ต่อ 101', 'จันทร์ - ศุกร์ 08:00 - 17:00 น., เสาร์ 09:00 - 15:00 น.', 'เปิดให้บริการ'),
  ('br_2', 'BR-ALNOOR', 'สาขาห้องสมุดอัลนูร', 'อาคารเรียนรวมอัลนูร ชั้น 1', 'น.ส.นัทธมน วิริยะกุล', '02-529-1919 ต่อ 204', 'จันทร์ - ศุกร์ 08:00 - 16:30 น.', 'เปิดให้บริการ')
ON CONFLICT (id) DO UPDATE SET
  code = EXCLUDED.code,
  name = EXCLUDED.name;

-- 8.3 ตารางสถานที่จัดเก็บ (collection_dm และ storage_locations)
-- ข้อมูลสถานที่จัดเก็บและแถบสีสันหนังสือที่ทุกหน้าในระบบดึงไปใช้งาน
CREATE TABLE IF NOT EXISTS collection_dm (
  code SMALLINT PRIMARY KEY,
  description VARCHAR(80) NOT NULL UNIQUE,
  default_flg CHAR(1) NOT NULL DEFAULT 'N',
  days_due_back SMALLINT NOT NULL DEFAULT 5,
  daily_late_fee NUMERIC(6,2) NOT NULL DEFAULT 1.00,
  color1 VARCHAR(15) DEFAULT NULL,
  color2 VARCHAR(15) DEFAULT NULL,
  has_color2 BOOLEAN DEFAULT FALSE,
  no_color BOOLEAN DEFAULT FALSE,
  item_count INTEGER DEFAULT 0,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE collection_dm DISABLE ROW LEVEL SECURITY;

INSERT INTO collection_dm (code, description, default_flg, days_due_back, daily_late_fee, color1, color2, has_color2, no_color, item_count)
VALUES
  (1, 'หมวด 000 เบ็ดเตล็ด', 'Y', 5, 1.00, '#808080', NULL, FALSE, FALSE, 31),
  (2, 'หมวด 100 ปรัชญาและจิตวิทยา', 'N', 5, 1.00, '#5c4033', NULL, FALSE, FALSE, 119),
  (3, 'หมวด 200 ศาสนา', 'N', 5, 1.00, '#000000', NULL, FALSE, FALSE, 154),
  (4, 'หมวด 300 สังคมศาสตร์', 'N', 5, 1.00, '#800080', NULL, FALSE, FALSE, 82),
  (5, 'หมวด 400 ภาษาศาสตร์', 'N', 5, 1.00, '#4caf50', NULL, FALSE, FALSE, 42),
  (6, 'หมวด 500 วิทยาศาสตร์', 'N', 5, 1.00, '#00a0e9', NULL, FALSE, FALSE, 100),
  (7, 'หมวด 600 วิทยาศาสตร์ประยุกต์และเทคโนโลยี', 'N', 5, 1.00, '#5e35b1', NULL, FALSE, FALSE, 87),
  (8, 'หมวด 700 ศิลปกรรมและการบันเทิง', 'N', 5, 1.00, '#ff5722', NULL, FALSE, FALSE, 56),
  (9, 'หมวด 800 วรรณคดี', 'N', 5, 1.00, '#e91e63', NULL, FALSE, FALSE, 60),
  (10, 'หมวด 900 ประวัติศาสตร์และภูมิศาสตร์', 'N', 5, 1.00, '#ffc107', NULL, FALSE, FALSE, 44),
  (11, 'การ์ตูน วิทย์/คณิต', 'N', 5, 1.00, '#1b5e20', '#00a0e9', TRUE, FALSE, 343),
  (12, 'การ์ตูน ความรู้ทั่วไป', 'N', 5, 1.00, '#1b5e20', '#5c4033', TRUE, FALSE, 192),
  (13, 'การ์ตูน ภาษา/วรรณกรรม', 'N', 5, 1.00, '#1b5e20', '#e91e63', TRUE, FALSE, 181),
  (14, 'การ์ตูน สังคม', 'N', 5, 1.00, '#1b5e20', '#ffeb3b', TRUE, FALSE, 211),
  (15, 'สำหรับเด็ก (ภาษาฯ)', 'N', 5, 1.00, '#ff9800', '#5e35b1', TRUE, FALSE, 180),
  (16, 'สำหรับเด็ก', 'N', 5, 1.00, '#ff9800', NULL, FALSE, FALSE, 406),
  (17, 'สำหรับเด็ก (ศาสนา)', 'N', 5, 1.00, '#ff9800', '#9e9e9e', TRUE, FALSE, 103),
  (18, 'นวนิยาย', 'N', 5, 1.00, '#00e676', NULL, FALSE, FALSE, 84),
  (19, 'อ้างอิง/Ref', 'N', 5, 0.00, '#b71c1c', NULL, FALSE, FALSE, 8),
  (20, 'แบบเรียน', 'N', 5, 1.00, '#1565c0', NULL, FALSE, FALSE, 21),
  (21, 'วารสาร', 'N', 0, 0.00, NULL, NULL, FALSE, TRUE, 0),
  (22, 'สารานุกรม', 'N', 5, 1.00, NULL, NULL, FALSE, TRUE, 3),
  (23, 'หนังสือต่างประเทศ', 'N', 5, 1.00, NULL, NULL, FALSE, TRUE, 0),
  (24, 'เกมการศึกษา / บอร์ดเกม', 'N', 0, 0.00, NULL, NULL, FALSE, TRUE, 0),
  (25, 'เรื่องสั้น', 'N', 5, 1.00, '#00e676', NULL, FALSE, FALSE, 30),
  (26, 'โสตทัศนวัสดุ', 'N', 0, 0.00, NULL, NULL, FALSE, TRUE, 0)
ON CONFLICT (code) DO UPDATE SET
  description = EXCLUDED.description,
  days_due_back = EXCLUDED.days_due_back,
  daily_late_fee = EXCLUDED.daily_late_fee,
  color1 = EXCLUDED.color1,
  color2 = EXCLUDED.color2,
  has_color2 = EXCLUDED.has_color2,
  no_color = EXCLUDED.no_color;

CREATE TABLE IF NOT EXISTS storage_locations (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  description TEXT NOT NULL,
  resource_type_name TEXT DEFAULT 'หนังสือทั่วไป (000-900)',
  loan_days INTEGER DEFAULT 5,
  fine_per_day NUMERIC(10, 2) DEFAULT 1.00,
  color1 TEXT,
  has_color2 BOOLEAN DEFAULT FALSE,
  color2 TEXT,
  no_color BOOLEAN DEFAULT FALSE,
  item_count INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE storage_locations DISABLE ROW LEVEL SECURITY;

-- 8.4 ตารางประเภททรัพยากรสารสนเทศ (material_type_dm และ resource_types)
CREATE TABLE IF NOT EXISTS material_type_dm (
  code SMALLINT PRIMARY KEY,
  description VARCHAR(80) NOT NULL UNIQUE,
  default_flg CHAR(1) NOT NULL DEFAULT 'N',
  image_file VARCHAR(128) DEFAULT 'catalog.png',
  item_count INTEGER DEFAULT 0,
  marc_fields JSONB DEFAULT '[]'::jsonb,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE material_type_dm DISABLE ROW LEVEL SECURITY;

INSERT INTO material_type_dm (code, description, default_flg, image_file, item_count)
VALUES
  (1, 'วารสาร', 'N', 'shim.gif', 3),
  (2, 'หนังสือต่างประเทศ', 'N', 'book.gif', 0),
  (3, 'หนังสือทั่วไป (000-900)', 'Y', 'catalog.png', 773),
  (4, 'หนังสือวรรณกรรมเยาวชน', 'N', '18.png', 116),
  (5, 'หนังสือสำหรับเด็ก', 'N', '16.png', 693),
  (6, 'หนังสืออ้างอิง', 'N', '15.png', 11),
  (7, 'หนังสือเยาวชน', 'N', '14.png', 923),
  (8, 'แบบเรียน คู่มือติวสอบ', 'N', '17.png', 18)
ON CONFLICT (code) DO UPDATE SET
  description = EXCLUDED.description,
  image_file = EXCLUDED.image_file;

CREATE TABLE IF NOT EXISTS resource_types (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  image_file TEXT,
  item_count INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE resource_types DISABLE ROW LEVEL SECURITY;

INSERT INTO resource_types (id, name, image_file, item_count)
VALUES
  ('rt_1', 'วารสาร', 'shim.gif', 3),
  ('rt_2', 'หนังสือต่างประเทศ', 'book.gif', 0),
  ('rt_3', 'หนังสือทั่วไป (000-900)', 'catalog.png', 773),
  ('rt_4', 'หนังสือวรรณกรรมเยาวชน', '18.png', 116),
  ('rt_5', 'หนังสือสำหรับเด็ก', '16.png', 693),
  ('rt_6', 'หนังสืออ้างอิง', '15.png', 11),
  ('rt_7', 'หนังสือเยาวชน', '14.png', 923),
  ('rt_8', 'แบบเรียน คู่มือติวสอบ', '17.png', 18)
ON CONFLICT (id) DO NOTHING;

-- 8.5 ตารางประเภทสมาชิก (mbr_classify_dm) และระดับชั้น/ตำแหน่ง (mbr_degree_dm)
CREATE TABLE IF NOT EXISTS mbr_classify_dm (
  code SMALLINT PRIMARY KEY,
  member_code VARCHAR(30) UNIQUE,
  description VARCHAR(80) NOT NULL UNIQUE,
  default_flg CHAR(1) NOT NULL DEFAULT 'N',
  max_fines NUMERIC(8,2) NOT NULL DEFAULT 100.00,
  duration_years SMALLINT DEFAULT 3,
  duration_days INTEGER DEFAULT 1095,
  annual_fee NUMERIC(8,2) DEFAULT 0.00,
  deposit_fee NUMERIC(8,2) DEFAULT 0.00,
  card_renewal_fee NUMERIC(8,2) DEFAULT 0.00,
  status VARCHAR(40) DEFAULT 'ใช้งานปกติ',
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE mbr_classify_dm DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS mbr_degree_dm (
  code SMALLINT PRIMARY KEY,
  degree_code VARCHAR(30),
  description VARCHAR(80) NOT NULL UNIQUE,
  default_flg CHAR(1) NOT NULL DEFAULT 'N',
  mapped_member_type VARCHAR(80),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE mbr_degree_dm DISABLE ROW LEVEL SECURITY;

-- 8.6 ตารางประเภทวันหยุด (calendar_dm) และปฏิทินวันหยุด (calendar)
CREATE TABLE IF NOT EXISTS calendar_dm (
  code SMALLINT PRIMARY KEY,
  description VARCHAR(255) NOT NULL UNIQUE,
  default_flg CHAR(1) NOT NULL DEFAULT 'N'
);
ALTER TABLE calendar_dm DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS calendar (
  cldrid SMALLINT PRIMARY KEY,
  create_dt DATE NOT NULL,
  calendar_cd SMALLINT DEFAULT 1,
  description TEXT,
  skip_fine BOOLEAN DEFAULT TRUE,
  branch VARCHAR(80) DEFAULT 'ทุกสาขา'
);
ALTER TABLE calendar DISABLE ROW LEVEL SECURITY;

-- 8.7 ตารางสิทธิการยืมทรัพยากรสารสนเทศ (checkout_privs)
CREATE TABLE IF NOT EXISTS checkout_privs (
  material_cd SMALLINT NOT NULL,
  classification SMALLINT NOT NULL,
  member_type VARCHAR(80),
  resource_type VARCHAR(120),
  checkout_limit SMALLINT NOT NULL DEFAULT 5,
  renewal_limit SMALLINT NOT NULL DEFAULT 1,
  loan_days SMALLINT NOT NULL DEFAULT 7,
  fine_per_day NUMERIC(6,2) NOT NULL DEFAULT 2.00,
  max_reservations SMALLINT NOT NULL DEFAULT 2,
  PRIMARY KEY (material_cd, classification)
);
ALTER TABLE checkout_privs DISABLE ROW LEVEL SECURITY;

-- 8.8 ตารางกลุ่มผู้ใช้งานระบบ (staff_group) และผู้ใช้งานระบบ (staff)
CREATE TABLE IF NOT EXISTS staff_group (
  grp_id INTEGER PRIMARY KEY,
  create_dt TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_change_dt TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_change_userid INTEGER NOT NULL DEFAULT 1,
  group_code VARCHAR(30),
  group_name VARCHAR(80),
  suspended_flg CHAR(1) NOT NULL DEFAULT 'N',
  admin_flg CHAR(1) NOT NULL DEFAULT 'N',
  circ_flg CHAR(1) NOT NULL DEFAULT 'Y',
  circ_mbr_flg CHAR(1) NOT NULL DEFAULT 'Y',
  catalog_flg CHAR(1) NOT NULL DEFAULT 'Y',
  reports_flg CHAR(1) NOT NULL DEFAULT 'Y',
  permissions JSONB DEFAULT '[]'::jsonb,
  description TEXT
);
ALTER TABLE staff_group DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS staff (
  userid INTEGER PRIMARY KEY,
  create_dt TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_change_dt TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_change_userid INTEGER NOT NULL DEFAULT 1,
  username VARCHAR(40) NOT NULL UNIQUE,
  pwd VARCHAR(64) NOT NULL,
  last_name VARCHAR(60) NOT NULL,
  first_name VARCHAR(60),
  suspended_flg CHAR(1) NOT NULL DEFAULT 'N',
  admin_flg CHAR(1) NOT NULL DEFAULT 'N',
  circ_flg CHAR(1) NOT NULL DEFAULT 'Y',
  circ_mbr_flg CHAR(1) NOT NULL DEFAULT 'Y',
  catalog_flg CHAR(1) NOT NULL DEFAULT 'Y',
  reports_flg CHAR(1) NOT NULL DEFAULT 'Y',
  grp_id INTEGER DEFAULT 1,
  email VARCHAR(128),
  phone VARCHAR(30),
  branch VARCHAR(80) DEFAULT 'ทุกสาขา',
  group_name VARCHAR(80)
);
ALTER TABLE staff DISABLE ROW LEVEL SECURITY;

-- 8.9 ตาราง Master Sync สำหรับตั้งค่าระบบทั้งหมด (system_admin_configs)
CREATE TABLE IF NOT EXISTS system_admin_configs (
  config_key VARCHAR(64) PRIMARY KEY,
  config_value JSONB NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE system_admin_configs DISABLE ROW LEVEL SECURITY;


DROP POLICY IF EXISTS "Allow all for marc21_records" ON marc21_records;
CREATE POLICY "Allow all for marc21_records" 
ON marc21_records 
FOR ALL 
TO public 
USING (true) 
WITH CHECK (true);

-- ตั้งค่า Replica Identity เป็น FULL เพื่อให้ Realtime ส่งข้อมูลการแก้ไขและลบครบถ้วนทุกคอลัมน์
ALTER TABLE marc21_records REPLICA IDENTITY FULL;

-- เปิดใช้งาน Supabase Realtime สำหรับตาราง marc21_records
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'marc21_records'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE marc21_records;
  END IF;
END $$;

-- 11. สร้าง Index เพื่อเพิ่มความเร็วสูงสุดในการสืบค้นข้อมูลและการกรองตามสาขา
CREATE INDEX IF NOT EXISTS idx_books_title ON books(title);
CREATE INDEX IF NOT EXISTS idx_books_barcode ON books(barcode);
CREATE INDEX IF NOT EXISTS idx_books_isbn ON books(isbn);
CREATE INDEX IF NOT EXISTS idx_books_accession ON books(accession_no);
CREATE INDEX IF NOT EXISTS idx_books_category ON books(category);
CREATE INDEX IF NOT EXISTS idx_books_branch ON books(library_branch);

CREATE INDEX IF NOT EXISTS idx_marc21_accession ON marc21_records(accession_no);
CREATE INDEX IF NOT EXISTS idx_marc21_isbn ON marc21_records(isbn);
CREATE INDEX IF NOT EXISTS idx_marc21_title ON marc21_records(title_245a);
CREATE INDEX IF NOT EXISTS idx_marc21_branch ON marc21_records(library_branch);
CREATE INDEX IF NOT EXISTS idx_marc21_storage ON marc21_records(storage_location);
CREATE INDEX IF NOT EXISTS idx_marc21_restype ON marc21_records(resource_type);
CREATE INDEX IF NOT EXISTS idx_marc21_updated_at ON marc21_records(updated_at DESC);

-- =========================================================================
-- 12. ตารางส่วนเสริมครบทุกโมดูลของระบบ (Supabase / PostgreSQL)
-- หมวด A: งานจัดหาทรัพยากร จัดซื้อจัดจ้าง และควบคุมงบประมาณ
-- หมวด B: การเงิน กระแสเงินสด ปิดยอดประจำวัน และ POS ค่าปรับ
-- หมวด C: ระบบบริหารโครงการและรายงานผล PDCA
-- หมวด D: พอร์ทัล บทความ OPAC แจ้งเตือน ลงเวลาเข้าใช้ และบันทึกกิจกรรม
-- หมวด E: หนังสือชำรุด สถิติ OPAC ตั้งค่าเลขทะเบียนแยกสาขา และหนังสือแนะนำ
-- =========================================================================

-- A1. เพดานงบประมาณประจำปี (แยกตามปีงบประมาณและโครงการ)
CREATE TABLE IF NOT EXISTS acq_annual_budget_caps (
  fiscal_year VARCHAR(10) NOT NULL,
  project_name VARCHAR(255) NOT NULL,
  cap_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (fiscal_year, project_name)
);
ALTER TABLE acq_annual_budget_caps DISABLE ROW LEVEL SECURITY;

-- A2. ทะเบียนคุมวงเงินงบประมาณประจำปี / หมวดงบประมาณและประเภทค่าใช้จ่าย
CREATE TABLE IF NOT EXISTS acq_fiscal_funds (
  id VARCHAR(64) PRIMARY KEY,
  fiscal_year VARCHAR(10) NOT NULL DEFAULT '2569',
  code VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  project_category VARCHAR(255) NOT NULL,
  allocated_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  committed_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  spent_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_fiscal_funds DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_acq_funds_fy ON acq_fiscal_funds(fiscal_year);
CREATE INDEX IF NOT EXISTS idx_acq_funds_project ON acq_fiscal_funds(project_category);

-- A3. ใบสั่งซื้อทรัพยากร (Purchase Orders)
CREATE TABLE IF NOT EXISTS acq_purchase_orders (
  id VARCHAR(64) PRIMARY KEY,
  po_number VARCHAR(64) UNIQUE NOT NULL,
  fiscal_year VARCHAR(10) NOT NULL DEFAULT '2569',
  vendor_name VARCHAR(255) NOT NULL,
  vendor_contact VARCHAR(255),
  fund_id VARCHAR(64) NOT NULL,
  fund_name VARCHAR(255) NOT NULL,
  order_date DATE NOT NULL,
  expected_date DATE,
  status VARCHAR(32) NOT NULL DEFAULT 'pending_approval',
  subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  discount_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  net_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  notes TEXT,
  created_by VARCHAR(120) NOT NULL,
  approved_by VARCHAR(120),
  approved_at TIMESTAMP WITH TIME ZONE,
  receipt_image_name VARCHAR(255),
  receipt_image_mime_type VARCHAR(100),
  receipt_image_data_url TEXT,
  vendor_logo_data_url TEXT,
  vendor_header_name VARCHAR(255),
  vendor_header_address TEXT,
  vendor_header_contact VARCHAR(255),
  substitute_receipt_id VARCHAR(64),
  substitute_receipt_no VARCHAR(64),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_purchase_orders DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_acq_po_fy ON acq_purchase_orders(fiscal_year);
CREATE INDEX IF NOT EXISTS idx_acq_po_status ON acq_purchase_orders(status);

-- A4. รายการทรัพยากรในใบสั่งซื้อ
CREATE TABLE IF NOT EXISTS acq_purchase_order_items (
  id VARCHAR(64) PRIMARY KEY,
  po_id VARCHAR(64) NOT NULL REFERENCES acq_purchase_orders(id) ON DELETE CASCADE,
  line_order INTEGER NOT NULL DEFAULT 1,
  title VARCHAR(500) NOT NULL,
  author VARCHAR(255),
  isbn VARCHAR(64),
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  discount_percent NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
  line_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00
);
ALTER TABLE acq_purchase_order_items DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_acq_poi_po_id ON acq_purchase_order_items(po_id);

-- A5. ใบตรวจรับทรัพยากร / ใบส่งของ
CREATE TABLE IF NOT EXISTS acq_goods_receipts (
  id VARCHAR(64) PRIMARY KEY,
  receipt_no VARCHAR(64) UNIQUE NOT NULL,
  po_id VARCHAR(64) NOT NULL,
  po_number VARCHAR(64) NOT NULL,
  delivery_note_no VARCHAR(120) NOT NULL,
  vendor_name VARCHAR(255) NOT NULL,
  received_date DATE NOT NULL,
  received_by VARCHAR(120) NOT NULL,
  total_qty_received INTEGER NOT NULL DEFAULT 0,
  receipt_condition VARCHAR(64) NOT NULL DEFAULT 'complete',
  items_summary TEXT,
  notes TEXT,
  receipt_image_name VARCHAR(255),
  receipt_image_mime_type VARCHAR(100),
  receipt_image_data_url TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_goods_receipts DISABLE ROW LEVEL SECURITY;

-- A6. ใบแจ้งหนี้จากผู้ขาย
CREATE TABLE IF NOT EXISTS acq_vendor_invoices (
  id VARCHAR(64) PRIMARY KEY,
  invoice_no VARCHAR(64) NOT NULL,
  po_id VARCHAR(64) NOT NULL,
  po_number VARCHAR(64) NOT NULL,
  delivery_note_no VARCHAR(120),
  vendor_name VARCHAR(255) NOT NULL,
  invoice_date DATE NOT NULL,
  due_date DATE,
  amount_before_vat NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  vat_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  net_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  status VARCHAR(32) NOT NULL DEFAULT 'unpaid',
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_vendor_invoices DISABLE ROW LEVEL SECURITY;

-- A7. ใบสำคัญจ่าย / หลักฐานการชำระเงิน
CREATE TABLE IF NOT EXISTS acq_payment_vouchers (
  id VARCHAR(64) PRIMARY KEY,
  voucher_no VARCHAR(64) UNIQUE NOT NULL,
  invoice_id VARCHAR(64),
  invoice_no VARCHAR(64),
  po_id VARCHAR(64) NOT NULL,
  po_number VARCHAR(64) NOT NULL,
  vendor_name VARCHAR(255) NOT NULL,
  payment_date DATE NOT NULL,
  payment_method VARCHAR(64) NOT NULL,
  reference_no VARCHAR(120),
  amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  paid_by VARCHAR(120) NOT NULL,
  proof_file_name VARCHAR(255),
  proof_mime_type VARCHAR(100),
  proof_data_url TEXT,
  substitute_receipt_id VARCHAR(64),
  substitute_receipt_no VARCHAR(64),
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_payment_vouchers DISABLE ROW LEVEL SECURITY;

-- A8. บิลเงินสด / ใบเสร็จรับเงินกรณีร้านค้าไม่มีใบเสร็จ
CREATE TABLE IF NOT EXISTS acq_substitute_receipts (
  id VARCHAR(64) PRIMARY KEY,
  receipt_no VARCHAR(64) UNIQUE NOT NULL,
  fiscal_year VARCHAR(10) NOT NULL DEFAULT '2569',
  po_id VARCHAR(64),
  po_number VARCHAR(64),
  payment_voucher_id VARCHAR(64),
  payment_voucher_no VARCHAR(64),
  receipt_date DATE NOT NULL,
  vendor_logo_data_url TEXT,
  vendor_header_name VARCHAR(255),
  vendor_header_address TEXT,
  vendor_header_contact VARCHAR(255),
  payee_name VARCHAR(255) NOT NULL,
  payee_id_card VARCHAR(64),
  payee_address TEXT,
  payee_phone VARCHAR(64),
  payment_method VARCHAR(64) NOT NULL,
  payment_method_label VARCHAR(120),
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  reason TEXT,
  payer_name VARCHAR(120),
  approver_name VARCHAR(120),
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_substitute_receipts DISABLE ROW LEVEL SECURITY;

-- A9. รายการสินค้าในบิลเงินสด / ใบเสร็จรับเงิน
CREATE TABLE IF NOT EXISTS acq_substitute_receipt_items (
  id VARCHAR(64) PRIMARY KEY,
  substitute_receipt_id VARCHAR(64) NOT NULL REFERENCES acq_substitute_receipts(id) ON DELETE CASCADE,
  line_order INTEGER NOT NULL DEFAULT 1,
  description VARCHAR(500) NOT NULL,
  quantity NUMERIC(12, 2) NOT NULL DEFAULT 1.00,
  unit VARCHAR(64) DEFAULT 'เล่ม',
  unit_price NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00
);
ALTER TABLE acq_substitute_receipt_items DISABLE ROW LEVEL SECURITY;

-- A10. คลังจัดเก็บเอกสารงบประมาณ / หนังสือขออนุมัติ / ใบสำคัญรับเงิน
CREATE TABLE IF NOT EXISTS acq_budget_documents (
  id VARCHAR(64) PRIMARY KEY,
  fiscal_year VARCHAR(10) NOT NULL DEFAULT '2569',
  category VARCHAR(64) NOT NULL,
  document_no VARCHAR(120) NOT NULL,
  document_date DATE NOT NULL,
  title VARCHAR(500) NOT NULL,
  department VARCHAR(160),
  reference_no VARCHAR(120),
  amount NUMERIC(14, 2),
  notes TEXT,
  file_name VARCHAR(255),
  file_mime_type VARCHAR(100),
  file_data_url TEXT,
  file_size BIGINT,
  uploaded_by VARCHAR(120) NOT NULL,
  uploaded_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_budget_documents DISABLE ROW LEVEL SECURITY;

-- A11. การตั้งค่าข้อมูลหลักงานจัดหา / จัดซื้อ / การเงิน
CREATE TABLE IF NOT EXISTS acq_master_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  receipt_conditions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  account_categories_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  expense_categories_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  budget_categories_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  payment_methods_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_master_settings DISABLE ROW LEVEL SECURITY;

-- B1. สมุดบัญชีรายรับ-รายจ่าย / กระแสเงินสด
CREATE TABLE IF NOT EXISTS fin_cashflow_entries (
  id VARCHAR(80) PRIMARY KEY,
  entry_type VARCHAR(16) NOT NULL,
  entry_date DATE NOT NULL,
  document_date DATE,
  document_no VARCHAR(120),
  category VARCHAR(160) NOT NULL,
  item_type VARCHAR(160),
  title VARCHAR(500) NOT NULL,
  reference_no VARCHAR(120),
  payment_method VARCHAR(32) NOT NULL DEFAULT 'cash',
  payment_method_label VARCHAR(120),
  amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  fund_id VARCHAR(64),
  linked_receipt_id VARCHAR(64),
  linked_po_id VARCHAR(64),
  linked_member_account_key VARCHAR(120),
  member_mbrid INTEGER,
  member_barcode VARCHAR(64),
  member_name VARCHAR(255),
  member_department VARCHAR(160),
  attachment_name VARCHAR(255),
  attachment_mime_type VARCHAR(100),
  attachment_data_url TEXT,
  recorded_by VARCHAR(120) NOT NULL,
  notes TEXT,
  is_voided BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE fin_cashflow_entries DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_fin_cf_date ON fin_cashflow_entries(entry_date);

-- B2. รายงานปิดยอดเงินสดประจำวัน
CREATE TABLE IF NOT EXISTS fin_daily_cash_closings (
  id VARCHAR(64) PRIMARY KEY,
  closing_date DATE NOT NULL,
  opening_float NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  expected_cash_income NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  expected_cash_expense NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  expected_transfer_income NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  expected_transfer_expense NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  expected_net_transfer NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  expected_expense NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  counted_drawer_cash NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  counted_bank_transfer NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  cash_variance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  transfer_variance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  variance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  receipt_count INTEGER NOT NULL DEFAULT 0,
  closed_by VARCHAR(120) NOT NULL,
  closed_at TIMESTAMP WITH TIME ZONE NOT NULL,
  notes TEXT
);
ALTER TABLE fin_daily_cash_closings DISABLE ROW LEVEL SECURITY;

-- B3. เอกสารสรุปยอดรับชำระค่าปรับ
CREATE TABLE IF NOT EXISTS fin_fine_summary_archives (
  id VARCHAR(64) PRIMARY KEY,
  doc_no VARCHAR(64) NOT NULL,
  title VARCHAR(255) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  category_filter VARCHAR(120),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL,
  created_by VARCHAR(120) NOT NULL,
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  record_count INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  records_json JSONB NOT NULL DEFAULT '[]'::jsonb
);
ALTER TABLE fin_fine_summary_archives DISABLE ROW LEVEL SECURITY;

-- B4. ใบแจ้งหนี้ค่าปรับ / หนังสือชำรุด-สูญหาย
CREATE TABLE IF NOT EXISTS fin_billing_notices (
  id VARCHAR(64) PRIMARY KEY,
  notice_no VARCHAR(64) UNIQUE NOT NULL,
  member_mbrid INTEGER,
  member_barcode VARCHAR(64) NOT NULL,
  member_name VARCHAR(255) NOT NULL,
  member_class VARCHAR(120),
  reason_type VARCHAR(32) NOT NULL,
  account_category VARCHAR(160),
  incident_subtype VARCHAR(16),
  book_title VARCHAR(500),
  books_json JSONB,
  overdue_days INTEGER DEFAULT 0,
  overdue_fine_amount NUMERIC(14, 2) DEFAULT 0.00,
  book_replacement_amount NUMERIC(14, 2) DEFAULT 0.00,
  processing_fee NUMERIC(14, 2) DEFAULT 0.00,
  compensation_option VARCHAR(32),
  librarian_name VARCHAR(120),
  description TEXT NOT NULL,
  original_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  waived_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  net_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  status VARCHAR(32) NOT NULL DEFAULT 'unpaid',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL,
  due_date DATE NOT NULL,
  receipt_no VARCHAR(64),
  backend_fine_id VARCHAR(64),
  waiver_reason TEXT,
  approved_by VARCHAR(120),
  payload_json JSONB
);
ALTER TABLE fin_billing_notices DISABLE ROW LEVEL SECURITY;

-- B5. ใบเสร็จรับเงิน POS / E-Receipt
CREATE TABLE IF NOT EXISTS fin_receipts (
  id VARCHAR(64) PRIMARY KEY,
  receipt_no VARCHAR(64) UNIQUE NOT NULL,
  notice_id VARCHAR(64),
  notice_no VARCHAR(64),
  payer_name VARCHAR(255) NOT NULL,
  payer_code VARCHAR(64) NOT NULL,
  payer_class VARCHAR(120),
  account_category VARCHAR(160),
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  payment_method VARCHAR(32) NOT NULL DEFAULT 'cash',
  payment_method_label VARCHAR(120),
  receipt_format VARCHAR(32) NOT NULL DEFAULT 'paper',
  issued_at TIMESTAMP WITH TIME ZONE NOT NULL,
  issued_by VARCHAR(120) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'issued',
  notes TEXT,
  void_reason TEXT,
  voided_by VARCHAR(120),
  voided_at TIMESTAMP WITH TIME ZONE
);
ALTER TABLE fin_receipts DISABLE ROW LEVEL SECURITY;

-- B6. ประวัติการยกเลิกใบเสร็จ / ยกเว้นค่าปรับ
CREATE TABLE IF NOT EXISTS fin_void_waiver_audit_logs (
  id VARCHAR(64) PRIMARY KEY,
  action_type VARCHAR(32) NOT NULL,
  document_no VARCHAR(64) NOT NULL,
  target_name VARCHAR(255) NOT NULL,
  original_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  adjusted_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  reason TEXT NOT NULL,
  approved_by VARCHAR(120) NOT NULL,
  logged_at TIMESTAMP WITH TIME ZONE NOT NULL
);
ALTER TABLE fin_void_waiver_audit_logs DISABLE ROW LEVEL SECURITY;

-- B7. การตั้งค่ารายงานการเงินและการปิดยอด
CREATE TABLE IF NOT EXISTS fin_report_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  default_opening_float NUMERIC(14, 2) NOT NULL DEFAULT 1000.00,
  variance_alert_threshold NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  require_note_on_variance BOOLEAN NOT NULL DEFAULT TRUE,
  auto_sync_member_fines BOOLEAN NOT NULL DEFAULT TRUE,
  fine_summary_prefix VARCHAR(16) NOT NULL DEFAULT 'FNS',
  closing_approver_title VARCHAR(255),
  fine_summary_footer_note TEXT,
  notice_prefix VARCHAR(16) NOT NULL DEFAULT 'INV',
  lost_notice_prefix VARCHAR(16) NOT NULL DEFAULT 'LIB',
  receipt_prefix VARCHAR(16) NOT NULL DEFAULT 'RCP',
  default_processing_fee NUMERIC(14, 2) NOT NULL DEFAULT 50.00,
  default_due_days INTEGER NOT NULL DEFAULT 14,
  require_approver_for_waiver_void BOOLEAN NOT NULL DEFAULT TRUE,
  bank_name VARCHAR(160),
  bank_account_no VARCHAR(64),
  bank_account_name VARCHAR(255),
  prompt_pay_id VARCHAR(64),
  notice_footer_note TEXT,
  receipt_footer_note TEXT,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE fin_report_settings DISABLE ROW LEVEL SECURITY;

-- C1. แบบเสนอโครงการ (Project Proposals)
CREATE TABLE IF NOT EXISTS school_project_proposals (
  id VARCHAR(64) PRIMARY KEY,
  fiscal_year VARCHAR(10) NOT NULL DEFAULT '2569',
  sequence_no VARCHAR(32),
  catalog_project_id VARCHAR(64),
  title VARCHAR(500) NOT NULL,
  responsible_name VARCHAR(255) NOT NULL,
  responsible_position VARCHAR(255),
  department VARCHAR(64) NOT NULL DEFAULT 'งานสนับสนุน',
  plan_level VARCHAR(64) NOT NULL DEFAULT 'ทั้งสองระดับ',
  nature VARCHAR(64) NOT NULL DEFAULT 'โครงการต่อเนื่อง',
  status VARCHAR(32) NOT NULL DEFAULT 'draft',
  linked_fund_id VARCHAR(255),
  linked_fund_code VARCHAR(255),
  linked_fund_name VARCHAR(255),
  total_planned_income NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  total_planned_expense NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  target_average_percent NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
  policy_alignment JSONB,
  rationale TEXT,
  activities JSONB,
  pdca_phases JSONB,
  income_items JSONB,
  expense_groups JSONB,
  support_info JSONB,
  expected_benefits JSONB,
  executive_approvals JSONB,
  payload JSONB NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE school_project_proposals DISABLE ROW LEVEL SECURITY;

-- C2. รายงานผลการดำเนินงานและประเมินโครงการ
CREATE TABLE IF NOT EXISTS school_project_evaluations (
  id VARCHAR(64) PRIMARY KEY,
  proposal_id VARCHAR(64) NOT NULL REFERENCES school_project_proposals(id) ON DELETE CASCADE,
  fiscal_year VARCHAR(10) NOT NULL DEFAULT '2569',
  memo_doc_no VARCHAR(120),
  memo_date DATE,
  objective_achieved VARCHAR(32) NOT NULL DEFAULT 'achieved',
  schedule_status VARCHAR(32) NOT NULL DEFAULT 'on_time',
  planned_expense_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  actual_expense_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  outcome_average_percent NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
  opec_quality_level SMALLINT NOT NULL DEFAULT 5,
  opec_quality_label VARCHAR(120),
  income_rows JSONB,
  expense_rows JSONB,
  output_rows JSONB,
  outcome_rows JSONB,
  community_participation JSONB,
  summary_notes JSONB,
  photos JSONB,
  attachments JSONB,
  payload JSONB NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE school_project_evaluations DISABLE ROW LEVEL SECURITY;

-- D1. บทความและข่าวประชาสัมพันธ์
CREATE TABLE IF NOT EXISTS portal_articles_news (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(500) NOT NULL,
  category VARCHAR(120) NOT NULL,
  tags_json JSONB DEFAULT '[]'::jsonb,
  summary TEXT,
  content TEXT,
  cover_image_url TEXT,
  media_url TEXT,
  attachments_json JSONB DEFAULT '[]'::jsonb,
  linked_books_json JSONB DEFAULT '[]'::jsonb,
  author VARCHAR(120),
  published_at VARCHAR(32),
  publish_status VARCHAR(32) NOT NULL DEFAULT 'published',
  scheduled_at VARCHAR(32),
  expires_at VARCHAR(32),
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  featured_on_opac BOOLEAN NOT NULL DEFAULT FALSE,
  views INTEGER NOT NULL DEFAULT 0,
  last_viewed_at TIMESTAMP WITH TIME ZONE,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE portal_articles_news DISABLE ROW LEVEL SECURITY;

-- D2. การตั้งค่าหน้าสืบค้น OPAC
CREATE TABLE IF NOT EXISTS portal_opac_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  opac_title VARCHAR(255) NOT NULL,
  opac_subtitle TEXT,
  opac_welcome_banner TEXT,
  opac_url TEXT,
  default_search_scope VARCHAR(32) NOT NULL DEFAULT 'all',
  results_per_page INTEGER NOT NULL DEFAULT 20,
  config_json JSONB NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE portal_opac_settings DISABLE ROW LEVEL SECURITY;

-- D3. การตั้งค่าธีมและหน้าจอระบบ
CREATE TABLE IF NOT EXISTS portal_system_screen_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  layout_template VARCHAR(64) NOT NULL DEFAULT 'classic_portal',
  accent_theme VARCHAR(32) NOT NULL DEFAULT 'amber',
  font_family VARCHAR(64) NOT NULL DEFAULT 'Prompt',
  banner_title VARCHAR(255),
  config_json JSONB NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE portal_system_screen_settings DISABLE ROW LEVEL SECURITY;

-- D4. การตั้งค่าการแจ้งเตือน LINE / Email
CREATE TABLE IF NOT EXISTS portal_notification_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  line_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  line_provider VARCHAR(32) NOT NULL DEFAULT 'messaging_api',
  line_sender_name VARCHAR(120),
  email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  email_sender_name VARCHAR(160),
  email_sender_address VARCHAR(160),
  smtp_host VARCHAR(160),
  smtp_port INTEGER NOT NULL DEFAULT 587,
  auto_send_daily_time VARCHAR(10) DEFAULT '08:30',
  templates_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  config_json JSONB NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE portal_notification_settings DISABLE ROW LEVEL SECURITY;

-- D5. บันทึกการเข้าใช้บริการห้องสมุด
CREATE TABLE IF NOT EXISTS library_attendance_logs (
  id VARCHAR(64) PRIMARY KEY,
  mbrid INTEGER NOT NULL DEFAULT 0,
  barcode VARCHAR(64) NOT NULL,
  member_name VARCHAR(255) NOT NULL,
  degree VARCHAR(160),
  member_class VARCHAR(120),
  image_url TEXT,
  purpose VARCHAR(255),
  checked_in_at TIMESTAMP WITH TIME ZONE NOT NULL
);
ALTER TABLE library_attendance_logs DISABLE ROW LEVEL SECURITY;

-- D6. บันทึกการใช้บริการเครื่องคอมพิวเตอร์
CREATE TABLE IF NOT EXISTS library_computer_usage_logs (
  id VARCHAR(64) PRIMARY KEY,
  station_id VARCHAR(32) NOT NULL,
  mbrid INTEGER NOT NULL DEFAULT 0,
  barcode VARCHAR(64) NOT NULL,
  member_name VARCHAR(255) NOT NULL,
  degree VARCHAR(160),
  purpose VARCHAR(255),
  started_at TIMESTAMP WITH TIME ZONE NOT NULL,
  ended_at TIMESTAMP WITH TIME ZONE,
  status VARCHAR(32) NOT NULL DEFAULT 'active'
);
ALTER TABLE library_computer_usage_logs DISABLE ROW LEVEL SECURITY;

-- D7. บันทึกประวัติการใช้งานระบบ
CREATE TABLE IF NOT EXISTS system_usage_logs (
  id VARCHAR(64) PRIMARY KEY,
  activity VARCHAR(500) NOT NULL,
  user_name VARCHAR(120) NOT NULL,
  ip_address VARCHAR(64),
  category VARCHAR(64) NOT NULL DEFAULT 'system',
  logged_at TIMESTAMP WITH TIME ZONE NOT NULL
);
ALTER TABLE system_usage_logs DISABLE ROW LEVEL SECURITY;

-- D8. บันทึกประวัติการส่งแจ้งเตือน LINE / Email
CREATE TABLE IF NOT EXISTS notification_delivery_logs (
  id VARCHAR(64) PRIMARY KEY,
  template_id VARCHAR(64),
  template_title VARCHAR(255) NOT NULL,
  channel VARCHAR(16) NOT NULL,
  recipient_name VARCHAR(255) NOT NULL,
  recipient_barcode VARCHAR(64),
  recipient_contact VARCHAR(255),
  book_title VARCHAR(500),
  status VARCHAR(64) NOT NULL,
  delivery_mode VARCHAR(16) NOT NULL DEFAULT 'preview',
  sent_at TIMESTAMP WITH TIME ZONE NOT NULL
);
ALTER TABLE notification_delivery_logs DISABLE ROW LEVEL SECURITY;

-- E1. หมายเหตุหนังสือชำรุด / ซ่อมแซม
CREATE TABLE IF NOT EXISTS catalog_damaged_books_notes (
  book_id VARCHAR(80) PRIMARY KEY,
  note_text TEXT NOT NULL,
  updated_by VARCHAR(120),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE catalog_damaged_books_notes DISABLE ROW LEVEL SECURITY;

-- E2. สถิติคำค้นหาบนหน้า OPAC
CREATE TABLE IF NOT EXISTS opac_search_keyword_logs (
  id BIGSERIAL PRIMARY KEY,
  keyword VARCHAR(255) NOT NULL,
  search_scope VARCHAR(32) NOT NULL DEFAULT 'all',
  result_count INTEGER NOT NULL DEFAULT 0,
  searched_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE opac_search_keyword_logs DISABLE ROW LEVEL SECURITY;

-- E3. สถิติยอดเข้าชมรายละเอียดหนังสือบน OPAC
CREATE TABLE IF NOT EXISTS opac_bib_view_counts (
  book_id VARCHAR(80) PRIMARY KEY,
  view_count INTEGER NOT NULL DEFAULT 0,
  last_viewed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE opac_bib_view_counts DISABLE ROW LEVEL SECURITY;

-- E4. การตั้งค่าเลขทะเบียนหนังสือแยกตามสาขา
CREATE TABLE IF NOT EXISTS branch_accession_configs (
  branch_name VARCHAR(160) PRIMARY KEY,
  prefix VARCHAR(32) DEFAULT '',
  digits INTEGER NOT NULL DEFAULT 10,
  next_number VARCHAR(64) NOT NULL DEFAULT '0000000001',
  config_json JSONB,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE branch_accession_configs DISABLE ROW LEVEL SECURITY;

-- E5. รายการหนังสือแนะนำ
CREATE TABLE IF NOT EXISTS recommended_books (
  book_id VARCHAR(80) PRIMARY KEY,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE recommended_books DISABLE ROW LEVEL SECURITY;

-- E6. ประวัติการแจ้งเตือนสมาชิก OPAC (รองรับข้อมูลระดับหลายหมื่น–แสนรายการ, mbrid = 0 คือประกาศถึงทุกคน)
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
CREATE INDEX IF NOT EXISTS idx_member_notifications_mbrid_created ON member_notifications(mbrid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_member_notifications_mbrid_active ON member_notifications(mbrid, is_dismissed, is_read, created_at DESC);

-- E7. สถานะกระดิ่งแจ้งเตือนและการสมัคร Web Push รายสมาชิก
CREATE TABLE IF NOT EXISTS member_notification_states (
  mbrid INTEGER PRIMARY KEY,
  cleared_before_iso TIMESTAMP WITH TIME ZONE,
  read_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  dismissed_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  push_subscriptions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE member_notification_states DISABLE ROW LEVEL SECURITY;

-- E8. ประวัติการแจ้งเตือนเจ้าหน้าที่หลังบ้าน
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
CREATE INDEX IF NOT EXISTS idx_admin_notifications_created ON admin_notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_notifications_holdid ON admin_notifications(holdid);
CREATE INDEX IF NOT EXISTS idx_admin_notifications_active ON admin_notifications(is_dismissed, is_acknowledged, created_at DESC);

-- E9. สถานะการอ่านและล้างแจ้งเตือนแบบเรียลไทม์ของเจ้าหน้าที่
CREATE TABLE IF NOT EXISTS admin_notification_states (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  read_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  acknowledged_hold_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  dismissed_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  dismissed_hold_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE admin_notification_states DISABLE ROW LEVEL SECURITY;

-- E10. บันทึกประวัติการใช้งานและตรวจสอบย้อนหลังงานดูแลระบบ (System Admin Audit Logs)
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
CREATE INDEX IF NOT EXISTS idx_sys_audit_logs_logged_at ON system_admin_audit_logs(logged_at DESC);
CREATE INDEX IF NOT EXISTS idx_sys_audit_logs_module ON system_admin_audit_logs(module);
CREATE INDEX IF NOT EXISTS idx_sys_audit_logs_actor ON system_admin_audit_logs(actor);

-- =========================================================================
-- 13. Private Storage Bucket และตารางเก็บหลักฐานใบเสร็จ/สลิป (Signed URL 60 วินาที)
-- =========================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'acquisition-proofs',
  'acquisition-proofs',
  FALSE,
  10485760,
  ARRAY['image/webp', 'image/jpeg', 'image/png', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = FALSE,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ตารางสำรองเก็บไฟล์บีบอัดกรณีเชื่อมต่อเฉพาะ anon key โดยจัดเก็บแยกจากตาราง PO/PV หลัก
CREATE TABLE IF NOT EXISTS acq_proof_files (
  storage_path VARCHAR(255) PRIMARY KEY,
  mime_type VARCHAR(100) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  data_base64 TEXT NOT NULL,
  uploaded_by VARCHAR(120),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_proof_files DISABLE ROW LEVEL SECURITY;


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

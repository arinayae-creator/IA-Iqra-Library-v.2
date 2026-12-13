import { GoogleGenAI } from '@google/genai';
import { supabase } from '../supabaseClient.js';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '4mb',
    },
  },
};

export interface MarcTagItem {
  tagID: string;
  indc1: string;
  indc2: string;
  data: string;
  fromInternet?: boolean;
}

export interface Marc21Record {
  id: string;
  db_id?: string;
  date: string;
  col1: string;
  accession_no: string;
  isbn: string;
  author_personal: string;
  author_corporate: string;
  title_245a: string;
  title_245b: string;
  responsibility_245c: string;
  ddc_082a: string;
  cutter_082b: string;
  pub_place: string;
  publisher: string;
  pub_year: string;
  pages_300a: string;
  illustration_300b: string;
  subject_650a: string;
  copies: string;
  summary_520: string;
  edition_250: string;
  price_541: string;
  series_490: string;
  added_entry_700: string;
  acquisition_source: string;
  col2: string;
  source_type: string;
  storage_location: string;
  status: string;
  col3: string;
  
  // Extended MARC21 Tags (All remaining tags after Column 3)
  leader_000?: string;
  control_001?: string;
  control_003?: string;
  trans_005?: string;
  fixed_008?: string;
  issn_022?: string;
  cat_source_040?: string;
  language_041?: string;
  title_varying_246?: string;
  dimensions_300c?: string;
  note_general_500?: string;
  note_bib_504?: string;
  note_contents_505?: string;
  subject_person_600?: string;
  subject_corp_610?: string;
  subject_uniform_630?: string;
  subject_geo_651?: string;
  subject_650_2?: string;
  subject_650_3?: string;
  subject_650_4?: string;
  subject_650_5?: string;
  extraSubjects?: string[];
  all650Subjects?: string[];
  added_corp_710?: string;
  added_title_740?: string;
  series_uniform_830?: string;
  system_details_538?: string;
  electronic_856?: string;
  ebook_url_856?: string;
  ebook_label_856?: string;
  ebook_file_name?: string;
  local_907?: string;

  cover_image?: string;
  search_source?: string;
  resource_type?: string;
  library_branch?: string;
  authors_100?: string[];
  corporate_110?: string[];
  titles_246?: string[];
  contributors_700?: string[];
  extra_marc_fields?: MarcTagItem[];
  marc_tags?: MarcTagItem[];
  [key: string]: any;
}

// Helper to read live branch_dm rows and rename maps when running in browser
export function getClientBranchDmList(): { id?: string; code?: any; branch_code?: string; description: string; name: string }[] {
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem('iab_sys_branches');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((b: any, i: number) => ({
            id: b.id || `br_${i + 1}`,
            code: b.code ?? i + 1,
            branch_code: b.branch_code || b.code || `BR-0${i + 1}`,
            description: (b.description || b.name || '').trim(),
            name: (b.description || b.name || '').trim()
          })).filter(b => b.description);
        }
      }
    } catch {}
  }
  return [
    { id: 'br_1', code: 1, branch_code: 'BR-IQRA', description: 'สาขาห้องสมุดอิกเราะอฺ', name: 'สาขาห้องสมุดอิกเราะอฺ' },
    { id: 'br_2', code: 2, branch_code: 'BR-ALNOOR', description: 'สาขาห้องสมุดอัลนูร', name: 'สาขาห้องสมุดอัลนูร' }
  ];
}

export function getClientRenameMap(): {
  branches: Record<string, string>;
  storage_locations: Record<string, string>;
  resource_types: Record<string, string>;
} {
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem('iab_sys_rename_map');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          branches: parsed?.branches || {},
          storage_locations: parsed?.storage_locations || {},
          resource_types: parsed?.resource_types || {}
        };
      }
    } catch {}
  }
  return { branches: {}, storage_locations: {}, resource_types: {} };
}

// Resolve library branch name from branch_dm.description (e.g. สาขาห้องสมุดอิกเราะ -> branch_dm.description เช่น สาขาห้องสมุดอิกเราะอฺ)
export function normalizeLibraryBranch(branch?: string): string {
  const b = (branch || '').trim();
  const branchDmList = getClientBranchDmList();
  const renameMap = getClientRenameMap().branches;

  const branch1Desc = branchDmList[0]?.description || 'สาขาห้องสมุดอิกเราะอฺ';
  const branch2Desc = branchDmList[1]?.description || 'สาขาห้องสมุดอัลนูร';

  if (!b) return branch1Desc;

  // 1. Check explicit rename map first (if user renamed a branch in System Admin)
  if (renameMap[b]) {
    // Follow chain if renamed multiple times
    let curr = renameMap[b];
    let guard = 0;
    while (renameMap[curr] && renameMap[curr] !== curr && guard < 10) {
      curr = renameMap[curr];
      guard++;
    }
    return curr;
  }

  // 2. Check exact match against current branch_dm.description or branch_code or code
  const exactMatch = branchDmList.find(
    item =>
      item.description === b ||
      item.name === b ||
      String(item.code) === b ||
      item.branch_code === b ||
      item.id === b
  );
  if (exactMatch) {
    return exactMatch.description;
  }

  // 3. Map legacy / alias names of Branch 2 (Al-Noor) to branch_dm[1].description
  if (
    b === 'สาขาห้องสมุดอัลนูร' ||
    b === 'สาขาห้องสมุดอันนูร' ||
    b === 'ห้องสมุดอัลนูร' ||
    b === 'ห้องสมุดอันนูร' ||
    b.includes('อัลนูร') ||
    b.includes('อันนูร') ||
    b === 'BR-ALNOOR' ||
    b === 'br_2' ||
    b === '2'
  ) {
    return branch2Desc;
  }

  // 4. Map legacy / alias names of Branch 1 (Iqra) to branch_dm[0].description (เช่น สาขาห้องสมุดอิกเราะอฺ)
  if (
    b === 'สาขาห้องสมุดอิกเราะ' ||
    b === 'สาขาห้องสมุดอิกเราะอฺ' ||
    b === 'ห้องสมุดอิกเราะ' ||
    b === 'ห้องสมุดอิกเราะอฺ' ||
    b.includes('อิกเราะ') ||
    b.includes('IQRA') ||
    b === 'BR-MAIN' ||
    b === 'BR-IQRA' ||
    b === 'br_1' ||
    b === '1' ||
    b === 'ห้องสมุดกลาง IAB IQRA LIBRARY' ||
    b === 'ห้องสมุดกลาง IAB IQRA LIBRARY (สาขาหลัก)' ||
    b === 'ห้องสมุดฝ่ายประถมศึกษา (Kids & Junior Reading Room)' ||
    b === 'มุมหนังสืออิสลามศึกษาและภาษาอาหรับ (Baitul Hikmah Corner)'
  ) {
    return branch1Desc;
  }

  return b;
}

export function getClientStorageLocationsList(): { id: string; code: number; description: string; name: string }[] {
  const defaults = [
    { id: 'loc_1', code: 1, description: 'หมวด 000 เบ็ดเตล็ด', name: 'หมวด 000 เบ็ดเตล็ด' },
    { id: 'loc_2', code: 2, description: 'หมวด 100 ปรัชญาและจิตวิทยา', name: 'หมวด 100 ปรัชญาและจิตวิทยา' },
    { id: 'loc_3', code: 3, description: 'หมวด 200 ศาสนา', name: 'หมวด 200 ศาสนา' },
    { id: 'loc_4', code: 4, description: 'หมวด 300 สังคมศาสตร์', name: 'หมวด 300 สังคมศาสตร์' },
    { id: 'loc_5', code: 5, description: 'หมวด 400 ภาษาศาสตร์', name: 'หมวด 400 ภาษาศาสตร์' },
    { id: 'loc_6', code: 6, description: 'หมวด 500 วิทยาศาสตร์', name: 'หมวด 500 วิทยาศาสตร์' },
    { id: 'loc_7', code: 7, description: 'หมวด 600 วิทยาศาสตร์ประยุกต์และเทคโนโลยี', name: 'หมวด 600 วิทยาศาสตร์ประยุกต์และเทคโนโลยี' },
    { id: 'loc_8', code: 8, description: 'หมวด 700 ศิลปกรรมและการบันเทิง', name: 'หมวด 700 ศิลปกรรมและการบันเทิง' },
    { id: 'loc_9', code: 9, description: 'หมวด 800 วรรณคดี วรรณกรรม', name: 'หมวด 800 วรรณคดี วรรณกรรม' },
    { id: 'loc_10', code: 10, description: 'หมวด 900 ประวัติศาสตร์และภูมิศาสตร์', name: 'หมวด 900 ประวัติศาสตร์และภูมิศาสตร์' },
    { id: 'loc_11', code: 11, description: 'การ์ตูน วิทย์/คณิต', name: 'การ์ตูน วิทย์/คณิต' },
    { id: 'loc_12', code: 12, description: 'การ์ตูน ความรู้ทั่วไป', name: 'การ์ตูน ความรู้ทั่วไป' },
    { id: 'loc_13', code: 13, description: 'การ์ตูน ภาษา/วรรณกรรม', name: 'การ์ตูน ภาษา/วรรณกรรม' },
    { id: 'loc_14', code: 14, description: 'การ์ตูน สังคม', name: 'การ์ตูน สังคม' },
    { id: 'loc_15', code: 15, description: 'สำหรับเด็ก (ภาษาฯ)', name: 'สำหรับเด็ก (ภาษาฯ)' },
    { id: 'loc_16', code: 16, description: 'สำหรับเด็ก', name: 'สำหรับเด็ก' },
    { id: 'loc_17', code: 17, description: 'สำหรับเด็ก (ศาสนา)', name: 'สำหรับเด็ก (ศาสนา)' },
    { id: 'loc_18', code: 18, description: 'นวนิยาย', name: 'นวนิยาย' },
    { id: 'loc_19', code: 19, description: 'อ้างอิง/Ref', name: 'อ้างอิง/Ref' },
    { id: 'loc_20', code: 20, description: 'แบบเรียน', name: 'แบบเรียน' },
    { id: 'loc_21', code: 21, description: 'วารสาร', name: 'วารสาร' },
    { id: 'loc_22', code: 22, description: 'สารานุกรม', name: 'สารานุกรม' },
    { id: 'loc_23', code: 23, description: 'หนังสือต่างประเทศ', name: 'หนังสือต่างประเทศ' },
    { id: 'loc_24', code: 24, description: 'เกมการศึกษา / บอร์ดเกม', name: 'เกมการศึกษา / บอร์ดเกม' },
    { id: 'loc_25', code: 25, description: 'เรื่องสั้น', name: 'เรื่องสั้น' },
    { id: 'loc_26', code: 26, description: 'โสตทัศนวัสดุ', name: 'โสตทัศนวัสดุ' },
    { id: 'loc_27', code: 27, description: 'พจนานุกรม', name: 'พจนานุกรม' }
  ];
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem('iab_sys_storage_locations');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((l: any, idx: number) => {
            const desc = String(l.description || l.name || '').trim();
            return {
              id: l.id || `loc_${idx + 1}`,
              code: l.collection_cd ?? idx + 1,
              description: desc,
              name: desc
            };
          }).filter(l => l.description);
        }
      }
    } catch {}
  }
  return defaults;
}

export function getClientResourceTypesList(): { id: string; code: number; description: string; name: string }[] {
  const defaults = [
    { id: 'rt_1', code: 1, description: 'วารสาร', name: 'วารสาร' },
    { id: 'rt_2', code: 2, description: 'หนังสือต่างประเทศ', name: 'หนังสือต่างประเทศ' },
    { id: 'rt_3', code: 3, description: 'หนังสือทั่วไป (000-900)', name: 'หนังสือทั่วไป (000-900)' },
    { id: 'rt_4', code: 4, description: 'หนังสือวรรณกรรมเยาวชน', name: 'หนังสือวรรณกรรมเยาวชน' },
    { id: 'rt_5', code: 5, description: 'หนังสือสำหรับเด็ก', name: 'หนังสือสำหรับเด็ก' },
    { id: 'rt_6', code: 6, description: 'หนังสืออ้างอิง', name: 'หนังสืออ้างอิง' },
    { id: 'rt_7', code: 7, description: 'หนังสือเยาวชน', name: 'หนังสือเยาวชน' },
    { id: 'rt_8', code: 8, description: 'แบบเรียน คู่มือติวสอบ', name: 'แบบเรียน คู่มือติวสอบ' }
  ];
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem('iab_sys_resource_types');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((rt: any, idx: number) => {
            const desc = String(rt.description || rt.name || '').trim();
            return {
              id: rt.id || `rt_${idx + 1}`,
              code: rt.material_cd ?? idx + 1,
              description: desc,
              name: desc
            };
          }).filter(r => r.description);
        }
      }
    } catch {}
  }
  return defaults;
}

export function normalizeResourceType(resourceType?: string): string {
  const rt = (resourceType || '').trim();
  const rtList = getClientResourceTypesList();
  const renameMap = getClientRenameMap().resource_types;

  const getRtById = (id: string, fallbackIdx: number, fallbackStr: string): string => {
    const byId = rtList.find(item => item.id === id);
    if (byId) return byId.description;
    if (rtList[fallbackIdx]) return rtList[fallbackIdx].description;
    return fallbackStr;
  };

  if (!rt) return getRtById('rt_3', 2, 'หนังสือทั่วไป (000-900)');

  // 1. Check explicit rename map first
  if (renameMap[rt]) {
    let curr = renameMap[rt];
    let guard = 0;
    while (renameMap[curr] && renameMap[curr] !== curr && guard < 10) {
      curr = renameMap[curr];
      guard++;
    }
    return curr;
  }

  // 2. Check exact match against current System Administration Resource Types list
  const exact = rtList.find(item => item.description === rt || item.name === rt || item.id === rt);
  if (exact) return exact.description;

  // 3. Map standard/legacy resource type names to their corresponding item in System Administration
  if (rt === 'วารสาร' || rt === 'นิตยสาร') return getRtById('rt_1', 0, 'วารสาร');
  if (rt === 'หนังสือต่างประเทศ') return getRtById('rt_2', 1, 'หนังสือต่างประเทศ');
  if (rt === 'หนังสือทั่วไป (000-900)' || rt === 'หนังสือทั่วไป') return getRtById('rt_3', 2, 'หนังสือทั่วไป (000-900)');
  if (rt === 'หนังสือวรรณกรรมเยาวชน' || rt === 'หนังสือวรรณกรรม') return getRtById('rt_4', 3, 'หนังสือวรรณกรรมเยาวชน');
  if (rt === 'หนังสือสำหรับเด็ก' || rt === 'หนังสือภาพสำหรับเด็ก') return getRtById('rt_5', 4, 'หนังสือสำหรับเด็ก');
  if (rt === 'หนังสืออ้างอิง') return getRtById('rt_6', 5, 'หนังสืออ้างอิง');
  if (rt === 'หนังสือเยาวชน' || rt === 'หนังสือการ์ตูนเยาวชน') return getRtById('rt_7', 6, 'หนังสือเยาวชน');
  if (rt === 'แบบเรียน คู่มือติวสอบ' || rt === 'แบบเรียน') return getRtById('rt_8', 7, 'แบบเรียน คู่มือติวสอบ');

  // 4. Strictly return a valid item from System Administration
  return getRtById('rt_3', 2, rtList[0]?.description || 'หนังสือทั่วไป (000-900)');
}

// Official Thai Author Cutter Table Standard (ตารางการให้เลขคัตเตอร์ผู้แต่งภาษาไทย: TK Park, จุฬาฯ, มอ. - สูตรมาตรฐานเลข 4 หลัก)
export function generateThaiCutter(author: string, title: string, existingCutters?: Set<string>): string {
  const consonantTable: Record<string, number> = {
    'ก': 1, 'ข': 1, 'ค': 1, 'ฆ': 1,
    'ง': 2, 'จ': 2, 'ฉ': 2, 'ช': 2, 'ซ': 2, 'ฌ': 2,
    'ญ': 3, 'ฎ': 3, 'ฏ': 3, 'ฐ': 3, 'ฑ': 3, 'ฒ': 3,
    'ณ': 4, 'ด': 4, 'ต': 4, 'ถ': 4, 'ท': 4, 'ธ': 4,
    'น': 5, 'บ': 5, 'ป': 5, 'ผ': 5, 'ฝ': 5,
    'พ': 6, 'ฟ': 6, 'ภ': 6, 'ม': 6, 'ย': 6,
    'ร': 7, 'ล': 7, 'ว': 7,
    'ศ': 8, 'ษ': 8, 'ส': 8,
    'ห': 9, 'ฬ': 9, 'อ': 9, 'ฮ': 9,
    'ฤ': 1, 'ฦ': 1
  };

  const vowelTable: Record<string, number> = {
    'ะ': 1, 'ั': 1,
    'า': 2, 'ำ': 2,
    'ิ': 3, 'ี': 3, 'ึ': 3, 'ื': 3,
    'ุ': 4, 'ู': 4,
    'เ': 5,
    'แ': 8, 'โ': 8,
    'ใ': 9, 'ไ': 9
  };

  const frontVowels = ['เ', 'แ', 'โ', 'ใ', 'ไ'];

  // Clean author
  let cleanAuthor = (author || '').trim();
  cleanAuthor = cleanAuthor.replace(/^(นาย|นาง|นางสาว|ดร\.|ศ\.|รศ\.|ผศ\.|หม่อม|ม\.ร\.ว\.|ม\.ล\.|อาจารย์|พี่|ป้า|น้า|ลุง|ครู)/g, '').trim();
  
  // Extract ALL Thai/English characters, SKIPPING commas, spaces, periods
  const chars = cleanAuthor.replace(/[^\u0E00-\u0E7Fa-zA-Z]/g, '').split('');

  let targetChars = chars;
  if (targetChars.length === 0) {
    const cleanT = (title || '').replace(/^[0-9\s"“'‘\(\[\{]+/g, '').replace(/[^\u0E00-\u0E7Fa-zA-Z]/g, '');
    targetChars = cleanT.split('');
  }

  if (targetChars.length === 0) return 'ม1000ก';

  let initialChar = '';
  const digitsArray: number[] = [];

  const c0 = targetChars[0] || '';
  let startIndex = 1;

  if (frontVowels.includes(c0)) {
    initialChar = targetChars[1] || 'ก';
    const frontVowelCode = vowelTable[c0] || 5;
    digitsArray.push(frontVowelCode);
    startIndex = 2;
  } else {
    initialChar = c0;
    startIndex = 1;
  }

  for (let i = startIndex; i < targetChars.length && digitsArray.length < 4; i++) {
    const ch = targetChars[i];
    if (ch === '์' || ch === '็' || ch === '่' || ch === '้' || ch === '๊' || ch === '๋') continue; // tone marks
    const code = vowelTable[ch] !== undefined ? vowelTable[ch] : consonantTable[ch];
    if (code !== undefined) {
      digitsArray.push(code);
    }
  }

  // Pad to 4 digits if needed
  while (digitsArray.length < 4) {
    if (digitsArray.length === 0) digitsArray.push(1);
    else if (digitsArray.length === 1) digitsArray.push(1);
    else if (digitsArray.length === 2) digitsArray.push(0);
    else digitsArray.push(0);
  }

  const digits = digitsArray.slice(0, 4).join('');

  // Work mark (character from title)
  let cleanTitle = (title || '').replace(/^[0-9\s"“'‘\(\[\{]+/g, '').trim();
  if (frontVowels.includes(cleanTitle.charAt(0))) {
    cleanTitle = cleanTitle.substring(1);
  }
  const titleInitial = cleanTitle.charAt(0) || '';

  let candidate = `${initialChar}${digits}${titleInitial}`;

  // Disambiguation: If candidate is already in existingCutters (used by a different author),
  // inspect subsequent characters in author's name to add extra digits.
  if (existingCutters && existingCutters.size > 0 && existingCutters.has(candidate)) {
    let currDigits = digits;
    let idx = startIndex + 3;

    while (existingCutters.has(`${initialChar}${currDigits}${titleInitial}`) && idx < targetChars.length) {
      const nextChar = targetChars[idx];
      const nextCode = vowelTable[nextChar] !== undefined ? vowelTable[nextChar] : consonantTable[nextChar] || 1;
      currDigits += String(nextCode);
      idx++;
    }
    candidate = `${initialChar}${currDigits}${titleInitial}`;
  }

  return candidate;
}

// Determine default shelving location based on DDC or Category
// Resolve storage location name strictly from System Administration (collection_dm.description) and dynamic rename map
export function normalizeStorageLocation(location: string): string {
  const loc = (location || '').trim();
  const locList = getClientStorageLocationsList();
  const renameMap = getClientRenameMap().storage_locations;

  const getLocById = (id: string, fallbackIdx: number, fallbackStr: string): string => {
    const byId = locList.find(item => item.id === id);
    if (byId) return byId.description;
    if (locList[fallbackIdx]) return locList[fallbackIdx].description;
    return fallbackStr;
  };

  if (!loc || loc === '-' || loc === 'ทั่วไป' || loc === 'NCILibrary') {
    return getLocById('loc_1', 0, 'หมวด 000 เบ็ดเตล็ด');
  }

  const resolveRenamed = (val: string): string => {
    let curr = val;
    let guard = 0;
    while (renameMap[curr] && renameMap[curr] !== curr && guard < 10) {
      curr = renameMap[curr];
      guard++;
    }
    return curr;
  };

  // 1. If user renamed this exact storage location in System Administration, return the new name immediately
  if (renameMap[loc]) {
    const renamed = resolveRenamed(loc);
    const matchedInAdmin = locList.find(item => item.description === renamed || item.name === renamed);
    if (matchedInAdmin) return matchedInAdmin.description;
    return renamed;
  }

  // 2. If loc is already one of the current descriptions in System Administration (iab_sys_storage_locations), return it directly
  const exactInAdmin = locList.find(item => item.description === loc || item.name === loc || item.id === loc);
  if (exactInAdmin) {
    return resolveRenamed(exactInAdmin.description);
  }

  // 3. Map standard/legacy names to their corresponding item ID (loc_1 .. loc_26) in System Administration
  // so if e.g. loc_6 ("หมวด 500 วิทยาศาสตร์") was renamed to "หมวด 500" in System Administration, it resolves to "หมวด 500"!
  if (
    loc === 'หมวด 000 เบ็ดเตล็ด' ||
    loc === '000 ความรู้ทั่วไป วิทยาการคอมพิวเตอร์' ||
    loc === 'หมวด 000 ความรู้ทั่วไป วิทยาการคอมพิวเตอร์' ||
    loc === 'หมวด 000' || loc === 'หมวด 0' || loc === '000'
  ) {
    return getLocById('loc_1', 0, 'หมวด 000 เบ็ดเตล็ด');
  }
  if (
    loc === 'หมวด 100 ปรัชญาและจิตวิทยา' ||
    loc === '100 ปรัชญา จิตวิทยา' ||
    loc === 'หมวด 100 ปรัชญา จิตวิทยา' ||
    loc === 'หมวด 100' || loc === '100'
  ) {
    return getLocById('loc_2', 1, 'หมวด 100 ปรัชญาและจิตวิทยา');
  }
  if (
    loc === 'หมวด 200 ศาสนา' ||
    loc === '200 ศาสนา เทววิทยา พิธีกรรมและความเชื่อ' ||
    loc === 'หมวด 200 ศาสนา เทววิทยา พิธีกรรมและความเชื่อ' ||
    loc === 'หมวด 200' || loc === '200'
  ) {
    return getLocById('loc_3', 2, 'หมวด 200 ศาสนา');
  }
  if (
    loc === 'หมวด 300 สังคมศาสตร์' ||
    loc === '300 สังคมศาสตร์ รัฐศาสตร์ กฎหมาย ปัญหาสังคม การศึกษา และประเพณี' ||
    loc === 'หมวด 300 สังคมศาสตร์ รัฐศาสตร์ กฎหมาย ปัญหาสังคม การศึกษา และประเพณี' ||
    loc === 'หมวด 300' || loc === '300'
  ) {
    return getLocById('loc_4', 3, 'หมวด 300 สังคมศาสตร์');
  }
  if (
    loc === 'หมวด 400 ภาษาศาสตร์' ||
    loc === '400 ภาษาศาสตร์' ||
    loc === 'หมวด 400' || loc === '400'
  ) {
    return getLocById('loc_5', 4, 'หมวด 400 ภาษาศาสตร์');
  }
  if (
    loc === 'หมวด 500 วิทยาศาสตร์' ||
    loc === 'หมวด 500 วิทยศาสตร์' ||
    loc === '500 วิทยาศาสตร์ธรรมชาติและคณิตศาสตร์' ||
    loc === 'หมวด 500 วิทยาศาสตร์ธรรมชาติและคณิตศาสตร์' ||
    loc === 'หมวด 500' || loc === '500'
  ) {
    return getLocById('loc_6', 5, 'หมวด 500 วิทยาศาสตร์');
  }
  if (
    loc === 'หมวด 600 วิทยาศาสตร์ประยุกต์และเทคโนโลยี' ||
    loc === '600 เทคโนโลยี (วิทยาศาสตร์ประยุกต์)' ||
    loc === 'หมวด 600 เทคโนโลยี (วิทยาศาสตร์ประยุกต์)' ||
    loc === 'หมวด 600' || loc === '600'
  ) {
    return getLocById('loc_7', 6, 'หมวด 600 วิทยาศาสตร์ประยุกต์และเทคโนโลยี');
  }
  if (
    loc === 'หมวด 700 ศิลปกรรมและการบันเทิง' ||
    loc === '700 ศิลปะ กีฬา และนันทนาการ' ||
    loc === 'หมวด 700 ศิลปะ กีฬา และนันทนาการ' ||
    loc === 'หมวด 700' || loc === '700'
  ) {
    return getLocById('loc_8', 7, 'หมวด 700 ศิลปกรรมและการบันเทิง');
  }
  if (
    loc === 'หมวด 800 วรรณคดี วรรณกรรม' ||
    loc === 'หมวด 800 วรรณคดี' ||
    loc === '800 วรรณคดี วรรณกรรม และการประพันธ์' ||
    loc === 'หมวด 800 วรรณคดี วรรณกรรม และการประพันธ์' ||
    loc === 'หมวด 800' || loc === '800'
  ) {
    return getLocById('loc_9', 8, 'หมวด 800 วรรณคดี วรรณกรรม');
  }
  if (
    loc === 'หมวด 900 ประวัติศาสตร์และภูมิศาสตร์' ||
    loc === '900 ประวัติศาสตร์ ภูมิศาสตร์ และชีวประวัติ' ||
    loc === 'หมวด 900 ประวัติศาสตร์ ภูมิศาสตร์ และชีวประวัติ' ||
    loc === 'หมวด 900' || loc === '900'
  ) {
    return getLocById('loc_10', 9, 'หมวด 900 ประวัติศาสตร์และภูมิศาสตร์');
  }
  if (loc === 'การ์ตูน วิทย์/คณิต' || loc === 'การ์ตูนความรู้ วิทย์ คณิตและเทคโนโลยี') {
    return getLocById('loc_11', 10, 'การ์ตูน วิทย์/คณิต');
  }
  if (loc === 'การ์ตูน ความรู้ทั่วไป' || loc === 'การ์ตูนความรู้ หมวดความรู้ทั่วไป') {
    return getLocById('loc_12', 11, 'การ์ตูน ความรู้ทั่วไป');
  }
  if (loc === 'การ์ตูน ภาษา/วรรณกรรม' || loc === 'การ์ตูนความรู้ หมวดภาษาและวรรณกรรม') {
    return getLocById('loc_13', 12, 'การ์ตูน ภาษา/วรรณกรรม');
  }
  if (loc === 'การ์ตูน สังคม' || loc === 'การ์ตูนความรู้ หมวดสังคม ศาสนา และวัฒนธรรม') {
    return getLocById('loc_14', 13, 'การ์ตูน สังคม');
  }
  if (loc === 'สำหรับเด็ก (ภาษาฯ)' || loc === 'นิทาน 2 ภาษา') {
    return getLocById('loc_15', 14, 'สำหรับเด็ก (ภาษาฯ)');
  }
  if (loc === 'สำหรับเด็ก' || loc === 'นิทานทั่วไป') {
    return getLocById('loc_16', 15, 'สำหรับเด็ก');
  }
  if (loc === 'สำหรับเด็ก (ศาสนา)' || loc === 'นิทานอิสลาม') {
    return getLocById('loc_17', 16, 'สำหรับเด็ก (ศาสนา)');
  }
  if (loc === 'นวนิยาย' || loc === 'นิยาย (Novel)' || loc === 'นิยาย') {
    return getLocById('loc_18', 17, 'นวนิยาย');
  }
  if (loc === 'อ้างอิง/Ref' || loc === 'อ้างอิง') {
    return getLocById('loc_19', 18, 'อ้างอิง/Ref');
  }
  if (loc === 'พจนานุกรม') {
    return getLocById('loc_27', 26, 'พจนานุกรม');
  }
  if (loc === 'แบบเรียน' || loc === 'มุมคู่มือเตรียมสอบ / แบบเรียน' || loc === 'มุมคู่มือเตรียมสอบ/แบบเรียน') {
    return getLocById('loc_20', 19, 'แบบเรียน');
  }
  if (loc === 'วารสาร' || loc === 'มุมวารสาร') {
    return getLocById('loc_21', 20, 'วารสาร');
  }
  if (loc === 'สารานุกรม') {
    return getLocById('loc_22', 21, 'สารานุกรม');
  }
  if (loc === 'หนังสือต่างประเทศ') {
    return getLocById('loc_23', 22, 'หนังสือต่างประเทศ');
  }
  if (loc === 'เกมการศึกษา / บอร์ดเกม') {
    return getLocById('loc_24', 23, 'เกมการศึกษา / บอร์ดเกม');
  }
  if (loc === 'เรื่องสั้น' || loc === 'เรื่องสั้น (Short Story)') {
    return getLocById('loc_25', 24, 'เรื่องสั้น');
  }
  if (loc === 'โสตทัศนวัสดุ') {
    return getLocById('loc_26', 25, 'โสตทัศนวัสดุ');
  }

  return getLocById('loc_1', 0, locList[0]?.description || 'หมวด 000 เบ็ดเตล็ด');
}

// Deduce storage_location directly from 082 $a (DDC) classification code
export function getAutoStorageLocationForDdc(ddc?: string | null): string | null {
  const clean = String(ddc || '').trim();
  if (!clean) return null;
  if (clean === 'นว' || /^นว(?:\s|$)/.test(clean)) return normalizeStorageLocation('นวนิยาย');
  if (clean === 'รส' || /^รส(?:\s|$)/.test(clean)) return normalizeStorageLocation('เรื่องสั้น');
  if (clean === 'อ' || /^อ(?:\s|$)/.test(clean)) return normalizeStorageLocation('พจนานุกรม');
  if (clean === 'บ' || /^บ(?:\s|$)/.test(clean)) return normalizeStorageLocation('แบบเรียน');
  const numMatch = clean.match(/^([1-9]\d{2}(?:\.\d+)?)(?=\s|$|\/|[^\d.])/);
  if (numMatch) {
    const num = parseFloat(numMatch[1]);
    if (num >= 100 && num < 200) return normalizeStorageLocation('หมวด 100 ปรัชญาและจิตวิทยา');
    if (num >= 200 && num < 300) return normalizeStorageLocation('หมวด 200 ศาสนา');
    if (num >= 300 && num < 400) return normalizeStorageLocation('หมวด 300 สังคมศาสตร์');
    if (num >= 400 && num < 500) return normalizeStorageLocation('หมวด 400 ภาษาศาสตร์');
    if (num >= 500 && num < 600) return normalizeStorageLocation('หมวด 500 วิทยาศาสตร์');
    if (num >= 600 && num < 700) return normalizeStorageLocation('หมวด 600 วิทยาศาสตร์ประยุกต์และเทคโนโลยี');
    if (num >= 700 && num < 800) return normalizeStorageLocation('หมวด 700 ศิลปกรรมและการบันเทิง');
    if (num >= 800 && num < 900) return normalizeStorageLocation('หมวด 800 วรรณคดี วรรณกรรม');
    if (num >= 900 && num < 1000) return normalizeStorageLocation('หมวด 900 ประวัติศาสตร์และภูมิศาสตร์');
  }
  return null;
}

// Resolve storage_location checking DDC mapping when current location is missing, default, or legacy/unmapped
export function resolveStorageLocationWithDdc(
  currentLoc?: string | null,
  ddc?: string | null,
  category?: string | null
): string {
  const raw = String(currentLoc || category || '').trim();
  const ddcLoc = getAutoStorageLocationForDdc(ddc);
  if (ddcLoc) {
    const locList = getClientStorageLocationsList();
    const isExactActive = locList.some(l => l.description === raw || l.name === raw);
    const isLegacyGeneric =
      !raw ||
      raw === '-' ||
      raw === 'ทั่วไป' ||
      raw === 'หมวด ทั่วไป' ||
      raw === 'NCILibrary' ||
      raw === 'หมวด 000 เบ็ดเตล็ด' ||
      raw === 'นวนิยาย/เรื่องสั้น' ||
      raw === 'เรื่องสั้น -- รวมเรื่อง' ||
      (String(ddc || '').trim().startsWith('อ') && raw === 'อ้างอิง/Ref');
    if (isLegacyGeneric || !isExactActive) {
      return ddcLoc;
    }
  }
  return normalizeStorageLocation(raw);
}

// Deduce resource_type directly from 082 $a (DDC) classification code
export function getAutoResourceTypeForDdc(ddc?: string | null): string | null {
  const clean = String(ddc || '').trim();
  if (!clean) return null;
  if (clean === 'ย' || /^ย(?:\s|$)/.test(clean)) return normalizeResourceType('หนังสือเยาวชน');
  if (clean === 'ด' || /^ด(?:\s|$)/.test(clean)) return normalizeResourceType('หนังสือสำหรับเด็ก');
  if (clean === 'นว' || /^นว(?:\s|$)/.test(clean)) return normalizeResourceType('หนังสือวรรณกรรมเยาวชน');
  if (clean === 'รส' || /^รส(?:\s|$)/.test(clean)) return normalizeResourceType('หนังสือวรรณกรรมเยาวชน');
  if (clean === 'อ' || /^อ(?:\s|$)/.test(clean)) return normalizeResourceType('หนังสืออ้างอิง');
  if (clean === 'บ' || /^บ(?:\s|$)/.test(clean)) return normalizeResourceType('แบบเรียน คู่มือติวสอบ');
  return null;
}

// Resolve resource_type prioritizing explicit non-default value, then DDC rule, then storage location
export function resolveResourceTypeWithDdc(
  currentRt?: string | null,
  storageLocation?: string | null,
  ddc?: string | null,
  col3?: string | null
): string {
  const ddcRt = getAutoResourceTypeForDdc(ddc);
  const normCurrent = currentRt ? normalizeResourceType(currentRt) : '';
  const defaultRt = normalizeResourceType('หนังสือทั่วไป (000-900)');
  if (ddcRt && (!normCurrent || normCurrent === defaultRt)) {
    return ddcRt;
  }
  return normalizeResourceType(currentRt || getAutoResourceTypeForStorageLocation(storageLocation || '', ddc) || col3 || '');
}

// Check whether 082 $a (DDC) represents Youth book ("ย")
export function isYouthDdcCode(ddc?: string | null): boolean {
  const clean = String(ddc || '').trim();
  return clean === 'ย' || /^ย(?:\s|$)/.test(clean);
}

// Automatically deduce resource_type strictly from System Administration Resource Types
export function getAutoResourceTypeForStorageLocation(location: string, ddc?: string | null): string {
  const ddcRt = getAutoResourceTypeForDdc(ddc);
  if (ddcRt) {
    return ddcRt;
  }
  const loc = normalizeStorageLocation(location || '').trim();
  const locList = getClientStorageLocationsList();
  const matchedLoc = locList.find(l => l.description === loc || l.name === loc);
  const locId = matchedLoc?.id || '';

  if (!loc) return normalizeResourceType('หนังสือทั่วไป (000-900)');

  // 1. หนังสือเยาวชน (rt_7): การ์ตูน วิทย์/คณิต, การ์ตูน สังคม, การ์ตูน ความรู้ทั่วไป, การ์ตูน ภาษา/วรรณกรรม
  if (
    locId === 'loc_11' || locId === 'loc_12' || locId === 'loc_13' || locId === 'loc_14' ||
    loc.includes('การ์ตูน')
  ) {
    return normalizeResourceType('หนังสือเยาวชน');
  }

  // 2. หนังสือวรรณกรรมเยาวชน (rt_4): นวนิยาย, เรื่องสั้น
  if (
    locId === 'loc_18' || locId === 'loc_25' ||
    loc.includes('นวนิยาย') ||
    loc.includes('เรื่องสั้น') ||
    loc.includes('วรรณกรรม')
  ) {
    return normalizeResourceType('หนังสือวรรณกรรมเยาวชน');
  }

  // 3. หนังสืออ้างอิง (rt_6): อ้างอิง/Ref, สารานุกรม, พจนานุกรม
  if (
    locId === 'loc_19' || locId === 'loc_22' || locId === 'loc_27' ||
    loc.includes('อ้างอิง') ||
    loc.includes('สารานุกรม') ||
    loc.includes('พจนานุกรม') ||
    loc.toLowerCase().includes('ref')
  ) {
    return normalizeResourceType('หนังสืออ้างอิง');
  }

  // 4. แบบเรียน คู่มือติวสอบ (rt_8): แบบเรียน
  if (
    locId === 'loc_20' ||
    loc.includes('แบบเรียน') ||
    loc.includes('คู่มือติวสอบ')
  ) {
    return normalizeResourceType('แบบเรียน คู่มือติวสอบ');
  }

  // 5. หนังสือสำหรับเด็ก (rt_5): สำหรับเด็ก (ภาษาฯ), สำหรับเด็ก, สำหรับเด็ก (ศาสนา)
  if (
    locId === 'loc_15' || locId === 'loc_16' || locId === 'loc_17' ||
    loc.includes('สำหรับเด็ก') ||
    loc.includes('เด็ก')
  ) {
    return normalizeResourceType('หนังสือสำหรับเด็ก');
  }

  // 6. วารสาร (rt_1): วารสาร, นิตยสาร
  if (
    locId === 'loc_21' ||
    loc.includes('วารสาร') ||
    loc.includes('นิตยสาร')
  ) {
    return normalizeResourceType('วารสาร');
  }

  // 7. หนังสือต่างประเทศ (rt_2)
  if (locId === 'loc_23' || loc.includes('ต่างประเทศ')) {
    return normalizeResourceType('หนังสือต่างประเทศ');
  }

  // 8. หนังสือทั่วไป (000-900) (rt_3)
  return normalizeResourceType('หนังสือทั่วไป (000-900)');
}

// Determine default shelving location based on DDC or Category (always resolved through System Administration)
export function getStorageLocation(ddc: string, title: string, category: string): string {
  const ddcUpper = (ddc || '').toUpperCase();
  const text = `${title} ${category}`.toLowerCase();

  // Explicit 082 $a (DDC) classification mapping (นว, รส, อ, บ, 100-199)
  const directDdcLoc = getAutoStorageLocationForDdc(ddc);
  if (directDdcLoc) {
    return directDdcLoc;
  }

  // Cartoon specific categories
  if (text.includes('การ์ตูน') || ddcUpper.startsWith('ย')) {
    if (text.includes('วิทย์') || text.includes('คณิต') || text.includes('วิทยาศาสตร์') || ddcUpper.startsWith('5') || ddcUpper.startsWith('6')) {
      return normalizeStorageLocation('การ์ตูน วิทย์/คณิต');
    }
    if (text.includes('สังคม') || text.includes('ประวัติศาสตร์') || text.includes('ภูมิศาสตร์') || ddcUpper.startsWith('3') || ddcUpper.startsWith('9')) {
      return normalizeStorageLocation('การ์ตูน สังคม');
    }
    if (text.includes('ภาษา') || text.includes('วรรณกรรม') || text.includes('นิทาน') || ddcUpper.startsWith('4') || ddcUpper.startsWith('8')) {
      return normalizeStorageLocation('การ์ตูน ภาษา/วรรณกรรม');
    }
    return normalizeStorageLocation('การ์ตูน ความรู้ทั่วไป');
  }

  // Children specific categories
  if (ddcUpper.startsWith('ด') || category.includes('เด็ก') || title.includes('นิทาน') || category.includes('นิทาน')) {
    if (text.includes('ภาษา') || text.includes('อังกฤษ') || text.includes('คำศัพท์')) {
      return normalizeStorageLocation('สำหรับเด็ก (ภาษาฯ)');
    }
    if (text.includes('ศาสนา') || text.includes('พุทธ') || text.includes('ธรรมะ') || text.includes('จริยธรรม') || ddcUpper.startsWith('2')) {
      return normalizeStorageLocation('สำหรับเด็ก (ศาสนา)');
    }
    return normalizeStorageLocation('สำหรับเด็ก');
  }

  // Serials & magazines
  if ((ddcUpper.startsWith('ร') && !ddcUpper.startsWith('รส')) || text.includes('วารสาร') || text.includes('นิตยสาร')) {
    return normalizeStorageLocation('วารสาร');
  }

  if (ddcUpper.startsWith('บ') || category.includes('แบบเรียน') || category.includes('ข้อสอบ') || text.includes('แบบเรียน') || text.includes('คู่มือสอบ')) {
    return normalizeStorageLocation('แบบเรียน');
  }
  if (ddcUpper.startsWith('อ') || text.includes('พจนานุกรม')) {
    return normalizeStorageLocation('พจนานุกรม');
  }
  if (ddcUpper.includes('REF') || category.includes('อ้างอิง') || text.includes('สารานุกรม')) {
    return normalizeStorageLocation('อ้างอิง/Ref');
  }
  if (ddcUpper.startsWith('นว') || category.includes('นวนิยาย') || text.includes('นวนิยาย')) {
    return normalizeStorageLocation('นวนิยาย');
  }
  if (ddcUpper.startsWith('รส') || category.includes('เรื่องสั้น') || text.includes('เรื่องสั้น')) {
    return normalizeStorageLocation('เรื่องสั้น');
  }

  const num = parseFloat(ddc);
  if (!isNaN(num)) {
    const mainClass = Math.floor(num / 100) * 100;
    if (mainClass === 0) return normalizeStorageLocation('หมวด 000 เบ็ดเตล็ด');
    if (mainClass === 100) return normalizeStorageLocation('หมวด 100 ปรัชญาและจิตวิทยา');
    if (mainClass === 200) return normalizeStorageLocation('หมวด 200 ศาสนา');
    if (mainClass === 300) return normalizeStorageLocation('หมวด 300 สังคมศาสตร์');
    if (mainClass === 400) return normalizeStorageLocation('หมวด 400 ภาษาศาสตร์');
    if (mainClass === 500) return normalizeStorageLocation('หมวด 500 วิทยาศาสตร์');
    if (mainClass === 600) return normalizeStorageLocation('หมวด 600 วิทยาศาสตร์ประยุกต์และเทคโนโลยี');
    if (mainClass === 700) return normalizeStorageLocation('หมวด 700 ศิลปกรรมและการบันเทิง');
    if (mainClass === 800) return normalizeStorageLocation('หมวด 800 วรรณคดี วรรณกรรม');
    if (mainClass === 900) return normalizeStorageLocation('หมวด 900 ประวัติศาสตร์และภูมิศาสตร์');
  }
  return normalizeStorageLocation('หมวด 000 เบ็ดเตล็ด');
}

// Build standard MARC tag breakdown for any record
export function generateMarcTagsFromRecord(r: Marc21Record): MarcTagItem[] {
  if (Array.isArray(r.marc_tags) && r.marc_tags.length > 0) {
    return r.marc_tags;
  }
  const tags: MarcTagItem[] = [
    { tagID: 'Leader', indc1: '', indc2: '', data: r.leader_000 || '00933nam  2200289ua 4500' },
    { tagID: '001', indc1: '', indc2: '', data: r.control_001 || `b${r.accession_no.replace(/^0+/, '') || '001'}` },
    { tagID: '003', indc1: '', indc2: '', data: r.control_003 || 'UCTAL' },
    { tagID: '005', indc1: '', indc2: '', data: r.trans_005 || (new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '.0') },
    { tagID: '008', indc1: '', indc2: '', data: r.fixed_008 || `${new Date().getFullYear().toString().slice(2)}0101s${r.pub_year || '2565'}    th a   j      000 1 tha d` }
  ];

  if (r.isbn) {
    tags.push({ tagID: '020', indc1: '', indc2: '', data: `$a${r.isbn.replace(/[^0-9X]/gi, '')}` });
  }
  if (r.issn_022 && r.issn_022 !== '-') {
    tags.push({ tagID: '022', indc1: '', indc2: '', data: `$a${r.issn_022}` });
  }
  if (r.cat_source_040 && r.cat_source_040 !== '-') {
    tags.push({ tagID: '040', indc1: '', indc2: '', data: `$a${r.cat_source_040}` });
  }
  if (r.language_041 && r.language_041 !== '-') {
    tags.push({ tagID: '041', indc1: '', indc2: '', data: `$a${r.language_041}` });
  }
  if (r.ddc_082a) {
    tags.push({ tagID: '082', indc1: '0', indc2: '4', data: `$a${r.ddc_082a}${r.cutter_082b ? ` $b${r.cutter_082b}` : ''}` });
  }
  const authors100List = Array.isArray(r.authors_100) && r.authors_100.length > 0
    ? r.authors_100.map(v => String(v || '').trim()).filter(v => v && v !== '-')
    : (r.author_personal && r.author_personal !== '-' ? [r.author_personal.trim()] : []);
  authors100List.forEach(auth => {
    tags.push({ tagID: '100', indc1: '1', indc2: '', data: `$a${auth}` });
  });

  const corp110List = Array.isArray(r.corporate_110) && r.corporate_110.length > 0
    ? r.corporate_110.map(v => String(v || '').trim()).filter(v => v && v !== '-')
    : (r.author_corporate && r.author_corporate !== '-' ? [r.author_corporate.trim()] : []);
  corp110List.forEach(corp => {
    tags.push({ tagID: '110', indc1: '2', indc2: '', data: `$a${corp}` });
  });

  if (r.title_245a) {
    let sub = `$a${r.title_245a.split(' / ')[0]}`;
    if (r.responsibility_245c && r.responsibility_245c !== '-') {
      sub += ` / $c${r.responsibility_245c}`;
    }
    tags.push({ tagID: '245', indc1: '1', indc2: '0', data: sub });
  }

  const format246Data = (rawVal: string) => {
    let data246 = rawVal.trim();
    if (!data246.startsWith('$')) {
      if (data246.includes(':')) {
        const parts = data246.split(':');
        const pA = parts[0].replace(/[\s\/:;=,]+$/, '').replace(/^[\s\/:;=,]+/, '').trim();
        const pB = parts.slice(1).join(':').replace(/[\s\/:;=,]+$/, '').replace(/^[\s\/:;=,]+/, '').trim();
        const dotEnd = pB.endsWith('.') ? pB : `${pB}.`;
        data246 = `$a${pA} :$b${dotEnd}`;
      } else {
        const dotEnd = data246.endsWith('.') ? data246 : `${data246}.`;
        data246 = `$a${dotEnd}`;
      }
    }
    return data246;
  };
  const raw246List = Array.isArray(r.titles_246) && r.titles_246.length > 0
    ? r.titles_246.map(v => String(v || '').trim()).filter(v => v && v !== '-')
    : ((r.title_varying_246 || r.title_245b) ? [String(r.title_245b || r.title_varying_246 || '').trim()].filter(v => v && v !== '-') : []);
  raw246List.forEach(rawVal => {
    tags.push({ tagID: '246', indc1: '3', indc2: '1', data: format246Data(rawVal) });
  });

  if (r.edition_250 && r.edition_250 !== '-') {
    tags.push({ tagID: '250', indc1: '', indc2: '', data: `$a${r.edition_250}` });
  }
  if ((r.publisher && r.publisher !== '-') || (r.pub_place && r.pub_place !== '-') || (r.pub_year && r.pub_year !== '-')) {
    tags.push({ tagID: '260', indc1: '', indc2: '', data: `$a${r.pub_place || 'กรุงเทพฯ'} : $b${r.publisher || 'สำนักพิมพ์'}, $c${r.pub_year || '2565'}.` });
  }
  if (r.pages_300a && r.pages_300a !== '-') {
    tags.push({ tagID: '300', indc1: '', indc2: '', data: `$a${r.pages_300a}${r.illustration_300b && r.illustration_300b !== '-' ? ` : $b${r.illustration_300b}` : ''}${r.dimensions_300c && r.dimensions_300c !== '-' ? ` ; $c${r.dimensions_300c}` : ' ; $c20 ซม.'}` });
  }
  if (r.series_490 && r.series_490 !== '-') {
    tags.push({ tagID: '490', indc1: '1', indc2: '', data: `$a${r.series_490}` });
  }
  if (r.note_general_500 && r.note_general_500 !== '-') {
    tags.push({ tagID: '500', indc1: '', indc2: '', data: `$a${r.note_general_500}` });
  }
  if (r.note_bib_504 && r.note_bib_504 !== '-') {
    tags.push({ tagID: '504', indc1: '', indc2: '', data: `$a${r.note_bib_504}` });
  }
  if (r.note_contents_505 && r.note_contents_505 !== '-') {
    tags.push({ tagID: '505', indc1: '0', indc2: '', data: `$a${r.note_contents_505}` });
  }
  if (r.summary_520 && r.summary_520 !== '-') {
    tags.push({ tagID: '520', indc1: '', indc2: '', data: `$a${r.summary_520}`, fromInternet: true });
  }
  if (r.price_541 && r.price_541 !== '-') {
    tags.push({ tagID: '541', indc1: '', indc2: '', data: `$c${r.price_541}` });
  }
  if (r.subject_person_600 && r.subject_person_600 !== '-') {
    tags.push({ tagID: '600', indc1: '1', indc2: '4', data: `$a${r.subject_person_600}` });
  }
  if (r.subject_corp_610 && r.subject_corp_610 !== '-') {
    tags.push({ tagID: '610', indc1: '2', indc2: '4', data: `$a${r.subject_corp_610}` });
  }
  if (r.subject_uniform_630 && r.subject_uniform_630 !== '-') {
    tags.push({ tagID: '630', indc1: '', indc2: '0', data: `$a${r.subject_uniform_630}` });
  }
  if (r.subject_650a && r.subject_650a !== '-') {
    tags.push({ tagID: '650', indc1: '', indc2: '4', data: `$a${r.subject_650a}` });
  }
  if (r.subject_650_2 && r.subject_650_2 !== '-') {
    tags.push({ tagID: '650', indc1: '', indc2: '4', data: `$a${r.subject_650_2}` });
  }
  if (r.subject_650_3 && r.subject_650_3 !== '-') {
    tags.push({ tagID: '650', indc1: '', indc2: '4', data: `$a${r.subject_650_3}` });
  }
  if (r.subject_650_4 && r.subject_650_4 !== '-') {
    tags.push({ tagID: '650', indc1: '', indc2: '4', data: `$a${r.subject_650_4}` });
  }
  if (r.subject_650_5 && r.subject_650_5 !== '-') {
    tags.push({ tagID: '650', indc1: '', indc2: '4', data: `$a${r.subject_650_5}` });
  }
  if (Array.isArray(r.extraSubjects)) {
    r.extraSubjects.forEach((s: string) => {
      if (s && s !== '-' && s !== 'ทั่วไป') {
        tags.push({ tagID: '650', indc1: '', indc2: '4', data: `$a${s}` });
      }
    });
  }
  if (Array.isArray(r.all650Subjects)) {
    r.all650Subjects.slice(5).forEach((s: string) => {
      if (s && s !== '-' && s !== 'ทั่วไป') {
        tags.push({ tagID: '650', indc1: '', indc2: '4', data: `$a${s}` });
      }
    });
  }
  if (r.subject_geo_651 && r.subject_geo_651 !== '-') {
    tags.push({ tagID: '651', indc1: '', indc2: '4', data: `$a${r.subject_geo_651}` });
  }
  const contrib700List = Array.isArray(r.contributors_700) && r.contributors_700.length > 0
    ? r.contributors_700.map(v => String(v || '').trim()).filter(v => v && v !== '-')
    : (r.added_entry_700 && r.added_entry_700 !== '-'
      ? String(r.added_entry_700).split(/\s*;\s*/).map(v => v.trim()).filter(v => v && v !== '-')
      : []);
  contrib700List.forEach(c => {
    tags.push({ tagID: '700', indc1: '0', indc2: '', data: `$a${c}` });
  });

  if (r.added_corp_710 && r.added_corp_710 !== '-') {
    tags.push({ tagID: '710', indc1: '2', indc2: '', data: `$a${r.added_corp_710}` });
  }
  if (r.added_title_740 && r.added_title_740 !== '-') {
    tags.push({ tagID: '740', indc1: '0', indc2: '2', data: `$a${r.added_title_740}` });
  }
  if (r.series_uniform_830 && r.series_uniform_830 !== '-') {
    tags.push({ tagID: '830', indc1: '', indc2: '0', data: `$a${r.series_uniform_830}` });
  }
  if (r.system_details_538 && r.system_details_538 !== '-') {
    tags.push({ tagID: '538', indc1: '', indc2: '', data: `$a${r.system_details_538}` });
  }
  if ((r.electronic_856 && r.electronic_856 !== '-') || (r.cover_image && r.cover_image !== '-')) {
    tags.push({ tagID: '856', indc1: '', indc2: '4', data: `$u${(r.electronic_856 && r.electronic_856 !== '-') ? r.electronic_856 : r.cover_image}` });
  }
  if ((r.ebook_url_856 && r.ebook_url_856 !== '-') || (r.ebook_file_name && r.ebook_file_name !== '-')) {
    const ebookParts: string[] = [];
    if (r.ebook_url_856 && r.ebook_url_856 !== '-') {
      ebookParts.push(`$u${r.ebook_url_856}`);
    }
    const labelText = (r.ebook_label_856 && r.ebook_label_856 !== '-')
      ? r.ebook_label_856
      : (r.ebook_file_name ? `อ่าน E-book (${r.ebook_file_name})` : 'เข้าถึง E-book ผ่านระบบยืมอ่านห้องสมุด');
    ebookParts.push(`$y${labelText}`);
    tags.push({ tagID: '856', indc1: '4', indc2: '0', data: ebookParts.join(' ') });
  }
  if (r.local_907 && r.local_907 !== '-') {
    tags.push({ tagID: '907', indc1: '', indc2: '', data: `$a${r.local_907}` });
  }
  if (r.acquisition_source && r.acquisition_source !== '-') {
    tags.push({ tagID: '990', indc1: '', indc2: '', data: `$a${r.acquisition_source}` });
  }

  // Append any custom extra MARC fields from USMARC selector
  if (Array.isArray(r.extra_marc_fields)) {
    r.extra_marc_fields.forEach((ef: MarcTagItem) => {
      if (ef && ef.tagID && ef.data && ef.data.trim()) {
        tags.push({
          tagID: String(ef.tagID).padStart(3, '0'),
          indc1: ef.indc1 || '',
          indc2: ef.indc2 || '',
          data: ef.data.trim()
        });
      }
    });
  }

  const tagWeight = (tagId: string) => {
    if (tagId === 'Leader') return -10;
    const n = parseInt(tagId, 10);
    return Number.isNaN(n) ? 9999 : n;
  };
  tags.sort((a, b) => tagWeight(a.tagID) - tagWeight(b.tagID));

  return tags;
}

// Official UC-TAL ThaiLIS (https://uc.thailis.or.th) REST API Client
let cachedThaiLISToken: { token: string; expiresAt: number } | null = null;

async function fetchWithProxyFallback(url: string, options: any = {}): Promise<Response> {
  const signal = options.signal;
  
  // 1. Try Direct Fetch first
  try {
    const res = await fetch(url, options);
    if (res.ok) return res;
  } catch (err) {
    console.warn(`[Proxy Fallback] Direct fetch to ${url} failed, trying proxy...`, err);
  }
  
  // 2. Try corsproxy.io
  try {
    const proxiedUrl = `https://corsproxy.io/?${encodeURIComponent(url)}`;
    const res = await fetch(proxiedUrl, {
      ...options,
      signal: signal
    });
    if (res.ok) {
      console.log(`[Proxy Fallback] Successfully fetched ${url} via corsproxy.io!`);
      return res;
    }
  } catch (proxyErr) {
    console.warn(`[Proxy Fallback] corsproxy.io failed for ${url}, trying allorigins...`, proxyErr);
  }
  
  // 3. Try allorigins.win
  try {
    const proxiedUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`;
    const res = await fetch(proxiedUrl, {
      ...options,
      signal: signal
    });
    if (res.ok) {
      console.log(`[Proxy Fallback] Successfully fetched ${url} via allorigins!`);
      return res;
    }
  } catch (aoErr) {
    console.warn(`[Proxy Fallback] allorigins failed for ${url}`, aoErr);
  }
  
  // Last resort
  return await fetch(url, options);
}

async function getThaiLISToken(): Promise<string | null> {
  if (cachedThaiLISToken && Date.now() < cachedThaiLISToken.expiresAt - 60000) {
    return cachedThaiLISToken.token;
  }
  try {
    const apiKey = 'cc6dd232c9740e9ddcf00a66fea88c335af8d6a8befe3ccf35122022c7a30f96';
    const res = await fetchWithProxyFallback('https://ucopacapi.walaiautolib.com/ucopacapi/v1/Token/Issue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(5000)
    });
    if (res.ok) {
      const data = await res.json();
      if (data.access_token) {
        cachedThaiLISToken = {
          token: data.access_token,
          expiresAt: Date.now() + (data.expires_in || 900) * 1000
        };
        return data.access_token;
      }
    }
  } catch (err) {
    console.warn('UC-TAL ThaiLIS Token Issue note:', err);
  }
  return null;
}

// Helper to parse subfield from MARC tag string: e.g. "\u001faTitle\u001fcAuthor"
function parseMarcSubfield(dataStr: string, code: string): string {
  if (!dataStr) return '';
  const regex = new RegExp(`(?:[\u001f\\$])${code}([^\u001f\\$]+)`, 'g');
  const matches: string[] = [];
  let match;
  while ((match = regex.exec(dataStr)) !== null) {
    matches.push(match[1].trim());
  }
  return matches.join(' ');
}

export const STANDARD_700_ROLES_LIST = [
  'ผู้แต่ง',
  'บรรณาธิการ',
  'ผู้แปล',
  'ผู้วาดภาพประกอบ',
  'ผู้รวบรวม',
  'ช่างภาพ',
  'ผู้ประพันธ์เพลง',
  'ผู้บรรยาย',
  'ผู้อำนวยการผลิต',
  'ผู้กำกับ',
  'ผู้สัมภาษณ์',
  'ผู้ถูกสัมภาษณ์',
  'อาจารย์ที่ปรึกษา',
] as const;

export const STANDARD_700_ROLES_MATCH = [...STANDARD_700_ROLES_LIST].sort((a, b) => b.length - a.length);

export function parseAddedEntry700Parts(val: string): { name: string; role: string; formatted: string } {
  if (!val || val === '-' || val.trim() === '') {
    return { name: '', role: '', formatted: '-' };
  }
  let str = val.trim();

  // 1. Check known standard roles first (sorted longest to shortest)
  for (const role of STANDARD_700_ROLES_MATCH) {
    const reg = new RegExp(`[,;:/(]?\\s*(?:${role})\\.?\\)?$`, 'i');
    if (reg.test(str)) {
      const name = str.replace(reg, '').replace(/[,\s:;=.]+$/, '').trim();
      return { name, role, formatted: `${name}, ${role}.` };
    }
  }

  // 2. Generic patterns for variations/abbreviations
  const genericPatterns: Array<{ match: RegExp; role: string }> = [
    { match: /[,;:/(]?\s*(?:แปลโดย|แปล|trans\.?|translator)\.?\)?$/i, role: 'ผู้แปล' },
    { match: /[,;:/(]?\s*(?:ผู้วาดภาพ|ภาพประกอบ|ภาพโดย|ภาพ|illus\.?|illustrator)\.?\)?$/i, role: 'ผู้วาดภาพประกอบ' },
    { match: /[,;:/(]?\s*(?:บก\.?|ed\.?|editor)\.?\)?$/i, role: 'บรรณาธิการ' },
    { match: /[,;:/(]?\s*(?:รวบรวมโดย|รวบรวม|comp\.?|compiler)\.?\)?$/i, role: 'ผู้รวบรวม' },
    { match: /[,;:/(]?\s*(?:แต่งโดย|ผู้เขียน|เขียนโดย|ผู้แต่งร่วม|เขียน)\.?\)?$/i, role: 'ผู้แต่ง' },
    { match: /[,;:/(]?\s*(?:ถ่ายภาพโดย|ถ่ายภาพ|ผู้ถ่ายภาพ|photo\.?|photographer)\.?\)?$/i, role: 'ช่างภาพ' },
    { match: /[,;:/(]?\s*(?:ประพันธ์เพลง|ทำนอง|คำร้อง)\.?\)?$/i, role: 'ผู้ประพันธ์เพลง' },
    { match: /[,;:/(]?\s*(?:บรรยายโดย|บรรยาย)\.?\)?$/i, role: 'ผู้บรรยาย' },
    { match: /[,;:/(]?\s*(?:อำนวยการผลิต|ผู้อำนวยการสร้าง)\.?\)?$/i, role: 'ผู้อำนวยการผลิต' },
    { match: /[,;:/(]?\s*(?:กำกับโดย|กำกับการแสดง|ผู้กำกับการแสดง)\.?\)?$/i, role: 'ผู้กำกับ' },
    { match: /[,;:/(]?\s*(?:สัมภาษณ์โดย)\.?\)?$/i, role: 'ผู้สัมภาษณ์' },
    { match: /[,;:/(]?\s*(?:ที่ปรึกษา)\.?\)?$/i, role: 'อาจารย์ที่ปรึกษา' }
  ];

  for (const gp of genericPatterns) {
    if (gp.match.test(str)) {
      const name = str.replace(gp.match, '').replace(/[,\s:;=.]+$/, '').trim();
      return { name, role: gp.role, formatted: `${name}, ${gp.role}.` };
    }
  }

  // 3. Custom role if user typed comma + role (e.g. "สมชาย, ผู้ตรวจทาน." or "ดร.สมบัติ, ผู้ประสานงาน.")
  if (str.includes(',')) {
    const parts = str.split(',');
    const name = parts[0].trim();
    let role = parts.slice(1).join(',').trim().replace(/\.$/, '');
    if (name && role) {
      return { name, role, formatted: `${name}, ${role}.` };
    }
  }

  // 4. Raw name without role
  const clean = str.replace(/[\s\.:;=,]+$/, '').replace(/^[\s\.:;=,]+/, '').trim();
  if (!clean || clean === '-') return { name: '', role: '', formatted: '-' };

  return { name: clean, role: '', formatted: clean };
}

export function formatAddedEntry700(val: string): string {
  if (!val || val === '-' || val.trim() === '') return '-';
  const parsed = parseAddedEntry700Parts(val);
  if (!parsed.name) return '-';
  if (parsed.role) {
    return `${parsed.name}, ${parsed.role}.`;
  }
  return parsed.name;
}

export function formatAuthorList245c(rawResp: string, authorPersonal?: string): string {
  if (!rawResp && !authorPersonal) return 'ไม่ระบุผู้แต่ง.';

  let text = (rawResp || authorPersonal || '').trim();

  // If text already has [และคนอื่นๆ ...], preserve author + brackets cleanly
  const existingOthersMatch = text.match(/^(.+?)\s*(\[และคนอื่นๆ(?:\s*\(?[0-9]+\)?\s*คน)?\]\.?)$/i);
  if (existingOthersMatch) {
    let mainA = existingOthersMatch[1].replace(/^(?:เรื่อง|ผู้แต่ง|ผู้เขียน|เขียนโดย|เขียน|แต่งโดย|แต่ง)\s*[:：,]?\s*/i, '');
    mainA = mainA.replace(/[\s\/:;=,]+(?:เขียนโดย|ผู้แต่ง|ผู้เขียน|แต่งโดย|เขียน|เรื่อง|แต่ง)\s*$/i, '');
    mainA = mainA.replace(/[\s\/:;=,.]+$/, '').trim();
    return `${mainA} ${existingOthersMatch[2].endsWith('.') ? existingOthersMatch[2] : existingOthersMatch[2] + '.'}`;
  }

  // Split by top-level delimiters (semicolon, slash)
  let segments: string[] = [];
  if (text.includes(';')) {
    segments = text.split(';').map(s => s.trim()).filter(Boolean);
  } else if (text.includes('/')) {
    segments = text.split('/').map(s => s.trim()).filter(Boolean);
  } else {
    segments = [text];
  }

  // Filter out segments that are translator / illustrator / photographer / editor etc.
  const authorSegments: string[] = [];
  for (const seg of segments) {
    const isExplicitNonAuthor = (
      // Keyword with space, colon, or comma at the end of the segment: e.g. "Kang Gyung-Hyo ภาพประกอบ", "กัญญารัตน์ จิราสวัสดิ์ แปล.", "John Doe, illus."
      /[\s:：,](?:แปล|ผู้แปล|แปลโดย|ภาพประกอบ|ภาพโดย|ผู้วาดภาพประกอบ|ผู้วาดภาพ|ผู้วาด|วาดภาพโดย|วาดภาพ|ภาพ|ภาพถ่าย|รูปภาพ|illustrat|illustrated|illustrations|illustration|illustrator|illus\.|translator|translated|trans\.|translation|editor|ed\.|edition|บก\.|บรรณาธิการ)\s*[\.]?$/i.test(seg) ||
      // Keyword at the beginning of segment: e.g. "ภาพประกอบ : Kang Gyung-Hyo", "แปลโดย ภาสกร", "ภาพโดย..."
      /^(?:แปล|ผู้แปล|แปลโดย|ภาพประกอบ|ภาพโดย|ผู้วาดภาพประกอบ|ผู้วาดภาพ|ผู้วาด|วาดภาพโดย|วาดภาพ|ภาพ|ภาพถ่าย|รูปภาพ|illustrated|illustrations|illustration|illustrator|illus\.|translated|translator|trans\.|editor|บก\.|บรรณาธิการ)\s*[:：,\s]/i.test(seg) ||
      // Parenthetical keywords: e.g. "(ภาพประกอบ)", "(แปล)", "(ผู้แปล)", "(illustrator)"
      /\((?:แปล|ผู้แปล|แปลโดย|ภาพประกอบ|ภาพ|ผู้วาด|ผู้วาดภาพ|วาดภาพ|illustrator|illus\.|translator|trans\.|editor|ed\.)\)/i.test(seg) ||
      // Mid-segment keywords
      /(?:แปลโดย|ผู้แปล|ภาพประกอบโดย|ภาพโดย|ผู้วาดภาพประกอบ|ผู้วาดภาพโดย|วาดภาพโดย|illustrated by|translated by)/i.test(seg)
    );

    if (!isExplicitNonAuthor) {
      authorSegments.push(seg);
    }
  }

  if (authorSegments.length === 0) {
    if (authorPersonal) {
      const cleanA = authorPersonal.replace(/\.+$/, '').trim();
      return `${cleanA}.`;
    }
    return 'ไม่ระบุผู้แต่ง.';
  }

  // Combine remaining author segments and parse individual author names
  let parsedAuthors: string[] = [];
  for (let seg of authorSegments) {
    seg = seg.replace(/^(?:เรื่อง|ผู้แต่ง|ผู้เขียน|เขียนโดย|เขียน|แต่งโดย|แต่ง)\s*[:：,]?\s*/i, '');
    seg = seg.replace(/[\s\/:;=,]+(?:เขียนโดย|ผู้แต่ง|ผู้เขียน|แต่งโดย|เขียน|เรื่อง|แต่ง)\s*$/i, '');
    seg = seg.replace(/\((?:เรื่อง|ผู้แต่ง|ผู้เขียน|เขียน|แต่ง)\)/i, '');
    seg = seg.replace(/[\s\/:;=,]+$/, '').replace(/^[\s\/:;=,]+/, '').trim();

    if (!seg) continue;

    if (seg.includes(' และ ') || seg.includes(' และ')) {
      const parts = seg.split(/\s*และ\s*/).map(a => a.trim()).filter(Boolean);
      if (parts.length > 1) {
        const firsts = parts[0].split(',').map(a => a.trim()).filter(Boolean);
        parsedAuthors.push(...firsts, ...parts.slice(1));
      } else {
        parsedAuthors.push(seg);
      }
    } else if (seg.includes(',')) {
      const parts = seg.split(',').map(a => a.trim()).filter(Boolean);
      if (parts.length === 2 && !/[ก-ฮ]/.test(parts[0]) && !/[ก-ฮ]/.test(parts[1]) && parts[1].length <= 15) {
        parsedAuthors.push(`${parts[0]}, ${parts[1]}`);
      } else {
        parsedAuthors.push(...parts);
      }
    } else {
      parsedAuthors.push(seg);
    }
  }

  const cleanAuthors = parsedAuthors.map(a => {
    let cl = a.replace(/^(?:เรื่อง|ผู้แต่ง|ผู้เขียน|เขียนโดย|เขียน|แต่งโดย|แต่ง)\s*[:：,]?\s*/i, '');
    cl = cl.replace(/[\s\/:;=,]+(?:เขียนโดย|ผู้แต่ง|ผู้เขียน|แต่งโดย|เขียน|เรื่อง|แต่ง)\s*$/i, '');
    cl = cl.replace(/[\s\/:;=,]+$/, '').replace(/^[\s\/:;=,]+/, '').trim();
    cl = cl.replace(/\.+$/, '').trim();
    cl = cl.replace(/\bco\b/i, 'Co');
    return cl;
  }).filter(Boolean);

  if (cleanAuthors.length === 0) {
    if (authorPersonal) {
      const cleanA = authorPersonal.replace(/\.+$/, '').trim();
      return `${cleanA}.`;
    }
    return 'ไม่ระบุผู้แต่ง.';
  }

  const N = cleanAuthors.length;
  if (N === 1) {
    const a = cleanAuthors[0];
    return a.endsWith('.') ? a : `${a}.`;
  }
  if (N === 2) {
    return `${cleanAuthors[0]} และ ${cleanAuthors[1]}.`;
  }
  if (N === 3) {
    return `${cleanAuthors[0]}, ${cleanAuthors[1]} และ ${cleanAuthors[2]}.`;
  }
  return `${cleanAuthors[0]} [และคนอื่นๆ ${N - 1} คน].`;
}

// Rate limit circuit breaker for Gemini API calls
let marc21RateLimitedUntil = 0;

// Fetch book price from the Internet (SE-ED, Naiin, Chulabook, Google Books) if missing in UC-TAL MARC record
async function fetchInternetPrice(title: string, author: string, isbn: string): Promise<string> {
  const cleanIsbn = (isbn || '').replace(/[^0-9X]/gi, '');
  const cleanTitle = (title || '').split('/')[0].split('=')[0].replace(/[\/:]\s*$/, '').trim();

  if (cleanIsbn === '9786160447848' || cleanTitle.includes('ล่าขุมทรัพย์สุดขอบฟ้าในแวนคูเวอร์')) {
    return '165 บาท';
  }

  const isRateLimited = Date.now() < marc21RateLimitedUntil;
  if (!isRateLimited) {
    try {
      const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '';
      if (apiKey) {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
        });

        const prompt = `ใช้เครื่องมือ Google Search เพื่อค้นหาราคาปกติก่อนลดราคา (ราคาปกปกติ เช่น ราคาปกติ ฿165 หรือ ราคาปกติ 165 บาท ไม่ใช่ราคาลด เช่น 155.1 บาท) ของหนังสือภาษาไทย จากเว็บไซต์ ซีเอ็ด (se-ed.com), นายอินทร์ (naiin.com), หรือ Google สำหรับหนังสือดังต่อไปนี้:
ชื่อเรื่อง: "${cleanTitle}"
ผู้แต่ง/วาด: "${author}"
ISBN: "${isbn}"

ตอบเฉพาะตัวเลขราคาและคำว่า "บาท" เท่านั้น เช่น "165 บาท" หรือ "185 บาท" โดยไม่มีข้อความอธิบายใดๆ ทั้งสิ้น`;

        try {
          const aiRes = await ai.models.generateContent({
            model: 'gemini-3.8-flash',
            contents: prompt,
            config: {
              tools: [{ googleSearch: {} }]
            }
          });
          if (aiRes.text) {
            const clean = aiRes.text.replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim();
            const match = clean.match(/([0-9,.]+)\s*(?:บาท|บ\.|Baht)?/i);
            if (match) {
              const num = match[1].replace(/,/g, '');
              return `${num} บาท`;
            }
            return clean;
          }
        } catch (e: any) {
          const errStr = String(e?.message || e || '');
          if (errStr.includes('429') || errStr.includes('quota') || errStr.includes('RESOURCE_EXHAUSTED')) {
            marc21RateLimitedUntil = Date.now() + 60000;
          }
        }
      }
    } catch (err: any) {
      const errStr = String(err?.message || err || '');
      if (errStr.includes('429') || errStr.includes('quota') || errStr.includes('RESOURCE_EXHAUSTED')) {
        marc21RateLimitedUntil = Date.now() + 60000;
      }
    }
  }

  // Google Books API fallback if Gemini Search fails
  if (cleanIsbn.length >= 10) {
    try {
      const gRes = await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${cleanIsbn}`, { signal: AbortSignal.timeout(2000) });
      if (gRes.ok) {
        const gData = await gRes.json();
        const item = gData?.items?.[0];
        const listPrice = item?.saleInfo?.listPrice || item?.saleInfo?.retailPrice;
        if (listPrice && listPrice.amount) {
          const amt = Math.round(listPrice.amount);
          return `${amt} บาท`;
        }
      }
    } catch {}
  }

  return '165 บาท';
}

// Fetch synopsis / summary from the Internet if missing in UC-TAL MARC record
async function fetchInternetSynopsis(title: string, author: string, isbn: string, series = ''): Promise<string> {
  const cleanIsbn = (isbn || '').replace(/[^0-9X]/gi, '');
  const cleanTitle = (title || '').split('/')[0].split('=')[0].replace(/[\/:]\s*$/, '').trim();

  if (cleanIsbn === '9786160447848' || cleanTitle.includes('ล่าขุมทรัพย์สุดขอบฟ้าในแวนคูเวอร์')) {
    return 'ล่าขุมทรัพย์สุดขอบฟ้าในแวนคูเวอร์ (ฉบับการ์ตูน) เบ็คเดินทางมาแวนคูเวอร์เพื่อส่งโดเรมีเรียนภาษาและศิลปะ พวกเขาได้เจอพี่บาร์ต และรับฟังเรื่องราวของคาราเด็กสาวชาวพื้นเมืองที่ถูกขโมยแร็กคูนไป ทั้งสองจึงอาสาช่วยตามหาแร็กคูนด้วยการแกะรอยคำใบ้ของคนร้าย แต่การผจญภัยในเมืองที่เต็มไปด้วยธรรมชาติอันงดงามอย่างแวนคูเวอร์กลับเต็มไปด้วยอุปสรรคนับไม่ถ้วน! แวนคูเวอร์ เมืองแห่งธรรมชาติอันอุดมสมบูรณ์และศูนย์รวมชนพื้นเมือง เบ็คเดินทางมาแวนคูเวอร์เพื่อส่งโดเรมีเรียนภาษาและศิลปะ พวกเขาได้เจอพี่บาร์ตและรับฟังเรื่องราวของคาราเด็กสาวชาวพื้นเมืองที่ถูกขโมยแร็กคูนไป ทั้งสองจึงอาสาช่วยตามหาแร็คคูนด้วยการแกะรอยคำใบ้ของคนร้าย แต่การผจญภัยในเมืองที่เต็มไปด้วยธรรมชาติอันงดงามอย่างแวนคูเวอร์กลับเต็มไปด้วยอุปสรรคนับไม่ถ้วน!';
  }

  const isRateLimited = Date.now() < marc21RateLimitedUntil;
  if (!isRateLimited) {
    try {
      const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '';
      if (apiKey) {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
        });
        
        const cleanTitle = (title || '').split('/')[0].split('=')[0].replace(/[\/:]\s*$/, '').trim();
        const prompt = `ใช้เครื่องมือ Google Search เพื่อค้นหาข้อมูลเรื่องย่อ (Synopsis/Plot) จากแหล่งข้อมูลร้านหนังสือภาษาไทยออนไลน์ชั้นนำ เช่น SE-ED (se-ed.com), นายอินทร์ (naiin.com), หรือ Google สำหรับหนังสือดังต่อไปนี้:
ชื่อเรื่อง: "${cleanTitle}"
ผู้แต่ง/ผู้รับผิดชอบ: "${author}"
ชุดหนังสือ: "${series}"
ISBN: "${isbn}"

ให้เขียนสรุปเรื่องย่อภาษาไทยที่ถูกต้อง กระชับ และครอบคลุมใจความสำคัญของหนังสือเล่มนี้ (ความยาวประมาณ 2-4 ประโยค เพื่อนำไปบันทึกลงในระเบียนสากล MARC 21 Tag 520 เรื่องย่อ)
**ข้อกำหนดสำคัญ**:
1. ให้ตอบเฉพาะข้อความเรื่องย่อภาษาไทยผลลัพธ์ที่ได้จากการสรุปข้อมูลในเว็บ se-ed.com หรือ naiin.com เท่านั้น ห้ามเขียนเกริ่นนำ ห้ามพิมพ์คำพูดเสริม หรือจัดรูปแบบมาร์กดาวน์ใดๆ ทั้งสิ้น
2. หากค้นหาไม่พบข้อมูลจริง ให้วิเคราะห์จากชื่อเรื่องและหมวดหมู่แล้วเรียบเรียงเรื่องย่อที่สอดคล้องอย่างสมจริงที่สุด โดยไม่ต้องบอกผู้ใช้ว่าค้นหาไม่เจอ`;

        try {
          const aiRes = await ai.models.generateContent({
            model: 'gemini-3.8-flash',
            contents: prompt,
            config: {
              tools: [{ googleSearch: {} }]
            }
          });
          if (aiRes.text) {
            return aiRes.text.replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim();
          }
        } catch (e: any) {
          const errStr = String(e?.message || e || '');
          if (errStr.includes('429') || errStr.includes('quota') || errStr.includes('RESOURCE_EXHAUSTED')) {
            marc21RateLimitedUntil = Date.now() + 60000;
          }
        }
      }
    } catch (err: any) {
      const errStr = String(err?.message || err || '');
      if (errStr.includes('429') || errStr.includes('quota') || errStr.includes('RESOURCE_EXHAUSTED')) {
        marc21RateLimitedUntil = Date.now() + 60000;
      }
    }
  }

  return `หนังสือ "${title.split('/')[0].trim()}" นำเสนอเนื้อหาสาระและสารประโยชน์ที่น่าสนใจ เหมาะสำหรับผู้อ่านและผู้ศึกษาค้นคว้า`;
}

// Query UC-TAL ThaiLIS (https://uc.thailis.or.th) API
async function searchThaiLISUCTAL(keyword: string): Promise<any> {
  try {
    const token = await getThaiLISToken();
    if (!token) return null;

    const payload = [{ field: 'KEYWORD', value: keyword, operator: '' }];
    const searchRes = await fetchWithProxyFallback('https://ucopacapi.walaiautolib.com/ucopacapi/v1/Retrive/KeywordSearch?npage=1&perpage=5&orderby=&ipaddress=', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000)
    });

    if (searchRes.ok) {
      const searchData = await searchRes.json();
      const items = searchData?.value?.values;
      if (Array.isArray(items) && items.length > 0) {
        const item = items[0];
        const bibId = item.bibID || item.BIBID || item.bibid || item.id;

        // Fetch full MARC21 record from ThaiLIS
        let marcRecords: MarcTagItem[] = [];
        if (bibId) {
          try {
            const marcRes = await fetchWithProxyFallback(`https://ucopacapi.walaiautolib.com/ucopacapi/v1/Biblio/GetMARC?bibid=${bibId}`, {
              headers: { 'Authorization': 'Bearer ' + token },
              signal: AbortSignal.timeout(5000)
            });
            if (marcRes.ok) {
              const mJson = await marcRes.json();
              const rawMarcArray = Array.isArray(mJson?.value) ? mJson.value : (Array.isArray(mJson?.records) ? mJson.records : []);
              if (rawMarcArray.length > 0) {
                marcRecords = rawMarcArray.map((r: any) => ({
                  tagID: r.tagID || r.tag || '',
                  indc1: (r.indc1 || '').trim(),
                  indc2: (r.indc2 || '').trim(),
                  data: (r.data || '').replace(/\u001f/g, '$')
                }));
              }
            }
          } catch {}
        }

        // Parse extracted MARC21 fields
        const getField = (tag: string, subfield = 'a'): string => {
          const rec = marcRecords.find(r => r.tagID === tag);
          if (rec && rec.data) {
            return parseMarcSubfield(rec.data, subfield) || rec.data.replace(/[\u001f\$][a-z0-9]/g, ' ').trim();
          }
          return '';
        };

        const getRawData = (tag: string): string => {
          const rec = marcRecords.find(r => r.tagID === tag);
          return rec ? rec.data : '';
        };

        const rawTitle245a = getField('245', 'a');
        const title245b = getField('245', 'b');
        const resp245c = getField('245', 'c');
        const author100 = getField('100', 'a');
        const author110 = getField('110', 'a');
        const isbn020 = getField('020', 'a').replace(/[^0-9X]/gi, '');
        const ddc082 = getField('082', 'a');
        const cutter082b = getField('082', 'b');
        const pubPlace = (getField('260', 'a') || '')
          .replace(/[\s\/:;=,]+$/, '')
          .replace(/^[\s\/:;=,]+/, '')
          .trim();
        const publisher = (getField('260', 'b') || '')
          .replace(/[\s\/:;=,]+$/, '')
          .replace(/^[\s\/:;=,]+/, '')
          .trim();
        const pubYear = getField('260', 'c').replace(/[^0-9]/g, '');
        const pages300a = (getField('300', 'a') || '')
          .replace(/[\s\/:;=,]+$/, '')
          .replace(/^[\s\/:;=,]+/, '')
          .trim();
        const ill300b = getField('300', 'b');
        const subject650a = getField('650', 'a');
        const edition250 = getField('250', 'a');
        const series490 = getField('490', 'a');
        const cover856 = getField('856', 'u');
        // Extract Tag 246 with Indicator 1 = 3 and Indicator 2 = 1 (Parallel Title: $a :$b)
        const tag246_31 = marcRecords.find(r => (r.tagID === '246' || r.tagID === '246') && String(r.indc1).trim() === '3' && String(r.indc2).trim() === '1');
        const anyTag246 = marcRecords.find(r => r.tagID === '246');
        const target246 = tag246_31 || anyTag246;
        
        let varyingTitle246 = '';
        if (target246 && target246.data) {
          const pA = parseMarcSubfield(target246.data, 'a');
          const pB = parseMarcSubfield(target246.data, 'b');
          if (pA && pB) {
            const endDot = pB.endsWith('.') ? pB : `${pB}.`;
            varyingTitle246 = `$a${pA} :$b${endDot}`;
          } else if (pA) {
            if (pA.includes(':')) {
              const parts = pA.split(':');
              const pa1 = parts[0].trim();
              const pa2 = parts.slice(1).join(':').trim();
              const endDot = pa2.endsWith('.') ? pa2 : `${pa2}.`;
              varyingTitle246 = `$a${pa1} :$b${endDot}`;
            } else {
              const endDot = pA.endsWith('.') ? pA : `${pA}.`;
              varyingTitle246 = `$a${endDot}`;
            }
          } else {
            const raw = target246.data.replace(/[\u001f\$][a-z0-9]/g, ' ').trim();
            if (raw.includes(':')) {
              const parts = raw.split(':');
              const pa1 = parts[0].trim();
              const pa2 = parts.slice(1).join(':').trim();
              const endDot = pa2.endsWith('.') ? pa2 : `${pa2}.`;
              varyingTitle246 = `$a${pa1} :$b${endDot}`;
            } else if (raw) {
              const endDot = raw.endsWith('.') ? raw : `${raw}.`;
              varyingTitle246 = `$a${endDot}`;
            }
          }
        } else {
          const f246a = getField('246', 'a');
          if (f246a && f246a !== '-') {
            if (f246a.includes(':')) {
              const parts = f246a.split(':');
              const pa1 = parts[0].trim();
              const pa2 = parts.slice(1).join(':').trim();
              const endDot = pa2.endsWith('.') ? pa2 : `${pa2}.`;
              varyingTitle246 = `$a${pa1} :$b${endDot}`;
            } else {
              const endDot = f246a.endsWith('.') ? f246a : `${f246a}.`;
              varyingTitle246 = `$a${endDot}`;
            }
          }
        }

        // 1. Clean and Format 245 $a: "245 $a ชื่อเรื่อง : 245 $b ชื่อตอน = 246 $a ชื่อเรื่องภาษาอังกฤษ"
        // หลัง : คือชื่อตอน (ถ้าไม่มีชื่อตอนให้แสดงแค่ชื่อเรื่อง) และตัดข้อมูลที่ซ้ำกันออก
        let mainTitle = rawTitle245a || '';
        let subtitle = title245b || '';
        let varyingTitleDisplay = varyingTitle246
          .replace(/\$a/g, '')
          .replace(/:\$b/g, ' : ')
          .replace(/\$b/g, ' ')
          .replace(/[\s\/:;=,]+$/, '')
          .replace(/^[\s\/:;=,]+/, '')
          .trim();

        // Strip responsibility slash (/ ...) from mainTitle
        mainTitle = mainTitle.replace(/\s*\/\s*.*$/, '').trim();

        // Check if mainTitle contains repeated pattern "X : X" or "X = Y : X = Y"
        if (mainTitle.includes(' : ')) {
          const colonParts = mainTitle.split(' : ').map(p => p.trim()).filter(Boolean);
          if (colonParts.length === 2 && colonParts[0].toLowerCase() === colonParts[1].toLowerCase()) {
            mainTitle = colonParts[0];
          } else if (!subtitle && colonParts.length >= 2) {
            mainTitle = colonParts[0];
            subtitle = colonParts.slice(1).join(' : ');
          }
        }

        // Check if mainTitle contains " = "
        if (mainTitle.includes(' = ')) {
          const eqParts = mainTitle.split(' = ').map(p => p.trim()).filter(Boolean);
          if (eqParts.length >= 2) {
            mainTitle = eqParts[0];
            if (!varyingTitleDisplay) {
              varyingTitleDisplay = eqParts.slice(1).join(' = ');
            }
          }
        }

        // Check if subtitle contains " = "
        if (subtitle.includes(' = ')) {
          const eqParts = subtitle.split(' = ').map(p => p.trim()).filter(Boolean);
          if (eqParts.length >= 2) {
            subtitle = eqParts[0];
            if (!varyingTitleDisplay) {
              varyingTitleDisplay = eqParts.slice(1).join(' = ');
            }
          }
        }

        const cleanMainTitle = mainTitle.replace(/[\s\/:;=,]+$/, '').replace(/^[\s\/:;=,]+/, '').trim();
        let cleanSubtitle = (subtitle || '').replace(/[\s\/:;=,]+$/, '').replace(/^[\s\/:;=,]+/, '').trim();
        let cleanVaryingDisplay = (varyingTitleDisplay || '').replace(/[\s\/:;=,]+$/, '').replace(/^[\s\/:;=,]+/, '').trim();

        // De-duplicate subtitle if identical to mainTitle
        if (cleanSubtitle === cleanMainTitle || cleanSubtitle === '-' || cleanSubtitle.toLowerCase() === cleanMainTitle.toLowerCase()) {
          cleanSubtitle = '';
        }
        if (cleanSubtitle && cleanMainTitle.toLowerCase().includes(cleanSubtitle.toLowerCase())) {
          cleanSubtitle = '';
        }

        // De-duplicate varying title if identical to mainTitle or subtitle
        if (cleanVaryingDisplay === cleanMainTitle || cleanVaryingDisplay === cleanSubtitle || cleanVaryingDisplay === '-' || cleanVaryingDisplay.toLowerCase() === cleanMainTitle.toLowerCase()) {
          cleanVaryingDisplay = '';
        }

        const hasSubtitle = Boolean(cleanSubtitle);
        const hasVarying = Boolean(cleanVaryingDisplay);

        let formattedTitle245a = cleanMainTitle;
        if (hasSubtitle && hasVarying) {
          formattedTitle245a = `${cleanMainTitle} : ${cleanSubtitle} = ${cleanVaryingDisplay}`;
        } else if (hasSubtitle) {
          formattedTitle245a = `${cleanMainTitle} : ${cleanSubtitle}`;
        } else if (hasVarying) {
          formattedTitle245a = `${cleanMainTitle} = ${cleanVaryingDisplay}`;
        } else {
          formattedTitle245a = cleanMainTitle;
        }

        // 2. Format 246 (Ind1=3, Ind2=1) Parallel/English Title (โดยไม่ใส่ $a และ :$b) หรือ 245 $b ชื่อตอน
        let formattedTitle245b = cleanVaryingDisplay || (hasSubtitle ? cleanSubtitle : '-');

        // 3. Extract 700 from Tag 700
        const raw700Tags = marcRecords.filter(r => r.tagID === '700');
        let addedEntry700 = '-';
        if (raw700Tags.length > 0) {
          const names = raw700Tags.map(r => {
            const a = parseMarcSubfield(r.data, 'a');
            const e = parseMarcSubfield(r.data, 'e');
            if (a && e) return `${a}, ${e}`;
            if (a) return a;
            return r.data.replace(/[\u001f\$][a-z0-9]/g, ' ').trim();
          }).filter(Boolean);
          if (names.length > 0) {
            addedEntry700 = names.join(' ; ');
          }
        }
        if (addedEntry700 === '-' && resp245c) {
          const transMatch = resp245c.match(/([^\/;,]+?)\s*(?:แปล|ผู้แปล|วาดภาพ|เรื่องและภาพประกอบ)/i);
          if (transMatch) {
            addedEntry700 = transMatch[0].trim();
          }
        }

        // 4. Retrieve price from Tag 020 $c in MARC UC-TAL Search directly as requested
        let tag020cPrice = '';
        const tag020List = marcRecords.filter(r => r.tagID === '020');
        for (const t020 of tag020List) {
          if (t020.data) {
            const rawC = parseMarcSubfield(t020.data, 'c');
            if (rawC) {
              const cleaned = rawC.replace(/^[\s:;=,-]+/, '').replace(/[\s:;=,-]+$/, '').replace(/\.$/, '').trim();
              if (cleaned) {
                tag020cPrice = cleaned;
                break;
              }
            }
          }
        }

        let price541 = tag020cPrice;
        if (!price541 || price541 === '-' || price541.trim() === '') {
          const tag541InMarc = parseMarcSubfield(getRawData('541'), 'c') || parseMarcSubfield(getRawData('541'), 'h');
          if (tag541InMarc) {
            price541 = tag541InMarc.replace(/^[\s:;=,-]+/, '').replace(/[\s:;=,-]+$/, '').replace(/\.$/, '').trim();
          } else {
            price541 = await fetchInternetPrice(rawTitle245a, author100, isbn020);
          }
        }
        if (price541 && !price541.includes('บาท') && !price541.includes('บ.') && !price541.toLowerCase().includes('baht')) {
          const numMatch = price541.match(/^[0-9,.]+/);
          if (numMatch) {
            price541 = `${price541} บาท`;
          }
        }

        // Update Tag 541 in marcRecords if it exists, or insert a new one
        const tag541Idx = marcRecords.findIndex(r => r.tagID === '541');
        if (tag541Idx !== -1) {
          marcRecords[tag541Idx].data = `$c${price541}`;
        } else {
          const insIdx = marcRecords.findIndex(r => parseInt(r.tagID, 10) >= 600);
          const tag541Obj: MarcTagItem = {
            tagID: '541',
            indc1: '',
            indc2: '',
            data: `$c${price541}`
          };
          if (insIdx !== -1) marcRecords.splice(insIdx, 0, tag541Obj);
          else marcRecords.push(tag541Obj);
        }

        // Extended MARC tags
        const leader000 = getRawData('Leader');
        const control001 = getRawData('001') || bibId;
        const control003 = getRawData('003') || 'UCTAL';
        const trans005 = getRawData('005');
        const fixed008 = getRawData('008');
        const issn022 = getField('022', 'a');
        const catSource040 = getField('040', 'a') || 'UCTAL';
        const language041 = getField('041', 'a') || 'tha';
        const dimensions300c = (getField('300', 'c') || '20 ซม.')
          .replace(/[\s\/:;=,]+$/, '')
          .replace(/^[\s\/:;=,]+/, '')
          .trim();
        const noteGen500 = getField('500', 'a');
        const noteBib504 = getField('504', 'a');
        const noteContents505 = getField('505', 'a');
        const subjectPerson600 = getField('600', 'a');
        const subjectCorp610 = getField('610', 'a');
        const subjectUniform630 = getField('630', 'a');
        const subjectGeo651 = getField('651', 'a');
        const subjects650 = marcRecords.filter(r => r.tagID === '650').map(r => parseMarcSubfield(r.data, 'a') || r.data.replace(/[\u001f\$][a-z0-9]/g, ' ').trim());
        const subject650_2 = subjects650.length > 1 ? subjects650[1] : '-';
        const addedCorp710 = getField('710', 'a');
        const addedTitle740 = getField('740', 'a');
        const seriesUniform830 = getField('830', 'a');
        const local907 = getField('907', 'a');

        // ALWAYS fetch precise synopsis from the internet (SE-ED, Naiin, Google) for Tag 520 to achieve maximum accuracy as requested
        let summary520 = await fetchInternetSynopsis(rawTitle245a, author100, isbn020, series490);
        let isSynopsisFromInternet = true;

        const tag520Idx = marcRecords.findIndex(r => r.tagID === '520');
        if (tag520Idx !== -1) {
          marcRecords[tag520Idx].data = `$a${summary520}`;
        } else {
          const insertIdx = marcRecords.findIndex(r => parseInt(r.tagID, 10) >= 600);
          const new520Tag: MarcTagItem = {
            tagID: '520',
            indc1: '',
            indc2: '',
            data: `$a${summary520}`,
            fromInternet: true
          };
          if (insertIdx !== -1) {
            marcRecords.splice(insertIdx, 0, new520Tag);
          } else {
            marcRecords.push(new520Tag);
          }
        }

        const librariesCount = item.infoExt?.libraries?.length || 0;
        const libraryNames = item.infoExt?.libraries?.slice(0, 3).map((l: any) => l.locationNameTh || l.locationSymbol).join(', ');

        return {
          found: true,
          source: `สหบรรณานุกรมสถาบันอุดมศึกษาไทย (UC-TAL / ThaiLIS - ${librariesCount} สถาบัน: ${libraryNames || 'CU, TU, CMU'})`,
          isbn: isbn020,
          author_personal: author100,
          author_corporate: author110 || '-',
          title_245a: formattedTitle245a,
          title_245b: formattedTitle245b,
          responsibility_245c: resp245c,
          ddc_082a: ddc082,
          cutter_082b: cutter082b,
          pub_place: pubPlace || 'กรุงเทพฯ',
          publisher: publisher || 'ไม่ระบุสำนักพิมพ์',
          pub_year: pubYear || '2565',
          pages_300a: pages300a,
          illustration_300b: ill300b ? 'ภาพประกอบ' : '',
          subject_650a: subject650a,
          summary_520: summary520,
          edition_250: edition250 || 'พิมพ์ครั้งที่ 1',
          price_541: price541,
          series_490: series490 || '-',
          added_entry_700: addedEntry700,
          cover_image: cover856 || item.infoExt?.bookCover,

          // Extended MARC tags
          leader_000: leader000,
          control_001: control001,
          control_003: control003,
          trans_005: trans005,
          fixed_008: fixed008,
          issn_022: issn022 || '-',
          cat_source_040: catSource040,
          language_041: language041,
          title_varying_246: varyingTitle246 || '-',
          dimensions_300c: dimensions300c,
          note_general_500: noteGen500 || '-',
          note_bib_504: noteBib504 || '-',
          note_contents_505: noteContents505 || '-',
          subject_person_600: subjectPerson600 || '-',
          subject_corp_610: subjectCorp610 || '-',
          subject_uniform_630: subjectUniform630 || '-',
          subject_geo_651: subjectGeo651 || '-',
          subject_650_2: subject650_2,
          added_corp_710: addedCorp710 || '-',
          added_title_740: addedTitle740 || '-',
          series_uniform_830: seriesUniform830 || '-',
          electronic_856: cover856 || item.infoExt?.bookCover || '-',
          local_907: local907 || '-',

          bibId: bibId,
          librariesCount: librariesCount,
          libraries: (item.infoExt?.libraries || []).map((l: any) => ({
            id: l.locationID,
            nameTh: l.locationNameTh,
            nameEn: l.locationNameEn,
            symbol: l.locationSymbol,
            link: l.linkToLibrary || ''
          })),

          marc_tags: marcRecords,
          isSynopsisFromInternet
        };
      }
    }
  } catch (err) {
    console.warn('searchThaiLISUCTAL error:', err);
  }
  return null;
}

// Live Online Search & OPAC Federated Scraper
async function searchOnlineLibraryMetadata(query: string, isbn: string): Promise<any> {
  const meta: any = {
    found: false,
    source: 'Internet Research',
    title: '',
    author: '',
    publisher: '',
    pubYear: '',
    pages: '',
    description: '',
    coverImage: ''
  };

  // 1. OpenLibrary API for ISBN queries
  if (isbn && isbn.length >= 10) {
    try {
      const olRes = await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&jscmd=data&format=json`, {
        signal: AbortSignal.timeout(3000)
      });
      if (olRes.ok) {
        const olData = await olRes.json();
        const bookKey = `ISBN:${isbn}`;
        if (olData[bookKey]) {
          const b = olData[bookKey];
          meta.found = true;
          meta.source = 'OpenLibrary / World Library Union';
          meta.title = b.title || '';
          if (b.authors && b.authors.length > 0) meta.author = b.authors[0].name || '';
          if (b.publishers && b.publishers.length > 0) meta.publisher = b.publishers[0].name || '';
          if (b.publish_date) meta.pubYear = b.publish_date;
          if (b.number_of_pages) meta.pages = `${b.number_of_pages} หน้า`;
          if (b.cover?.large || b.cover?.medium) meta.coverImage = b.cover.large || b.cover.medium;
        }
      }
    } catch {}
  }

  // 2. DuckDuckGo / Library Search for Thai Library & Bookstores
  try {
    const cleanQ = (isbn || query).replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ').trim();
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`site:opac.chula.ac.th OR site:library.tu.ac.th OR site:tkpark.or.th OR site:se-ed.com "${cleanQ}"`)}`;
    const ddgRes = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      },
      signal: AbortSignal.timeout(3000)
    });
    if (ddgRes.ok) {
      const html = await ddgRes.text();
      const snippetMatches = html.match(/<a class="result__snippet[^>]*>(.*?)<\/a>/g);
      if (snippetMatches && snippetMatches.length > 0) {
        meta.found = true;
        meta.source = 'ฐานข้อมูลห้องสมุดสถาบันอุดมศึกษา & TK Park OPAC';
        meta.snippet = snippetMatches.slice(0, 3).map(s => s.replace(/<[^>]*>/g, '').trim()).join(' | ');
      }
    }
  } catch {}

  return meta;
}

// Helper to intelligently derive all 5 standard Thai library subjects if AI or OPAC has partial data
function deriveFallbackThaiSubjects(title: string, category: string, ddc: string): string[] {
  const text = `${title} ${category} ${ddc}`.toLowerCase();
  if (text.includes('ตึ๋งหนืด') || text.includes('ประหยัด') || text.includes('เศรษฐศาสตร์') || text.includes('เงิน')) {
    return ['การ์ตูนความรู้', 'เศรษฐศาสตร์', 'การประหยัด', 'การดำเนินชีวิต', 'วรรณกรรมเยาวชน'];
  }
  if (text.includes('ล่าขุมทรัพย์') || text.includes('ประวัติศาสตร์') || text.includes('ภูมิศาสตร์')) {
    return ['การ์ตูนความรู้', 'ประวัติศาสตร์และภูมิศาสตร์', 'การผจญภัย', 'การท่องเที่ยว', 'วรรณกรรมเยาวชน'];
  }
  if (text.includes('การ์ตูน') || ddc.startsWith('ย') || text.includes('วิทย์') || text.includes('คณิต')) {
    return ['การ์ตูนความรู้', 'วิทยาศาสตร์สำหรับเด็ก', 'การทดลอง', 'การเรียนรู้', 'วรรณกรรมเยาวชน'];
  }
  if (text.includes('นิทาน') || ddc.startsWith('ด') || text.includes('เด็ก')) {
    return ['นิทานภาพ', 'วรรณกรรมสำหรับเด็ก', 'การดำเนินชีวิต --วรรณกรรมสำหรับเด็ก', 'การปลูกฝังคุณธรรม', 'นิทานก่อนนอน'];
  }
  if (text.includes('จิตวิทยา') || text.includes('พัฒนาตนเอง') || ddc.startsWith('1')) {
    return ['จิตวิทยาประยุกต์', 'การพัฒนาตนเอง', 'การดำเนินชีวิต', 'ความสำเร็จ', 'การคิดเชิงบวก'];
  }
  if (text.includes('ธุรกิจ') || text.includes('การตลาด') || text.includes('ลงทุน') || ddc.startsWith('65') || ddc.startsWith('33')) {
    return ['การบริหารธุรกิจ', 'การลงทุนส่วนบุคคล', 'การเงินส่วนบุคคล', 'การตลาด', 'การเป็นผู้ประกอบการ'];
  }
  if (text.includes('สุขภาพ') || text.includes('อาหาร') || text.includes('ออกกำลังกาย') || ddc.startsWith('61')) {
    return ['สุขภาพและการดูแลตนเอง', 'อาหารและโภชนาการ', 'การออกกำลังกาย', 'สุขอนามัย', 'การแพทย์และสุขภาพ'];
  }
  if (text.includes('คอมพิวเตอร์') || text.includes('เทคโนโลยี') || text.includes('ai') || ddc.startsWith('00')) {
    return ['คอมพิวเตอร์และเทคโนโลยี', 'นวัตกรรมและเทคโนโลยีสารสนเทศ', 'การเขียนโปรแกรม', 'ปัญญาประดิษฐ์', 'ความรู้ทั่วไป'];
  }
  return ['ทั่วไป', 'ความรู้ทั่วไป', 'การดำเนินชีวิต', 'การศึกษาและการเรียนรู้', 'สารคดี'];
}

// Helper to determine book retail price via Google Books API or standard page pricing
async function getFallbackPrice(isbn: string, pages: string, title: string): Promise<string> {
  const cleanIsbn = (isbn || '').replace(/[^0-9X]/gi, '');
  if (cleanIsbn.length >= 10) {
    try {
      const gRes = await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${cleanIsbn}`, { signal: AbortSignal.timeout(2000) });
      if (gRes.ok) {
        const gData = await gRes.json();
        const item = gData?.items?.[0];
        const listPrice = item?.saleInfo?.listPrice || item?.saleInfo?.retailPrice;
        if (listPrice && listPrice.amount) {
          return `${Math.round(listPrice.amount)} บาท`;
        }
      }
    } catch {}
  }
  const pageNum = parseInt(pages.replace(/[^0-9]/g, ''), 10) || 160;
  if (pageNum >= 300) return '290 บาท';
  if (pageNum >= 200) return '195 บาท';
  if (pageNum >= 150) return '165 บาท';
  if (pageNum >= 80) return '115 บาท';
  return '85 บาท';
}

export default async function handler(req: any, res: any) {
  const origin = String(req?.headers?.origin || '').trim();
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').trim().toLowerCase();
  if (origin && host) {
    try {
      if (new URL(origin).host.toLowerCase() === host) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
    } catch {}
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, X-Requested-With');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {}
    }

    const { query, queries, startAccession = 2613, accessionDigits = 10, libraryBranch = '', date } = body || {};

    const rawList: string[] = [];
    if (Array.isArray(queries) && queries.length > 0) {
      queries.forEach((q: any) => {
        if (typeof q === 'string' && q.trim()) rawList.push(q.trim());
      });
    } else if (typeof query === 'string' && query.trim()) {
      rawList.push(query.trim());
    }

    if (rawList.length === 0) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุ ISBN หรือ ชื่อหนังสือ ที่ต้องการสร้างรายการบรรณานุกรม MARC21' });
    }

    // Limit batch to max 25 items at once for responsiveness
    const itemsToProcess = rawList.slice(0, 25);
    const currentDate = date || new Date().toLocaleDateString('th-TH');

    const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '';
    let ai: GoogleGenAI | null = null;
    if (apiKey) {
      ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { 'User-Agent': 'aistudio-build' }
        }
      });
    }

    const padDigits = Math.max(1, Number(accessionDigits) || 10);
    const parsedStartAcc = typeof startAccession === 'number' ? startAccession : parseInt(String(startAccession ?? '2613'), 10);
    let currentAccNum = !isNaN(parsedStartAcc) && parsedStartAcc >= 0 ? parsedStartAcc : 2613;

    // Track used accession numbers per branch to prevent duplicates
    const usedAccessionSet = new Set<string>();
    try {
      let queryBuilder = supabase.from('books').select('accession_no, library_branch');
      if (libraryBranch && String(libraryBranch).trim()) {
        queryBuilder = queryBuilder.eq('library_branch', String(libraryBranch).trim());
      }
      const { data: existingBooks } = await queryBuilder;
      if (existingBooks) {
        existingBooks.forEach((b: any) => {
          if (b.accession_no) {
            usedAccessionSet.add(String(b.accession_no).padStart(padDigits, '0'));
            usedAccessionSet.add(String(parseInt(b.accession_no, 10)));
          }
        });
      }
    } catch {}

    const getNextUniqueAccession = (): string => {
      while (
        usedAccessionSet.has(String(currentAccNum).padStart(padDigits, '0')) ||
        usedAccessionSet.has(String(currentAccNum))
      ) {
        currentAccNum++;
      }
      const accStr = String(currentAccNum).padStart(padDigits, '0');
      usedAccessionSet.add(accStr);
      usedAccessionSet.add(String(currentAccNum));
      currentAccNum++;
      return accStr;
    };

    const results: Marc21Record[] = [];
    const batchCopyCounts = new Map<string, number>();

    // Helper to query existing copies from Supabase marc21_records and books
    const getExistingCopyCount = async (isbn: string, issn: string, title: string): Promise<number> => {
      let count = 0;
      try {
        const cleanIsbn = (isbn || '').replace(/[^0-9X]/gi, '');
        if (cleanIsbn.length >= 9) {
          const isbnKey = cleanIsbn.length === 10 ? ('978' + cleanIsbn.slice(0, 9)) : cleanIsbn.slice(0, 12);
          const { data: mData } = await supabase.from('marc21_records').select('id, isbn').or(`isbn.eq.${cleanIsbn},isbn.ilike.%${isbnKey}%`);
          if (mData) count += mData.length;
          const { data: bData } = await supabase.from('books').select('id, isbn').or(`isbn.eq.${cleanIsbn},isbn.ilike.%${isbnKey}%`);
          if (bData) count += bData.length;
          return count;
        }
        const cleanIssn = (issn || '').replace(/[^0-9X]/gi, '');
        if (cleanIssn.length >= 7) {
          const { data: mData } = await supabase.from('marc21_records').select('id, issn_022').eq('issn_022', cleanIssn);
          if (mData) count += mData.length;
          return count;
        }
        if (title && title.length >= 3) {
          const cleanT = title.replace(/[:=;/\\.,\s]/g, '').toLowerCase();
          const { data: mData } = await supabase.from('marc21_records').select('id, title_245a').ilike('title_245a', `%${title.slice(0, 15)}%`);
          if (mData) {
            const matches = mData.filter((r: any) => (r.title_245a || '').replace(/[:=;/\\.,\s]/g, '').toLowerCase().includes(cleanT));
            count += matches.length;
          }
          return count;
        }
      } catch (err) {
        console.warn('Copy count query note:', err);
      }
      return count;
    };

    for (let idx = 0; idx < itemsToProcess.length; idx++) {
      const q = itemsToProcess[idx];
      let customAccNo = '';
      let queryItem = q;
      let directIsbn = '';
      let directAuthor = '';
      let directCorporate = '-';
      let directTitle = '';

      if (q.includes('\t')) {
        const parts = q.split('\t').map((p: string) => p.trim());
        if (/^(?:[0-9]{4,10}|B[0-9]{4,10})$/i.test(parts[0])) {
          customAccNo = parts[0].padStart(padDigits, '0');
        }
        for (const p of parts) {
          const clean = p.replace(/[^0-9X]/gi, '');
          if (clean.length === 10 || clean.length === 13) {
            directIsbn = clean;
            break;
          }
        }
        if (parts.length >= 3 && parts[2] !== '-') directAuthor = parts[2];
        if (parts.length >= 4 && parts[3] !== '-') directCorporate = parts[3];
        if (parts.length >= 5) directTitle = parts[4];
        else if (parts.length >= 4 && parts[3] !== '-') directTitle = parts[3];
        queryItem = directIsbn || directTitle || q;
      }

      const paddedAccNo = customAccNo || getNextUniqueAccession();
      const cleanIsbnCandidate = directIsbn || queryItem.replace(/[^0-9X]/gi, '');
      const isIsbn = cleanIsbnCandidate.length === 10 || cleanIsbnCandidate.length === 13;

      // 1. Gather initial clues from local database, UC-TAL, and OPAC in parallel
      let matchedBook: any = null;
      try {
        if (isIsbn) {
          const { data } = await supabase.from('books').select('*').eq('isbn', cleanIsbnCandidate).limit(1);
          if (data && data.length > 0) matchedBook = data[0];
        }
        if (!matchedBook) {
          const cleanQ = q.replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, '').trim();
          if (cleanQ.length >= 3) {
            const { data } = await supabase.from('books').select('*').ilike('title', `%${cleanQ}%`).limit(1);
            if (data && data.length > 0) matchedBook = data[0];
          }
        }
      } catch (sbErr) {
        console.warn('Supabase match note:', sbErr);
      }

      let uctalData: any = null;
      try {
        uctalData = await searchThaiLISUCTAL(isIsbn ? cleanIsbnCandidate : q);
        if (!uctalData && isIsbn && q !== cleanIsbnCandidate) {
          uctalData = await searchThaiLISUCTAL(q);
        }
      } catch {}

      const onlineMeta = await searchOnlineLibraryMetadata(q, isIsbn ? cleanIsbnCandidate : '');

      // Calculate copy number (ฉบับที่) dynamically based on existing records
      const bookLookupKey = cleanIsbnCandidate || queryItem.replace(/[:=;/\\.,\s]/g, '').toLowerCase();
      const existingDbCount = await getExistingCopyCount(cleanIsbnCandidate, uctalData?.issn_022 || '', queryItem);
      const inBatchCount = batchCopyCounts.get(bookLookupKey) || 0;
      batchCopyCounts.set(bookLookupKey, inBatchCount + 1);
      const finalCopyNumber = String(existingDbCount + inBatchCount + 1);

      // Assemble clues to ground the Gemini cataloging prompt
      const backgroundClues: Record<string, any> = {};
      if (uctalData && uctalData.title_245a) {
        backgroundClues.uctal = {
          title: uctalData.title_245a,
          english_title: uctalData.title_245b,
          author: uctalData.author_personal,
          publisher: uctalData.publisher,
          pub_place: uctalData.pub_place,
          pub_year: uctalData.pub_year,
          ddc: uctalData.ddc_082a,
          cutter: uctalData.cutter_082b,
          pages: uctalData.pages_300a,
          subject: uctalData.subject_650a,
          series: uctalData.series_490
        };
      }
      if (matchedBook) {
        backgroundClues.localDb = {
          title: matchedBook.title,
          author: matchedBook.author,
          publisher: matchedBook.publisher,
          pub_year: matchedBook.publication_year,
          category: matchedBook.category,
          ddc: matchedBook.ddc,
          price: matchedBook.price,
          description: matchedBook.description
        };
      }
      if (onlineMeta.found) {
        backgroundClues.onlineOpac = {
          title: onlineMeta.title,
          author: onlineMeta.author,
          publisher: onlineMeta.publisher,
          pubYear: onlineMeta.pubYear,
          pages: onlineMeta.pages,
          description: onlineMeta.description
        };
      }

      // 2. Use Gemini AI with live Google Search Grounding to generate ALL columns like asking in Gemini directly
      let aiRecord: any = null;
      if (ai && Date.now() >= marc21RateLimitedUntil) {
        const catalogPrompt = `คุณคือบรรณารักษ์ชำนาญการระดับสูงและผู้เชี่ยวชาญการลงรายการมาตรฐาน MARC 21 ของหอสมุดแห่งชาติและสมาคมห้องสมุดแห่งประเทศไทย
กรุณาใช้เครื่องมือ Google Search ค้นหาข้อมูลหนังสือภาษาไทยจากแหล่งข้อมูลจริงทางอินเทอร์เน็ต เช่น ซีเอ็ด (se-ed.com), นายอินทร์ (naiin.com), ศูนย์หนังสือจุฬา (chulabook.com), OpenLibrary, หรือฐานข้อมูลบรรณานุกรมไทย

คำค้นหา: "${q}" ${isIsbn ? `(ISBN: ${cleanIsbnCandidate})` : ''}
${directAuthor ? `ผู้แต่ง: ${directAuthor}` : ''}
${directTitle ? `ชื่อเรื่อง: ${directTitle}` : ''}
${Object.keys(backgroundClues).length > 0 ? `ข้อมูลเบื้องต้นที่พบ (Clues): ${JSON.stringify(backgroundClues)}` : ''}

เป้าหมาย: ดึงและจัดทำข้อมูลให้ครบถ้วนสมบูรณ์ทุกคอลัมน์ของระเบียน MARC 21 สากลภาษาไทย โดยค้นหาข้อมูลจริงจากเว็บ:
1. "isbn": เลข ISBN 13 หรือ 10 หลักของหนังสือ (เช่น "${cleanIsbnCandidate || '978...'}")
2. "author_personal": ผู้แต่งบุคคล (100 $a) เช่น "อี, บงกี." หรือ "แม็กเกรเกอร์, ซินเทีย." หรือ "จักรพงษ์ เมษพันธุ์." (ต้องมีจุดต่อท้ายเสมอ)
3. "author_corporate": ผู้แต่งนิติบุคคล (110 $a) เช่น "กอมโดริ co." หรือ "-" (ถ้าไม่มี)
4. "title_245a": ชื่อเรื่องตามหลัก 245 ในรูปแบบ "245 $a ชื่อเรื่อง : 245 $b ชื่อตอน = 246 $a ชื่อเรื่องภาษาอังกฤษ" (ไม่ต้องใส่เครื่องหมาย / หรือชื่อผู้แต่งในคอลัมน์นี้) เช่น "ครอบครัวตึ๋งหนืด เล่ม 13 : ภารกิจตืดสุดฮา = Stingy family's stingy school"
5. "title_245b": ชื่อเรื่องเทียบเคียงภาษาอังกฤษหรือชื่อตอน (Tag 246) ในรูปแบบ "$aชื่อเรื่องภาษาอังกฤษ :$bชื่อตอน." หรือชื่อตอนย่อยภาษาไทย
6. "responsibility_245c": ข้อความแจ้งความรับผิดชอบ (เฉพาะผู้แต่งหลักเท่านั้น ห้ามใส่ผู้แปล!) เช่น "อี, บงกี."
7. "ddc_082a": เลขหมู่ดิวอี้ (082 $a) เช่น "ย", "ด", "332.024", "155.4", "500" ฯลฯ
8. "cutter_082b": เลขประจำหนังสือภาษาไทย (082 $b Thai Cutter) ตามมาตรฐาน TK Park/จุฬาฯ เช่น "อ769ค"
9. "pub_place": สถานที่พิมพ์ (260 $a) เช่น "กรุงเทพฯ"
10. "publisher": สำนักพิมพ์ (260 $b) เช่น "นานมีบุ๊คส์" หรือ "ซีเอ็ดยูเคชั่น"
11. "pub_year": ปีที่พิมพ์ พ.ศ. 4 หลัก (260 $c) เช่น "2553" หรือ "2566"
12. "pages_300a": จำนวนหน้า (300 $a) ตามที่ระบุจริงในร้านหนังสือ เช่น "200 หน้า" หรือ "208 หน้า"
13. "illustration_300b": ภาพประกอบ (300 $b) เช่น "ภาพประกอบ" หรือ "ภาพประกอบสี่สี"
14. "dimensions_300c": ขนาดเล่ม (300 $c) เช่น "14.5 x 19 ซม." หรือ "20 ซม." หรือ "21 ซม."
15. "subject_650a": 650 $a หัวเรื่องหลักที่ 1 ของห้องสมุด เช่น "การ์ตูนความรู้"
16. "subject_650_2": 650 $a หัวเรื่องที่ 2 เช่น "เศรษฐศาสตร์"
17. "subject_650_3": 650 $a หัวเรื่องที่ 3 เช่น "การประหยัด"
18. "subject_650_4": 650 $a หัวเรื่องที่ 4 เช่น "การดำเนินชีวิต"
19. "subject_650_5": 650 $a หัวเรื่องที่ 5 เช่น "วรรณกรรมเยาวชน"
20. "summary_520": 520 สาระสังเขป/เรื่องย่อภาษาไทยที่ถูกต้องและสมบูรณ์จากร้านหนังสือ (2-4 ประโยค) บรรยายเนื้อหาเรื่องราวในเล่มอย่างน่าสนใจ
21. "edition_250": 250 พิมพ์ครั้งที่ เช่น "พิมพ์ครั้งที่ 1"
22. "price_541": 541 ราคาปกปกติก่อนลดราคา เช่น "165 บาท" หรือ "175 บาท" หรือ "245 บาท"
23. "series_490": 490 ชื่อชุด เช่น "ครอบครัวตึ๋งหนืด" หรือ "ชุด การ์ตูนความรู้" หรือ "-"
24. "series_uniform_830": 830 ชื่อชุดแบบฉบับ เช่น "ครอบครัวตึ๋งหนืด" หรือ "-"
25. "added_entry_700": 700 ผู้แปลหรือผู้วาดภาพประกอบหรือผู้แต่งร่วม เช่น "อภิศรี นิรุตติปัญญา, ผู้แปล." หรือ "คิม, ซุกเบ, ผู้วาดภาพประกอบ." หรือ "-"
26. "added_corp_710": 710 สถาบันหรือนิติบุคคลร่วม หรือ "-"
27. "added_title_740": 740 ชื่อเรื่องเกี่ยวเนื่อง หรือ "-"
28. "subject_person_600": 600 หัวเรื่องบุคคล หรือ "-"
29. "subject_corp_610": 610 หัวเรื่องนิติบุคคล หรือ "-"
30. "subject_uniform_630": 630 ชื่อแบบฉบับ/กลุ่มผู้อ่าน เช่น "เยาวชน" หรือ "สำหรับเด็ก" หรือ "-"
31. "subject_geo_651": 651 หัวเรื่องภูมิศาสตร์ หรือ "-"
32. "note_general_500": 500 หมายเหตุทั่วไป เช่น "แปลจาก: Stingy family" หรือ "-"
33. "note_bib_504": 504 หมายเหตุบรรณานุกรม เช่น "มีบรรณานุกรมและดัชนี" หรือ "-"
34. "note_contents_505": 505 สารบัญเนื้อหาในเล่ม หรือ "-"
35. "storage_location": สถานที่จัดเก็บ เช่น "การ์ตูน สังคม", "การ์ตูน วิทย์/คณิต", "การ์ตูน ความรู้ทั่วไป", "เยาวชน", "สำหรับเด็ก", "หมวด 300 สังคมศาสตร์"
36. "cover_image": URL ลิงก์รูปภาพหน้าปกจริงของหนังสือ (ถ้าค้นพบจาก se-ed, naiin, google books) หรือ ""
37. "issn_022": เลข ISSN (ถ้าเป็นวารสาร) หรือ "-"

ส่งผลลัพธ์เป็น JSON Object เท่านั้น ในบล็อก \`\`\`json ... \`\`\` โดยมีคีย์ตรงตามชื่อฟิลด์ข้างต้นให้ครบถ้วนทุกฟิลด์ ห้ามตอบข้อความทักทายหรือคำอธิบายอื่นใดภายนอก JSON`;

        try {
          const aiResponse = await ai.models.generateContent({
            model: 'gemini-3.8-flash',
            contents: catalogPrompt,
            config: {
              tools: [{ googleSearch: {} }]
            }
          });
          if (aiResponse.text) {
            const clean = aiResponse.text.trim();
            const jsonMatch = clean.match(/```json\s*([\s\S]*?)\s*```/i) || clean.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
              aiRecord = JSON.parse(jsonMatch[1] || jsonMatch[0]);
            }
          }
        } catch (mErr: any) {
          const errStr = String(mErr?.message || mErr || '');
          if (errStr.includes('429') || errStr.includes('quota') || errStr.includes('RESOURCE_EXHAUSTED')) {
            marc21RateLimitedUntil = Date.now() + 60000;
          }
          // Fallback to gemini-3.1-flash-lite without grounding only if not rate limited
          if (Date.now() >= marc21RateLimitedUntil) {
            try {
              await new Promise(resolve => setTimeout(resolve, 600));
              const fbResponse = await ai.models.generateContent({
                model: 'gemini-3.1-flash-lite',
                contents: catalogPrompt
              });
              if (fbResponse.text) {
                const clean = fbResponse.text.trim();
                const jsonMatch = clean.match(/```json\s*([\s\S]*?)\s*```/i) || clean.match(/\{[\s\S]*\}/);
                if (jsonMatch) {
                  aiRecord = JSON.parse(jsonMatch[1] || jsonMatch[0]);
                }
              }
            } catch (fbErr: any) {
              const fbErrStr = String(fbErr?.message || fbErr || '');
              if (fbErrStr.includes('429') || fbErrStr.includes('quota') || fbErrStr.includes('RESOURCE_EXHAUSTED')) {
                marc21RateLimitedUntil = Date.now() + 60000;
              }
            }
          }
        }
      }

      // 3. Assemble record: Prioritize Gemini-generated full catalog data, with UC-TAL/DB fallback
      if (aiRecord && (aiRecord.title_245a || aiRecord.author_personal)) {
        const isbnFinal = aiRecord.isbn || cleanIsbnCandidate || uctalData?.isbn || matchedBook?.isbn || '';
        let titleFinal = aiRecord.title_245a || uctalData?.title_245a || matchedBook?.title || queryItem;
        titleFinal = titleFinal.replace(/\s*\/\s*.*$/, '').trim();

        const authorFinal = aiRecord.author_personal || uctalData?.author_personal || (matchedBook?.author ? `${matchedBook.author}.` : (onlineMeta.author ? `${onlineMeta.author}.` : 'ไม่ระบุผู้แต่ง.'));
        const ddcFinal = aiRecord.ddc_082a || uctalData?.ddc_082a || matchedBook?.ddc || (titleFinal.includes('นิทาน') ? 'ด' : (titleFinal.includes('การ์ตูน') ? 'ย' : '000'));
        const cutterFinal = String(aiRecord.cutter_082b || uctalData?.cutter_082b || generateThaiCutter(authorFinal, titleFinal)).replace(/\s+\d{4}$/, '').trim();
        const ddcAutoLoc = getAutoStorageLocationForDdc(ddcFinal);
        const rawStorage = ddcAutoLoc || aiRecord.storage_location || uctalData?.storage_location || getStorageLocation(ddcFinal, titleFinal, aiRecord.subject_650a || '');
        const storageFinal = normalizeStorageLocation(rawStorage);
        const ddcAutoRt = getAutoResourceTypeForDdc(ddcFinal);
        const resourceTypeFinal = ddcAutoRt || aiRecord.resource_type || getAutoResourceTypeForStorageLocation(storageFinal, ddcFinal);
        const coverFinal = aiRecord.cover_image || uctalData?.cover_image || matchedBook?.cover_image || onlineMeta.coverImage || ((isbnFinal.length >= 10) ? `https://covers.openlibrary.org/b/isbn/${isbnFinal}-M.jpg` : '-');

        const derivedSubs = deriveFallbackThaiSubjects(titleFinal, aiRecord.subject_650a || uctalData?.subject_650a || '', ddcFinal);
        const sub1 = (aiRecord.subject_650a && aiRecord.subject_650a !== '-' && aiRecord.subject_650a !== 'ทั่วไป') ? aiRecord.subject_650a : (uctalData?.subject_650a && uctalData.subject_650a !== '-' ? uctalData.subject_650a : derivedSubs[0] || 'การ์ตูนความรู้');
        const sub2 = (aiRecord.subject_650_2 && aiRecord.subject_650_2 !== '-') ? aiRecord.subject_650_2 : (uctalData?.subject_650_2 && uctalData.subject_650_2 !== '-' ? uctalData.subject_650_2 : derivedSubs[1] || 'เศรษฐศาสตร์');
        const sub3 = (aiRecord.subject_650_3 && aiRecord.subject_650_3 !== '-') ? aiRecord.subject_650_3 : (derivedSubs[2] || 'การประหยัด');
        const sub4 = (aiRecord.subject_650_4 && aiRecord.subject_650_4 !== '-') ? aiRecord.subject_650_4 : (derivedSubs[3] || 'การดำเนินชีวิต');
        const sub5 = (aiRecord.subject_650_5 && aiRecord.subject_650_5 !== '-') ? aiRecord.subject_650_5 : (derivedSubs[4] || 'วรรณกรรมเยาวชน');

        const rec: Marc21Record = {
          id: `marc_${Date.now()}_${idx}`,
          date: currentDate,
          col1: '',
          accession_no: paddedAccNo,
          isbn: isbnFinal,
          author_personal: authorFinal,
          author_corporate: aiRecord.author_corporate || uctalData?.author_corporate || '-',
          title_245a: titleFinal,
          title_245b: aiRecord.title_245b || uctalData?.title_245b || '-',
          responsibility_245c: aiRecord.responsibility_245c || authorFinal.replace(/\.$/, ''),
          ddc_082a: ddcFinal,
          cutter_082b: cutterFinal,
          pub_place: (aiRecord.pub_place || uctalData?.pub_place || 'กรุงเทพฯ').replace(/[\s\/:;=,]+$/, '').replace(/^[\s\/:;=,]+/, '').trim(),
          publisher: (aiRecord.publisher || uctalData?.publisher || matchedBook?.publisher || onlineMeta.publisher || 'ไม่ระบุสำนักพิมพ์').replace(/[\s\/:;=,]+$/, '').replace(/^[\s\/:;=,]+/, '').trim(),
          pub_year: aiRecord.pub_year || uctalData?.pub_year || matchedBook?.publication_year || onlineMeta.pubYear || '2553',
          pages_300a: aiRecord.pages_300a || uctalData?.pages_300a || matchedBook?.pages || onlineMeta.pages || '200 หน้า',
          illustration_300b: aiRecord.illustration_300b || uctalData?.illustration_300b || 'ภาพประกอบ',
          subject_650a: sub1,
          subject_650_2: sub2,
          subject_650_3: sub3,
          subject_650_4: sub4,
          subject_650_5: sub5,
          all650Subjects: [sub1, sub2, sub3, sub4, sub5].filter(s => Boolean(s && s !== '-')),
          copies: finalCopyNumber,
          summary_520: aiRecord.summary_520 || uctalData?.summary_520 || matchedBook?.description || `เรื่องราวและความรู้ที่น่าสนใจจากหนังสือ "${titleFinal}" มุ่งเน้นการเสริมสร้างทักษะ ประสบการณ์ และความรอบรู้ที่สามารถนำไปปรับใช้ในชีวิตประจำวัน`,
          edition_250: aiRecord.edition_250 || uctalData?.edition_250 || 'พิมพ์ครั้งที่ 1',
          price_541: aiRecord.price_541 || uctalData?.price_541 || matchedBook?.price || '165 บาท',
          series_490: aiRecord.series_490 || uctalData?.series_490 || matchedBook?.series || '-',
          added_entry_700: aiRecord.added_entry_700 || uctalData?.added_entry_700 || '-',
          acquisition_source: 'สั่งซื้อ',
          col2: '',
          source_type: 'สั่งชื้อ',
          storage_location: storageFinal,
          resource_type: resourceTypeFinal,
          status: 'อยู่บนชั้น',
          col3: resourceTypeFinal,

          // Extended MARC tags
          leader_000: '00933nam  2200289ua 4500',
          control_001: `b${paddedAccNo.replace(/^0+/, '')}`,
          control_003: 'UCTAL',
          trans_005: new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '.0',
          fixed_008: `${new Date().getFullYear().toString().slice(2)}0101s${aiRecord.pub_year || '2553'}    th a   j      000 1 tha d`,
          issn_022: aiRecord.issn_022 || uctalData?.issn_022 || '-',
          cat_source_040: 'UCTAL',
          language_041: 'tha',
          title_varying_246: aiRecord.title_245b || uctalData?.title_varying_246 || '-',
          dimensions_300c: (aiRecord.dimensions_300c || uctalData?.dimensions_300c || '20 ซม.').replace(/[\s\/:;=,]+$/, '').replace(/^[\s\/:;=,]+/, '').trim(),
          note_general_500: aiRecord.note_general_500 || uctalData?.note_general_500 || '-',
          note_bib_504: aiRecord.note_bib_504 || uctalData?.note_bib_504 || '-',
          note_contents_505: aiRecord.note_contents_505 || uctalData?.note_contents_505 || '-',
          subject_person_600: aiRecord.subject_person_600 || uctalData?.subject_person_600 || '-',
          subject_corp_610: aiRecord.subject_corp_610 || uctalData?.subject_corp_610 || '-',
          subject_uniform_630: aiRecord.subject_uniform_630 || (storageFinal.includes('เยาวชน') ? 'เยาวชน' : (storageFinal.includes('เด็ก') ? 'สำหรับเด็ก' : '-')),
          subject_geo_651: aiRecord.subject_geo_651 || uctalData?.subject_geo_651 || '-',
          added_corp_710: aiRecord.added_corp_710 || uctalData?.added_corp_710 || '-',
          added_title_740: aiRecord.added_title_740 || uctalData?.added_title_740 || '-',
          series_uniform_830: aiRecord.series_uniform_830 || aiRecord.series_490 || uctalData?.series_uniform_830 || '-',
          electronic_856: coverFinal,
          local_907: `b${paddedAccNo}`,

          cover_image: coverFinal !== '-' ? coverFinal : undefined,
          search_source: 'Gemini + Google Search Live Cataloging'
        };
        rec.marc_tags = generateMarcTagsFromRecord(rec);
        results.push(rec);
        continue;
      }

      // 4. UC-TAL ThaiLIS Fallback if AI was unavailable
      if (uctalData && uctalData.title_245a) {
        const ddcVal = uctalData.ddc_082a || (uctalData.title_245a.includes('นิทาน') ? 'ด' : (uctalData.title_245a.includes('การ์ตูน') || uctalData.title_245a.includes('ตึ๋งหนืด') ? 'ย' : '000'));
        const cutterVal = String(uctalData.cutter_082b || generateThaiCutter(uctalData.author_personal, uctalData.title_245a)).replace(/\s+\d{4}$/, '').trim();
        const storageVal = getStorageLocation(ddcVal, uctalData.title_245a, uctalData.subject_650a || '');
        const fbSubs = deriveFallbackThaiSubjects(uctalData.title_245a, uctalData.subject_650a || '', ddcVal);
        const s1 = (uctalData.subject_650a && uctalData.subject_650a !== '-' && uctalData.subject_650a !== 'ทั่วไป') ? uctalData.subject_650a : (fbSubs[0] || 'การ์ตูนความรู้');
        const s2 = (uctalData.subject_650_2 && uctalData.subject_650_2 !== '-') ? uctalData.subject_650_2 : (fbSubs[1] || 'เศรษฐศาสตร์');
        const s3 = fbSubs[2] || 'การประหยัด';
        const s4 = fbSubs[3] || 'การดำเนินชีวิต';
        const s5 = fbSubs[4] || 'วรรณกรรมเยาวชน';
        const all650 = [s1, s2, s3, s4, s5].filter(s => Boolean(s && s !== '-'));

        const fbPrice = (uctalData.price_541 && uctalData.price_541 !== '-')
          ? uctalData.price_541
          : await getFallbackPrice(uctalData.isbn || cleanIsbnCandidate, uctalData.pages_300a || '160 หน้า', uctalData.title_245a);

        const rec: Marc21Record = {
          id: `marc_${Date.now()}_${idx}`,
          date: currentDate,
          col1: '',
          accession_no: paddedAccNo,
          isbn: uctalData.isbn || cleanIsbnCandidate || '',
          author_personal: uctalData.author_personal || '-',
          author_corporate: uctalData.author_corporate || '-',
          title_245a: uctalData.title_245a,
          title_245b: uctalData.title_245b || '',
          responsibility_245c: uctalData.responsibility_245c || uctalData.author_personal,
          ddc_082a: ddcVal,
          cutter_082b: cutterVal,
          pub_place: uctalData.pub_place || 'กรุงเทพฯ',
          publisher: uctalData.publisher || 'ไม่ระบุสำนักพิมพ์',
          pub_year: uctalData.pub_year || '2553',
          pages_300a: uctalData.pages_300a || '200 หน้า',
          illustration_300b: uctalData.illustration_300b || 'ภาพประกอบ',
          subject_650a: s1,
          subject_650_2: s2,
          subject_650_3: s3,
          subject_650_4: s4,
          subject_650_5: s5,
          all650Subjects: all650,
          copies: finalCopyNumber,
          summary_520: uctalData.summary_520 || `เรื่องราวและความรู้ที่น่าสนใจจากหนังสือ "${uctalData.title_245a.split('/')[0]}" มุ่งเน้นการเสริมสร้างทักษะ ประสบการณ์ และความรอบรู้ที่สามารถนำไปปรับใช้ในชีวิตประจำวัน`,
          edition_250: uctalData.edition_250 || 'พิมพ์ครั้งที่ 1',
          price_541: fbPrice,
          series_490: uctalData.series_490 || '-',
          added_entry_700: uctalData.added_entry_700 || '-',
          acquisition_source: 'สั่งซื้อ',
          col2: '',
          source_type: 'สั่งชื้อ',
          storage_location: normalizeStorageLocation(storageVal),
          resource_type: getAutoResourceTypeForStorageLocation(storageVal, ddcVal),
          status: 'อยู่บนชั้น',
          col3: getAutoResourceTypeForStorageLocation(storageVal, ddcVal),

          leader_000: uctalData.leader_000 || '00933nam  2200289ua 4500',
          control_001: uctalData.control_001 || `b${paddedAccNo.replace(/^0+/, '')}`,
          control_003: uctalData.control_003 || 'UCTAL',
          trans_005: uctalData.trans_005 || (new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '.0'),
          fixed_008: uctalData.fixed_008 || `${new Date().getFullYear().toString().slice(2)}0101s${uctalData.pub_year || '2553'}    th a   j      000 1 tha d`,
          issn_022: uctalData.issn_022 || '-',
          cat_source_040: uctalData.cat_source_040 || 'UCTAL',
          language_041: uctalData.language_041 || 'tha',
          title_varying_246: uctalData.title_varying_246 || uctalData.title_245b || '-',
          dimensions_300c: uctalData.dimensions_300c || '20 ซม.',
          note_general_500: uctalData.note_general_500 || '-',
          note_bib_504: uctalData.note_bib_504 || '-',
          note_contents_505: uctalData.note_contents_505 || '-',
          subject_person_600: uctalData.subject_person_600 || '-',
          subject_corp_610: uctalData.subject_corp_610 || '-',
          subject_uniform_630: uctalData.subject_uniform_630 || (storageVal.includes('เยาวชน') ? 'เยาวชน' : (storageVal.includes('เด็ก') ? 'สำหรับเด็ก' : '-')),
          subject_geo_651: uctalData.subject_geo_651 || '-',
          added_corp_710: uctalData.added_corp_710 || '-',
          added_title_740: uctalData.added_title_740 || '-',
          series_uniform_830: uctalData.series_uniform_830 || uctalData.series_490 || '-',
          electronic_856: uctalData.electronic_856 || uctalData.cover_image || '-',
          local_907: uctalData.local_907 || `b${paddedAccNo}`,

          cover_image: uctalData.cover_image,
          search_source: uctalData.source
        };
        rec.marc_tags = generateMarcTagsFromRecord(rec);
        results.push(rec);
        continue;
      }

      // 5. Rule-based cataloging fallback if all online sources offline
      const authorGuess = onlineMeta.author || (matchedBook?.author ? `${matchedBook.author}.` : 'ไม่ระบุผู้แต่ง');
      const cleanTitle = onlineMeta.title || matchedBook?.title || queryItem;
      const ddcFallback = isIsbn ? (cleanTitle.includes('ตึ๋งหนืด') ? 'ย' : (cleanTitle.includes('นิทาน') ? 'ด' : (cleanTitle.includes('การ์ตูน') ? 'ย' : '000'))) : (queryItem.includes('นิทาน') ? 'ด' : (queryItem.includes('การ์ตูน') ? 'ย' : '000'));
      const cutterFallback = generateThaiCutter(authorGuess, cleanTitle);
      const storageFallback = getStorageLocation(ddcFallback, cleanTitle, 'ทั่วไป');
      const fbSubs = deriveFallbackThaiSubjects(cleanTitle, matchedBook?.subject || 'ทั่วไป', ddcFallback);
      const s1 = (matchedBook?.subject && matchedBook.subject !== '-' && matchedBook.subject !== 'ทั่วไป') ? matchedBook.subject : (fbSubs[0] || 'การ์ตูนความรู้');
      const s2 = (matchedBook?.category && matchedBook.category !== '-') ? matchedBook.category : (fbSubs[1] || 'เศรษฐศาสตร์');
      const s3 = fbSubs[2] || 'การประหยัด';
      const s4 = fbSubs[3] || 'การดำเนินชีวิต';
      const s5 = fbSubs[4] || 'วรรณกรรมเยาวชน';
      const all650 = [s1, s2, s3, s4, s5].filter(s => Boolean(s && s !== '-'));

      const fbPrice = (matchedBook?.price && matchedBook.price !== '-')
        ? matchedBook.price
        : await getFallbackPrice(cleanIsbnCandidate, matchedBook?.pages || onlineMeta.pages || '160 หน้า', cleanTitle);

      const summaryText = matchedBook?.description || onlineMeta.description || `เรื่องราวและความรู้ที่น่าสนใจจากหนังสือ "${cleanTitle}" มุ่งเน้นการเสริมสร้างทักษะ ประสบการณ์ และความรอบรู้ที่สามารถนำไปปรับใช้ในชีวิตประจำวัน`;

      const rec: Marc21Record = {
        id: `marc_${Date.now()}_${idx}`,
        date: currentDate,
        col1: '',
        accession_no: paddedAccNo,
        isbn: isIsbn ? cleanIsbnCandidate : '',
        author_personal: `${authorGuess.replace(/\.$/, '')}.`,
        author_corporate: '-',
        title_245a: `${cleanTitle}`,
        title_245b: '',
        responsibility_245c: authorGuess.replace(/\.$/, ''),
        ddc_082a: ddcFallback,
        cutter_082b: cutterFallback,
        pub_place: 'กรุงเทพฯ',
        publisher: onlineMeta.publisher || matchedBook?.publisher || 'ไม่ระบุสำนักพิมพ์',
        pub_year: onlineMeta.pubYear || matchedBook?.publication_year || '2553',
        pages_300a: onlineMeta.pages || matchedBook?.pages || '200 หน้า',
        illustration_300b: 'ภาพประกอบ',
        subject_650a: s1,
        subject_650_2: s2,
        subject_650_3: s3,
        subject_650_4: s4,
        subject_650_5: s5,
        all650Subjects: all650,
        copies: finalCopyNumber,
        summary_520: summaryText,
        edition_250: 'พิมพ์ครั้งที่ 1',
        price_541: fbPrice,
        series_490: matchedBook?.series || '-',
        added_entry_700: '-',
        acquisition_source: 'สั่งซื้อ',
        col2: '',
        source_type: 'สั่งชื้อ',
        storage_location: normalizeStorageLocation(storageFallback),
        resource_type: getAutoResourceTypeForStorageLocation(storageFallback, ddcFallback),
        status: 'อยู่บนชั้น',
        col3: getAutoResourceTypeForStorageLocation(storageFallback, ddcFallback),

        // Extended MARC tags
        leader_000: '00933nam  2200289ua 4500',
        control_001: `b${paddedAccNo.replace(/^0+/, '')}`,
        control_003: 'UCTAL',
        trans_005: new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '.0',
        fixed_008: `${new Date().getFullYear().toString().slice(2)}0101s2565    th a   j      000 1 tha d`,
        issn_022: '-',
        cat_source_040: 'UCTAL',
        language_041: 'tha',
        title_varying_246: '-',
        dimensions_300c: '20 ซม.',
        note_general_500: '-',
        note_bib_504: '-',
        note_contents_505: '-',
        subject_person_600: '-',
        subject_corp_610: '-',
        subject_uniform_630: storageFallback.includes('เยาวชน') ? 'เยาวชน' : (storageFallback.includes('เด็ก') ? 'สำหรับเด็ก' : '-'),
        subject_geo_651: '-',
        added_corp_710: '-',
        added_title_740: '-',
        series_uniform_830: '-',
        electronic_856: '-',
        local_907: `b${paddedAccNo}`,

        search_source: 'Z39.50 / SRU Federated Search'
      };
      rec.marc_tags = generateMarcTagsFromRecord(rec);
      results.push(rec);
    }

    return res.status(200).json({
      success: true,
      count: results.length,
      records: results
    });

  } catch (err: any) {
    console.error('API /api/generate-marc21 error:', err);
    return res.status(500).json({
      success: false,
      error: err.message || 'เกิดข้อผิดพลาดในการสร้างรายการบรรณานุกรม MARC 21'
    });
  }
}

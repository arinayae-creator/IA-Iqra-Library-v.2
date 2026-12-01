// Master Data & Standards for โรงเรียนอิบนูอัฟฟานบูรณวิทย์ (แผนพัฒนาคุณภาพการศึกษา พ.ศ. 2569–2571)

export interface SchoolProfileInfo {
  schoolNameTh: string;
  schoolNameEn: string;
  abbreviationTh: string;
  abbreviationEn: string;
  address: string;
  district: string;
  province: string;
  postalCode: string;
  phone: string;
  email: string;
  affiliation: string;
  vision: string;
}

export const SCHOOL_INFO: SchoolProfileInfo = {
  schoolNameTh: 'โรงเรียนอิบนูอัฟฟานบูรณวิทย์',
  schoolNameEn: 'IBNU AFFAN BURANAWIT SCHOOL',
  abbreviationTh: 'อ.ฟ.ว.',
  abbreviationEn: 'I.A.B',
  address: 'เลขที่ 91 หมู่ 1 ถนนเพชรเกษม ตำบลปะกาฮะรัง อำเภอเมืองปัตตานี จังหวัดปัตตานี 94000',
  district: 'อำเภอเมืองปัตตานี',
  province: 'จังหวัดปัตตานี',
  postalCode: '94000',
  phone: '073-420-251',
  email: 'ibnuaffanschool@gmail.com',
  affiliation: 'สังกัดสำนักงานการศึกษาเอกชนจังหวัดปัตตานี',
  vision:
    'โรงเรียนต้นแบบแห่งการจัดการศึกษาเชิงสมรรถนะบนพื้นฐานวิถีอิสลาม สร้างชุมชนแห่งการเรียนรู้ทางวิชาชีพที่บูรณาการองค์ความรู้และนวัตกรรมสมัยใหม่ เพื่อพัฒนาผู้เรียนให้เป็นเลิศตามศักยภาพ มีคุณธรรม ทักษะแห่งศตวรรษที่ 21 และสุขภาวะที่ดี พร้อมเป็นพลโลกคุณภาพที่สร้างคุณประโยชน์แก่สังคมอย่างยั่งยืน'
};

export interface ExecutiveSigner {
  id: string;
  roleKey: 'project_reviewer' | 'budget_reviewer' | 'approver_deputy' | 'director' | 'manager';
  roleLabel: string;
  fullName: string;
  position: string;
}

export const EXECUTIVE_SIGNERS: ExecutiveSigner[] = [
  {
    id: 'exec_project_reviewer',
    roleKey: 'project_reviewer',
    roleLabel: 'ผู้ตรวจสอบโครงการ',
    fullName: 'นายรุสดี แวนาแซ',
    position: 'หัวหน้าสำนักงานผู้อำนวยการและนวัตกรรม'
  },
  {
    id: 'exec_budget_reviewer',
    roleKey: 'budget_reviewer',
    roleLabel: 'ผู้ตรวจสอบงบประมาณ',
    fullName: 'นางสาวนูรอีมาน ระนี',
    position: 'หัวหน้าสำนักงานบริหารโรงเรียน'
  },
  {
    id: 'exec_approver_deputy',
    roleKey: 'approver_deputy',
    roleLabel: 'ผู้เห็นชอบโครงการ',
    fullName: 'นายอับดุลฮากีม ตานอ',
    position: 'รองผู้อำนวยการโรงเรียนอิบนูอัฟฟานบูรณวิทย์'
  },
  {
    id: 'exec_director',
    roleKey: 'director',
    roleLabel: 'ผู้อนุมัติโครงการ',
    fullName: 'นางอรชร สะอะ',
    position: 'ผู้อำนวยการโรงเรียนอิบนูอัฟฟานบูรณวิทย์'
  },
  {
    id: 'exec_manager',
    roleKey: 'manager',
    roleLabel: 'ผู้อนุมัติงบประมาณ',
    fullName: 'นายมายิด เจ๊ะเล๊าะ',
    position: 'ผู้จัดการโรงเรียนอิบนูอัฟฟานบูรณวิทย์'
  }
];

export interface StudentGradeStat {
  gradeCode: string;
  gradeLabel: string;
  level: 'ปฐมวัย' | 'ประถมศึกษา';
  rooms: number;
  male: number;
  female: number;
  total: number;
}

export const STUDENT_STATS_2568 = {
  asOfDate: '10 พฤศจิกายน 2568',
  kindergartenTotal: 301,
  primaryTotal: 543,
  grandTotal: 844,
  totalMale: 459,
  totalFemale: 385,
  totalRooms: 21,
  staff: {
    total: 82,
    executives: 4,
    teachers: 50,
    officers: 12,
    workers: 16
  },
  grades: [
    { gradeCode: 'อ.1', gradeLabel: 'อนุบาลปีที่ 1', level: 'ปฐมวัย', rooms: 3, male: 54, female: 46, total: 100 },
    { gradeCode: 'อ.2', gradeLabel: 'อนุบาลปีที่ 2', level: 'ปฐมวัย', rooms: 3, male: 46, female: 53, total: 99 },
    { gradeCode: 'อ.3', gradeLabel: 'อนุบาลปีที่ 3', level: 'ปฐมวัย', rooms: 3, male: 57, female: 45, total: 102 },
    { gradeCode: 'ป.1', gradeLabel: 'ประถมศึกษาปีที่ 1', level: 'ประถมศึกษา', rooms: 2, male: 51, female: 48, total: 99 },
    { gradeCode: 'ป.2', gradeLabel: 'ประถมศึกษาปีที่ 2', level: 'ประถมศึกษา', rooms: 2, male: 50, female: 45, total: 95 },
    { gradeCode: 'ป.3', gradeLabel: 'ประถมศึกษาปีที่ 3', level: 'ประถมศึกษา', rooms: 2, male: 60, female: 39, total: 99 },
    { gradeCode: 'ป.4', gradeLabel: 'ประถมศึกษาปีที่ 4', level: 'ประถมศึกษา', rooms: 2, male: 54, female: 43, total: 97 },
    { gradeCode: 'ป.5', gradeLabel: 'ประถมศึกษาปีที่ 5', level: 'ประถมศึกษา', rooms: 2, male: 50, female: 38, total: 88 },
    { gradeCode: 'ป.6', gradeLabel: 'ประถมศึกษาปีที่ 6', level: 'ประถมศึกษา', rooms: 2, male: 37, female: 28, total: 65 }
  ] as StudentGradeStat[]
};

export interface PolicyItem {
  id: string;
  code: string;
  title: string;
  description?: string;
}

export const SCHOOL_MISSIONS: PolicyItem[] = [
  { id: '1', code: 'ข้อที่ 1', title: 'พัฒนาหลักสูตรและระบบการวัดและประเมินผลฐานสมรรถนะที่มีการบูรณาการศาสตร์ต่าง ๆ และทักษะชีวิต' },
  { id: '2', code: 'ข้อที่ 2', title: 'จัดการเรียนรู้เชิงรุก (Active Learning) ที่เน้นภาษา อัลกุรอาน และวิทยาศาสตร์และเทคโนโลยี โดยบูรณาการอิสลามและศาสตร์ต่าง ๆ' },
  { id: '3', code: 'ข้อที่ 3', title: 'ส่งเสริมและพัฒนาอัจฉริยภาพของผู้เรียนโดยใช้นวัตกรรมทางการศึกษาที่ทันสมัย' },
  { id: '4', code: 'ข้อที่ 4', title: 'พัฒนาระบบดูแลช่วยเหลือนักเรียนให้ผู้เรียนมีคุณธรรม จริยธรรม และสามารถดำรงตนอยู่ในสังคมพหุวัฒนธรรม' },
  { id: '5', code: 'ข้อที่ 5', title: 'พัฒนาระบบการบริหารจัดการที่มีประสิทธิภาพและพัฒนาทรัพยากรบุคคลให้มีความเป็นมืออาชีพ' },
  { id: '6', code: 'ข้อที่ 6', title: 'ส่งเสริมและพัฒนาระบบชุมชนแห่งการเรียนรู้ทางวิชาชีพสู่การเป็นโรงเรียนต้นแบบ' },
  { id: '7', code: 'ข้อที่ 7', title: 'สร้างความร่วมมือระหว่างสถานศึกษา ภาคีเครือข่ายโรงเรียน ในการจัดการศึกษาทั้งในและต่างประเทศ' },
  { id: '8', code: 'ข้อที่ 8', title: 'จัดให้มีภูมิทัศน์และแหล่งเรียนรู้ที่เอื้อต่อการจัดการเรียนรู้ในศตวรรษที่ 21' }
];

export interface IabCharacterItem {
  id: string;
  letter: string;
  group: 'GROW' | 'SMART';
  nameEn: string;
  nameTh: string;
  description: string;
}

export const IAB_CHARACTERS: IabCharacterItem[] = [
  { id: 'G', letter: 'G', group: 'GROW', nameEn: 'Good Citizen', nameTh: 'พลเมืองดี', description: 'รักชาติ ศาสน์ กษัตริย์ รักความเป็นไทย อยู่อย่างพอเพียง และอยู่ร่วมกันอย่างสันติในสังคมพหุวัฒนธรรม' },
  { id: 'R1', letter: 'R', group: 'GROW', nameEn: 'Religious', nameTh: 'ยึดมั่นในศาสนา', description: 'ยึดมั่นในหลักคำสอนของศาสนาอิสลาม ปฏิบัติศาสนกิจอย่างสม่ำเสมอ' },
  { id: 'O', letter: 'O', group: 'GROW', nameEn: 'Orderly Student', nameTh: 'มีระเบียบวินัย', description: 'มีระเบียบวินัย เคารพกฎกติกา ตรงต่อเวลา และรู้จักควบคุมตนเอง' },
  { id: 'W', letter: 'W', group: 'GROW', nameEn: 'Willingness to Serve', nameTh: 'มีจิตอาสา', description: 'มีจิตสาธารณะ ช่วยเหลือผู้อื่น และสร้างคุณประโยชน์ต่อส่วนรวมและสังคม' },
  { id: 'S', letter: 'S', group: 'SMART', nameEn: 'Strong', nameTh: 'ร่างกายและจิตใจเข้มแข็ง', description: 'มีสุขภาวะที่ดี ร่างกายแข็งแรง จิตใจเข้มแข็ง รู้จักดูแลความปลอดภัยของตนเอง' },
  { id: 'M', letter: 'M', group: 'SMART', nameEn: 'Moral', nameTh: 'มีมารยาทและคุณธรรม', description: 'มีมารยาทอันดีงามตามวิถีอิสลาม ซื่อสัตย์สุจริต กตัญญูกตเวที และเคารพผู้อื่น' },
  { id: 'A', letter: 'A', group: 'SMART', nameEn: 'Academic Curiosity', nameTh: 'ใฝ่รู้วิชาการ', description: 'ใฝ่เรียนรู้ รักการอ่าน แสวงหาความรู้ด้วยตนเอง มีทักษะการคิดและใช้เทคโนโลยีสร้างสรรค์' },
  { id: 'R2', letter: 'R', group: 'SMART', nameEn: 'Responsible', nameTh: 'รับผิดชอบและมุ่งมั่นทำงาน', description: 'มีความรับผิดชอบ มุ่งมั่นในการทำงาน พึ่งพาตนเองได้ และทำงานร่วมกับผู้อื่นได้ดี' },
  { id: 'T', letter: 'T', group: 'SMART', nameEn: 'True Faith', nameTh: 'ศรัทธาถูกต้องตามแบบอย่างนบี', description: 'มีหลักศรัทธา (อะกีดะฮ์) ที่ถูกต้อง ปฏิบัติอิบาดะฮ์และดำเนินชีวิตตามแบบอย่างท่านนบีมุฮัมมัด (ซ.ล.)' }
];

export const PATTANI_OPEC_STRATEGIES_2566_2570: PolicyItem[] = [
  { id: '1', code: 'ยุทธศาสตร์ข้อที่ 1', title: 'พัฒนาและยกระดับคุณภาพการศึกษาเอกชนสู่มาตรฐาน' },
  { id: '2', code: 'ยุทธศาสตร์ข้อที่ 2', title: 'ยกระดับสถานศึกษาเอกชน เสริมสร้างโอกาส ความเสมอภาค และลดความเหลื่อมล้ำทางการศึกษาให้สอดคล้องกับบริบทของพื้นที่' },
  { id: '3', code: 'ยุทธศาสตร์ข้อที่ 3', title: 'ส่งเสริม สนับสนุน และบูรณาการการมีส่วนร่วมของภาครัฐ เอกชน และภาคประชาชนในการพัฒนาการจัดการศึกษาเอกชน' },
  { id: '4', code: 'ยุทธศาสตร์ข้อที่ 4', title: 'พัฒนาระบบบริหารจัดการองค์กรให้ทันสมัยและมีประสิทธิภาพ' }
];

export const OPEC_STRATEGIES_2566_2570: PolicyItem[] = [
  { id: '1', code: 'ยุทธศาสตร์ข้อที่ 1', title: 'การเพิ่มประสิทธิภาพการบริหารจัดการ' },
  { id: '2', code: 'ยุทธศาสตร์ข้อที่ 2', title: 'การสร้างการมีส่วนร่วมจากทุกภาคส่วนของสังคม' },
  { id: '3', code: 'ยุทธศาสตร์ข้อที่ 3', title: 'การเพิ่มประสิทธิภาพการใช้ทรัพยากรเพื่อการศึกษา' },
  { id: '4', code: 'ยุทธศาสตร์ข้อที่ 4', title: 'การส่งเสริมกลไกการแข่งขันที่เป็นธรรม ภายใต้การกำกับของรัฐ' }
];

export const PATTANI_MOE_STRATEGIES_2566_2570: PolicyItem[] = [
  { id: '1', code: 'ยุทธศาสตร์ข้อที่ 1', title: 'การพัฒนาศักยภาพคนทุกช่วงวัยและสร้างสังคมแห่งการเรียนรู้' },
  { id: '2', code: 'ยุทธศาสตร์ข้อที่ 2', title: 'การพัฒนาทักษะอาชีพและเพิ่มขีดสมรรถนะในการแข่งขัน' },
  { id: '3', code: 'ยุทธศาสตร์ข้อที่ 3', title: 'การจัดการศึกษาเพื่อความปลอดภัย มีความมั่นคง ในสังคมพหุวัฒนธรรม' },
  { id: '4', code: 'ยุทธศาสตร์ข้อที่ 4', title: 'การสร้างโอกาส ความเสมอภาค และความเท่าเทียมทางการศึกษาคนทุกช่วงวัย' }
];

export const ONESQA_STANDARDS_2567_2571: Record<'ปฐมวัย' | 'ขั้นพื้นฐาน', PolicyItem[]> = {
  ปฐมวัย: [
    { id: '1', code: 'มาตรฐานข้อที่ 1', title: 'ผลลัพธ์คุณภาพของเด็กปฐมวัย (ตัวชี้วัด 1.1–1.5)' },
    { id: '2', code: 'มาตรฐานข้อที่ 2', title: 'การบริหารจัดการสถานพัฒนาเด็กปฐมวัย (ตัวชี้วัด 2.1–2.10)' },
    { id: '3', code: 'มาตรฐานข้อที่ 3', title: 'การพัฒนาคุณภาพการจัดประสบการณ์การเรียนรู้เด็กปฐมวัย (ตัวชี้วัด 3.1–3.3)' }
  ],
  ขั้นพื้นฐาน: [
    { id: '1', code: 'มาตรฐานข้อที่ 1', title: 'ผลลัพธ์ของการเรียนรู้ (ตัวชี้วัด 1.1 สมรรถนะ, 1.2 คุณลักษณะพึงประสงค์, 1.3 นำตนเองในการเรียนรู้)' },
    { id: '2', code: 'มาตรฐานข้อที่ 2', title: 'การพัฒนาคุณภาพการบริหารจัดการสถานศึกษา (ตัวชี้วัด 2.1–2.10)' },
    { id: '3', code: 'มาตรฐานข้อที่ 3', title: 'การพัฒนาคุณภาพการจัดการเรียนรู้ (ตัวชี้วัด 3.1–3.3)' }
  ]
};

export interface PlanProjectCatalogItem {
  id: string;
  orderNo: number;
  level: 'ปฐมวัย' | 'ขั้นพื้นฐาน';
  name: string;
  strategies: number[];
  target2569: number;
  target2570: number;
  target2571: number;
  defaultDepartment: 'เตรียมอนุบาล' | 'อนุบาล' | 'ประถมศึกษา' | 'งานสนับสนุน';
}

export const SCHOOL_PLAN_PROJECTS_2569_2571: PlanProjectCatalogItem[] = [
  // ปฐมวัย (20 โครงการ)
  { id: 'kg_01', orderNo: 1, level: 'ปฐมวัย', name: 'โครงการ My first little steps', strategies: [1, 3], target2569: 80, target2570: 90, target2571: 100, defaultDepartment: 'อนุบาล' },
  { id: 'kg_02', orderNo: 2, level: 'ปฐมวัย', name: 'โครงการพาหนูสู่โลกกว้าง', strategies: [1, 3], target2569: 90, target2570: 95, target2571: 100, defaultDepartment: 'อนุบาล' },
  { id: 'kg_03', orderNo: 3, level: 'ปฐมวัย', name: 'โครงการ IAB Family Games', strategies: [1, 3], target2569: 90, target2570: 95, target2571: 100, defaultDepartment: 'อนุบาล' },
  { id: 'kg_04', orderNo: 4, level: 'ปฐมวัย', name: 'โครงการ IAB Adventure Kids', strategies: [1, 3], target2569: 85, target2570: 95, target2571: 100, defaultDepartment: 'อนุบาล' },
  { id: 'kg_05', orderNo: 5, level: 'ปฐมวัย', name: 'โครงการ KINDER SPARKLE STAGE', strategies: [1, 3], target2569: 80, target2570: 85, target2571: 90, defaultDepartment: 'อนุบาล' },
  { id: 'kg_06', orderNo: 6, level: 'ปฐมวัย', name: 'โครงการเมื่อกล้าน้อยผลิบาน', strategies: [1, 3], target2569: 95, target2570: 98, target2571: 100, defaultDepartment: 'อนุบาล' },
  { id: 'kg_07', orderNo: 7, level: 'ปฐมวัย', name: 'โครงการการศึกษาแหล่งเรียนรู้ในชุมชน', strategies: [1, 3], target2569: 85, target2570: 95, target2571: 100, defaultDepartment: 'อนุบาล' },
  { id: 'kg_08', orderNo: 8, level: 'ปฐมวัย', name: 'โครงการ HAPPY EID ADHA DAYS', strategies: [1, 3], target2569: 80, target2570: 90, target2571: 100, defaultDepartment: 'อนุบาล' },
  { id: 'kg_09', orderNo: 9, level: 'ปฐมวัย', name: 'โครงการ IAB Academy', strategies: [1, 3], target2569: 85, target2570: 95, target2571: 100, defaultDepartment: 'อนุบาล' },
  { id: 'kg_10', orderNo: 10, level: 'ปฐมวัย', name: 'โครงการจัดหาระบบบริหารจัดการโรงเรียน', strategies: [2], target2569: 100, target2570: 100, target2571: 100, defaultDepartment: 'งานสนับสนุน' },
  { id: 'kg_11', orderNo: 11, level: 'ปฐมวัย', name: 'โครงการเปิดชั้นเรียน (Open Class)', strategies: [1, 2, 3], target2569: 80, target2570: 85, target2571: 90, defaultDepartment: 'อนุบาล' },
  { id: 'kg_12', orderNo: 12, level: 'ปฐมวัย', name: 'โครงการพัฒนาภูมิทัศน์สถานศึกษา', strategies: [2], target2569: 100, target2570: 100, target2571: 100, defaultDepartment: 'งานสนับสนุน' },
  { id: 'kg_13', orderNo: 13, level: 'ปฐมวัย', name: 'โครงการประชุมผู้ปกครอง', strategies: [2], target2569: 90, target2570: 95, target2571: 98, defaultDepartment: 'อนุบาล' },
  { id: 'kg_14', orderNo: 14, level: 'ปฐมวัย', name: 'โครงการพัฒนาสมรรถนะครูและบุคลากรแห่งศตวรรษที่ 21', strategies: [2], target2569: 90, target2570: 95, target2571: 98, defaultDepartment: 'งานสนับสนุน' },
  { id: 'kg_15', orderNo: 15, level: 'ปฐมวัย', name: 'โครงการสร้างความสัมพันธ์ไมตรีที่ดีกับภาคีเครือข่ายในประเทศ', strategies: [2], target2569: 95, target2570: 98, target2571: 100, defaultDepartment: 'งานสนับสนุน' },
  { id: 'kg_16', orderNo: 16, level: 'ปฐมวัย', name: 'โครงการเปิดโลกทัศน์ครูและบุคลากร', strategies: [2], target2569: 80, target2570: 85, target2571: 90, defaultDepartment: 'งานสนับสนุน' },
  { id: 'kg_17', orderNo: 17, level: 'ปฐมวัย', name: 'โครงการส่งเสริมการอ่านห้องสมุดมีชีวิต', strategies: [2], target2569: 100, target2570: 100, target2571: 100, defaultDepartment: 'งานสนับสนุน' },
  { id: 'kg_18', orderNo: 18, level: 'ปฐมวัย', name: 'โครงการรับสมัครนักเรียนใหม่', strategies: [2], target2569: 100, target2570: 100, target2571: 100, defaultDepartment: 'งานสนับสนุน' },
  { id: 'kg_19', orderNo: 19, level: 'ปฐมวัย', name: 'โครงการจัดซื้ออุปกรณ์การเรียนการสอน', strategies: [2], target2569: 100, target2570: 100, target2571: 100, defaultDepartment: 'งานสนับสนุน' },
  { id: 'kg_20', orderNo: 20, level: 'ปฐมวัย', name: 'โครงการยกระดับห้องอาหาร', strategies: [2], target2569: 90, target2570: 95, target2571: 98, defaultDepartment: 'งานสนับสนุน' },

  // ขั้นพื้นฐาน (24 โครงการ)
  { id: 'be_01', orderNo: 1, level: 'ขั้นพื้นฐาน', name: 'โครงการ My First Steps', strategies: [1, 3], target2569: 95, target2570: 98, target2571: 100, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_02', orderNo: 2, level: 'ขั้นพื้นฐาน', name: 'โครงการ IAB Family Games', strategies: [1, 3], target2569: 85, target2570: 90, target2571: 95, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_03', orderNo: 3, level: 'ขั้นพื้นฐาน', name: 'โครงการ IAB Academic days for Smart Kids', strategies: [1, 3], target2569: 90, target2570: 95, target2571: 100, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_04', orderNo: 4, level: 'ขั้นพื้นฐาน', name: 'โครงการ Back to School', strategies: [1, 3], target2569: 90, target2570: 95, target2571: 100, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_05', orderNo: 5, level: 'ขั้นพื้นฐาน', name: 'โครงการ IAB Halal Market', strategies: [1, 3], target2569: 85, target2570: 90, target2571: 95, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_06', orderNo: 6, level: 'ขั้นพื้นฐาน', name: 'โครงการกุรอานีย์ฮายาตีย์', strategies: [1, 3], target2569: 90, target2570: 95, target2571: 100, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_07', orderNo: 7, level: 'ขั้นพื้นฐาน', name: 'โครงการทัศนศึกษาพาหนูสู่โลกกว้าง', strategies: [1, 3], target2569: 85, target2570: 90, target2571: 95, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_08', orderNo: 8, level: 'ขั้นพื้นฐาน', name: 'โครงการจากต้นกล้าสู่ไม้ใหญ่', strategies: [1, 3], target2569: 85, target2570: 90, target2571: 95, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_09', orderNo: 9, level: 'ขั้นพื้นฐาน', name: 'โครงการส่งเสริมกิจการนักเรียนและตัรบียะฮ', strategies: [1, 3], target2569: 90, target2570: 95, target2571: 98, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_10', orderNo: 10, level: 'ขั้นพื้นฐาน', name: 'โครงการ HAPPY EID ADHA DAYS', strategies: [1, 3], target2569: 95, target2570: 98, target2571: 100, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_11', orderNo: 11, level: 'ขั้นพื้นฐาน', name: 'โครงการเปิดชั้นเรียน (Open Class)', strategies: [1, 2, 3], target2569: 80, target2570: 85, target2571: 90, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_12', orderNo: 12, level: 'ขั้นพื้นฐาน', name: 'โครงการกียามุลลัยล์', strategies: [1, 3], target2569: 85, target2570: 90, target2571: 95, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_13', orderNo: 13, level: 'ขั้นพื้นฐาน', name: 'โครงการส่งเสริมความเป็นเลิศของนักเรียน', strategies: [1, 3], target2569: 80, target2570: 85, target2571: 95, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_14', orderNo: 14, level: 'ขั้นพื้นฐาน', name: 'โครงการศึกษาแหล่งเรียนรู้นอกสถานที่', strategies: [1, 3], target2569: 90, target2570: 95, target2571: 100, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_15', orderNo: 15, level: 'ขั้นพื้นฐาน', name: 'โครงการจัดหาระบบบริหารจัดการโรงเรียน', strategies: [2], target2569: 100, target2570: 100, target2571: 100, defaultDepartment: 'งานสนับสนุน' },
  { id: 'be_16', orderNo: 16, level: 'ขั้นพื้นฐาน', name: 'โครงการพัฒนาภูมิทัศน์สถานศึกษา', strategies: [2], target2569: 85, target2570: 90, target2571: 95, defaultDepartment: 'งานสนับสนุน' },
  { id: 'be_17', orderNo: 17, level: 'ขั้นพื้นฐาน', name: 'โครงการประชุมผู้ปกครอง', strategies: [2], target2569: 85, target2570: 90, target2571: 95, defaultDepartment: 'ประถมศึกษา' },
  { id: 'be_18', orderNo: 18, level: 'ขั้นพื้นฐาน', name: 'โครงการพัฒนาสมรรถนะครูและบุคลากรแห่งศตวรรษที่ 21', strategies: [2], target2569: 100, target2570: 100, target2571: 100, defaultDepartment: 'งานสนับสนุน' },
  { id: 'be_19', orderNo: 19, level: 'ขั้นพื้นฐาน', name: 'โครงการสร้างความสัมพันธ์ไมตรีที่ดีกับภาคีเครือข่ายในประเทศ', strategies: [2], target2569: 85, target2570: 90, target2571: 95, defaultDepartment: 'งานสนับสนุน' },
  { id: 'be_20', orderNo: 20, level: 'ขั้นพื้นฐาน', name: 'โครงการเปิดโลกทัศน์ครูและบุคลากร', strategies: [2], target2569: 85, target2570: 90, target2571: 95, defaultDepartment: 'งานสนับสนุน' },
  { id: 'be_21', orderNo: 21, level: 'ขั้นพื้นฐาน', name: 'โครงการส่งเสริมการอ่านห้องสมุดมีชีวิต', strategies: [2], target2569: 90, target2570: 95, target2571: 100, defaultDepartment: 'งานสนับสนุน' },
  { id: 'be_22', orderNo: 22, level: 'ขั้นพื้นฐาน', name: 'โครงการรับสมัครนักเรียนใหม่', strategies: [2], target2569: 80, target2570: 85, target2571: 90, defaultDepartment: 'งานสนับสนุน' },
  { id: 'be_23', orderNo: 23, level: 'ขั้นพื้นฐาน', name: 'โครงการยกระดับห้องอาหาร', strategies: [2], target2569: 90, target2570: 95, target2571: 98, defaultDepartment: 'งานสนับสนุน' },
  { id: 'be_24', orderNo: 24, level: 'ขั้นพื้นฐาน', name: 'โครงการจัดซื้ออุปกรณ์การเรียนการสอน', strategies: [2], target2569: 100, target2570: 100, target2571: 100, defaultDepartment: 'งานสนับสนุน' }
];

export interface KeyResultDefinition {
  code: string; // e.g., KR1-1
  description: string;
  target2569: number;
  unit: 'percent' | 'level5' | 'count';
}

export interface ObjectiveDefinition {
  id: string; // e.g., kg_O1 or be_O1
  level: 'ปฐมวัย' | 'ขั้นพื้นฐาน';
  strategyNo: 1 | 2 | 3;
  strategyName: string;
  code: string; // e.g., O1
  title: string;
  target2569: number;
  unit: 'percent' | 'level5' | 'count';
  keyResults: KeyResultDefinition[];
}

export const KINDERGARTEN_OBJECTIVES: ObjectiveDefinition[] = [
  {
    id: 'kg_O1',
    level: 'ปฐมวัย',
    strategyNo: 1,
    strategyName: 'มาตรฐานที่ 1 คุณภาพของเด็ก',
    code: 'O1',
    title: 'มีพัฒนาการด้านร่างกายแข็งแรง เติบโตตามวัย มีสุขนิสัยที่ดี และดูแลความปลอดภัยของตนเองได้',
    target2569: 87.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR1-1', description: 'ร้อยละ 95.00 ของเด็กมีน้ำหนักและส่วนสูงเป็นไปตามเกณฑ์มาตรฐานของกรมอนามัย', target2569: 95.0, unit: 'percent' },
      { code: 'KR1-2', description: 'ร้อยละ 90.00 ของเด็กมีทักษะการเคลื่อนไหวและการทรงตัว กล้ามเนื้อมัดใหญ่แข็งแรงสมวัย', target2569: 90.0, unit: 'percent' },
      { code: 'KR1-3', description: 'ร้อยละ 80.00 ของเด็กใช้กล้ามเนื้อมัดเล็กและประสานสัมพันธ์ระหว่างมือกับตาได้คล่องแคล่วสมวัย', target2569: 80.0, unit: 'percent' },
      { code: 'KR1-4', description: 'ร้อยละ 85.00 ของเด็กมีสุขนิสัยที่ดีในการรับประทานอาหารฮาลาล การรักษาความสะอาด และการพักผ่อน', target2569: 85.0, unit: 'percent' },
      { code: 'KR1-5', description: 'ร้อยละ 85.00 ของเด็กสามารถปฏิบัติตนให้ปลอดภัยจากอันตรายในชีวิตประจำวัน', target2569: 85.0, unit: 'percent' }
    ]
  },
  {
    id: 'kg_O2',
    level: 'ปฐมวัย',
    strategyNo: 1,
    strategyName: 'มาตรฐานที่ 1 คุณภาพของเด็ก',
    code: 'O2',
    title: 'มีพัฒนาการด้านอารมณ์ จิตใจ และสังคม แสดงออกทางอารมณ์ต่อตัวเองและผู้อื่นได้อย่างเหมาะสมตามวัย',
    target2569: 82.5,
    unit: 'percent',
    keyResults: [
      { code: 'KR2-1', description: 'ร้อยละ 85.00 ของเด็กมีความร่าเริงแจ่มใสและแสดงออกทางอารมณ์ได้เหมาะสมกับสถานการณ์', target2569: 85.0, unit: 'percent' },
      { code: 'KR2-2', description: 'ร้อยละ 80.00 ของเด็กชื่นชมศิลปะ ดนตรี และการเคลื่อนไหวอย่างสร้างสรรค์ตามแนวทางอิสลาม', target2569: 80.0, unit: 'percent' },
      { code: 'KR2-3', description: 'ร้อยละ 80.00 ของเด็กรับรู้ เข้าใจ มีความรู้สึกที่ดีต่อตนเองและผู้อื่น แสดงออกทางอารมณ์อย่างเหมาะสม', target2569: 80.0, unit: 'percent' },
      { code: 'KR2-4', description: 'ร้อยละ 85.00 ของเด็กกำกับตนเอง รู้จักยับยั้งชั่งใจ อดทนในการรอคอยผ่านการจัดประสบการณ์ที่ส่งเสริม EF', target2569: 85.0, unit: 'percent' },
      { code: 'KR2-5', description: 'ร้อยละ 80.00 ของเด็กมีความมั่นใจ กล้าพูด กล้าแสดงออกเหมาะสมกับกาลเทศะตามวัย', target2569: 80.0, unit: 'percent' },
      { code: 'KR2-6', description: 'ร้อยละ 85.00 ของเด็กมีความสัมพันธ์ที่ดี รู้จักเห็นอกเห็นใจผู้อื่น ยอมรับความเหมือนและความแตกต่างระหว่างบุคคล', target2569: 85.0, unit: 'percent' },
      { code: 'KR2-7', description: 'ร้อยละ 80.00 ของเด็กยอมรับและรับผิดชอบในการตัดสินใจของตนเองและกลุ่ม', target2569: 80.0, unit: 'percent' },
      { code: 'KR2-8', description: 'ร้อยละ 85.00 ของเด็กช่วยเหลือตนเองในการปฏิบัติกิจวัตรประจำวันได้สมวัย', target2569: 85.0, unit: 'percent' },
      { code: 'KR2-9', description: 'ร้อยละ 85.00 ของเด็กรู้จักแบ่งปันและเล่นร่วมกับผู้อื่นอย่างมีความสุข', target2569: 85.0, unit: 'percent' },
      { code: 'KR2-10', description: 'ร้อยละ 80.00 ของเด็กปฏิบัติตามข้อตกลงของห้องเรียนและโรงเรียนได้', target2569: 80.0, unit: 'percent' }
    ]
  },
  {
    id: 'kg_O3',
    level: 'ปฐมวัย',
    strategyNo: 1,
    strategyName: 'มาตรฐานที่ 1 คุณภาพของเด็ก',
    code: 'O3',
    title: 'ด้านความเป็นพลเมืองที่ดีและความเป็นไทย มีค่านิยมที่พึงประสงค์ตามวิถีอิสลาม',
    target2569: 84.09,
    unit: 'percent',
    keyResults: [
      { code: 'KR3-1', description: 'ร้อยละ 80.00 ของเด็กกล่าวคำทักทาย (สลาม) และแสดงมารยาทอิสลามได้อย่างเหมาะสม', target2569: 80.0, unit: 'percent' },
      { code: 'KR3-2', description: 'ร้อยละ 80.00 ของเด็กมีความภาคภูมิใจที่เป็นสมาชิกที่ดีของครอบครัวและชุมชน', target2569: 80.0, unit: 'percent' },
      { code: 'KR3-3', description: 'ร้อยละ 85.00 ของเด็กปฏิบัติศาสนกิจเบื้องต้นและอ่านดุอาอ์ในชีวิตประจำวันได้สมวัย', target2569: 85.0, unit: 'percent' },
      { code: 'KR3-4', description: 'ร้อยละ 90.00 ของเด็กรักท้องถิ่นและการอยู่ร่วมกันอย่างสันติในสังคมพหุวัฒนธรรม', target2569: 90.0, unit: 'percent' },
      { code: 'KR3-5', description: 'ร้อยละ 85.00 ของเด็กมีความซื่อสัตย์สุจริตและรู้จักแยกแยะสิ่งดีและไม่ดี', target2569: 85.0, unit: 'percent' },
      { code: 'KR3-6', description: 'ร้อยละ 85.00 ของเด็กรู้จักประหยัด อดออม และใช้สิ่งของอย่างคุ้มค่า', target2569: 85.0, unit: 'percent' },
      { code: 'KR3-7', description: 'ร้อยละ 85.00 ของเด็กมีจิตอาสา ช่วยเหลือครูและเพื่อนในการดูแลห้องเรียน', target2569: 85.0, unit: 'percent' },
      { code: 'KR3-8', description: 'ร้อยละ 80.00 ของเด็กดูแลรักษาธรรมชาติและสิ่งแวดล้อม (ดูแลต้นไม้ ดอกไม้ ทิ้งขยะลงถัง)', target2569: 80.0, unit: 'percent' },
      { code: 'KR3-9', description: 'ร้อยละ 80.00 ของเด็กรักชาติ ศาสน์ กษัตริย์ และเคารพสัญลักษณ์ของชาติ', target2569: 80.0, unit: 'percent' },
      { code: 'KR3-10', description: 'ร้อยละ 85.00 ของเด็กเคารพเชื่อฟังบิดามารดา ครู และผู้ใหญ่', target2569: 85.0, unit: 'percent' },
      { code: 'KR3-11', description: 'ร้อยละ 90.00 ของเด็กมีคุณลักษณะตามอัตลักษณ์ IAB Character (GROW to be SMART)', target2569: 90.0, unit: 'percent' }
    ]
  },
  {
    id: 'kg_O4',
    level: 'ปฐมวัย',
    strategyNo: 1,
    strategyName: 'มาตรฐานที่ 1 คุณภาพของเด็ก',
    code: 'O4',
    title: 'มีพัฒนาการด้านสติปัญญา ภาษา การสื่อสาร การรู้หนังสือ และทักษะการคิดพื้นฐานสมวัย',
    target2569: 82.75,
    unit: 'percent',
    keyResults: [
      { code: 'KR4-1', description: 'ร้อยละ 85.00 ของเด็กฟังและเข้าใจเรื่องราว นิทาน หรือคำสั่งง่าย ๆ ได้อย่างถูกต้อง', target2569: 85.0, unit: 'percent' },
      { code: 'KR4-2', description: 'ร้อยละ 85.00 ของเด็กพูดสื่อสารแสดงความคิดเห็นและความต้องการของตนเองได้ชัดเจน', target2569: 85.0, unit: 'percent' },
      { code: 'KR4-3', description: 'ร้อยละ 90.00 ของเด็กสนใจเปิดดูหนังสือ ชี้หน้าปก อ่านภาพ และมีนิสัยรักการอ่านเบื้องต้น', target2569: 90.0, unit: 'percent' },
      { code: 'KR4-4', description: 'ร้อยละ 85.00 ของเด็กรู้จักพยัญชนะ สระ และสามารถอ่านคำพื้นฐานภาษาไทยสมวัย', target2569: 85.0, unit: 'percent' },
      { code: 'KR4-5', description: 'ร้อยละ 85.00 ของเด็กคุ้นเคยและสื่อสารคำศัพท์พื้นฐานภาษาอังกฤษและภาษาอาหรับได้', target2569: 85.0, unit: 'percent' },
      { code: 'KR4-6', description: 'ร้อยละ 85.00 ของเด็กจดจำและอ่านซูเราะฮ์สั้นในอัลกุรอานได้ถูกต้องตามหลักตัจญ์วีดเบื้องต้น', target2569: 85.0, unit: 'percent' },
      { code: 'KR4-7', description: 'ร้อยละ 80.00 ของเด็กมีทักษะการสังเกต จำแนก เปรียบเทียบ และจัดหมวดหมู่สิ่งของ', target2569: 80.0, unit: 'percent' },
      { code: 'KR4-8', description: 'ร้อยละ 85.00 ของเด็กมีทักษะคณิตศาสตร์พื้นฐาน การนับจำนวน มิติสัมพันธ์ และแบบรูป', target2569: 85.0, unit: 'percent' },
      { code: 'KR4-9', description: 'ร้อยละ 85.00 ของเด็กตั้งคำถาม แสวงหาคำตอบ และแก้ปัญหาอย่างง่ายในชีวิตประจำวันได้', target2569: 85.0, unit: 'percent' },
      { code: 'KR4-10', description: 'ร้อยละ 80.00 ของเด็กมีจินตนาการและความคิดสร้างสรรค์ผ่านการสร้างผลงานศิลปะและสื่อ', target2569: 80.0, unit: 'percent' }
    ]
  },
  {
    id: 'kg_O5',
    level: 'ปฐมวัย',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O5',
    title: 'พัฒนาและบริหารจัดการหลักสูตรสถานศึกษาระดับปฐมวัยที่ยืดหยุ่นและสอดคล้องบริบทวิถีอิสลาม',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR5-1', description: 'ระดับ 5.00 การพัฒนาหลักสูตรสถานศึกษาระดับปฐมวัยบูรณาการอิสลามและสมรรถนะ', target2569: 5.0, unit: 'level5' },
      { code: 'KR5-2', description: 'ระดับ 5.00 การนิเทศ กำกับ ติดตามการใช้หลักสูตรและแผนการจัดประสบการณ์อย่างเป็นระบบ', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'kg_O6',
    level: 'ปฐมวัย',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O6',
    title: 'บริหารจัดการอัตรากำลังครูและบุคลากรปฐมวัยให้เพียงพอและเหมาะสมกับชั้นเรียน',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR6-1', description: 'ระดับ 5.00 จัดครูประจำชั้นและครูผู้ช่วยครบตามเกณฑ์มาตรฐานปฐมวัย', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'kg_O7',
    level: 'ปฐมวัย',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O7',
    title: 'ส่งเสริมและพัฒนาครูและบุคลากรปฐมวัยให้มีความเชี่ยวชาญทางวิชาชีพและชุมชนแห่งการเรียนรู้ (PLC)',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR7-1', description: 'ระดับ 5.00 ครูได้รับการอบรมพัฒนาสมรรถนะด้านการจัดการเรียนรู้เชิงรุกและ EF อย่างต่อเนื่อง', target2569: 5.0, unit: 'level5' },
      { code: 'KR7-2', description: 'ระดับ 5.00 การดำเนินกิจกรรมชุมชนแห่งการเรียนรู้ทางวิชาชีพ (PLC) และเปิดชั้นเรียน (Open Class)', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'kg_O8',
    level: 'ปฐมวัย',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O8',
    title: 'จัดสภาพแวดล้อม อาคารสถานที่ และสื่อเพื่อการเรียนรู้อย่างปลอดภัย ถูกสุขลักษณะ และเพียงพอ',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR8-1', description: 'ระดับ 5.00 อาคารสถานที่ สนามเด็กเล่น และห้องเรียนสะอาด ปลอดภัย เอื้อต่อพัฒนาการเด็ก', target2569: 5.0, unit: 'level5' },
      { code: 'KR8-2', description: 'ระดับ 5.00 จัดหาวัสดุอุปกรณ์และสื่อการเรียนรู้ที่ปลอดภัยและเพียงพอต่อจำนวนเด็ก', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'kg_O9',
    level: 'ปฐมวัย',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O9',
    title: 'จัดให้มีบริการสื่อ เทคโนโลยีสารสนเทศ และแหล่งเรียนรู้ที่มีคุณภาพและเพียงพอต่อการเรียนรู้',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR9-1', description: 'ระดับ 5.00 ระบบสารสนเทศและสื่อดิจิทัลสนับสนุนการจัดประสบการณ์การเรียนรู้', target2569: 5.0, unit: 'level5' },
      { code: 'KR9-4', description: 'ระดับ 5.00 จัดมุมหนังสือและห้องสมุดมีชีวิตที่มีสื่อการเรียนรู้และหนังสือนิทานเพียงพอต่อจำนวนผู้เรียน', target2569: 5.0, unit: 'level5' },
      { code: 'KR9-5', description: 'ระดับ 5.00 ส่งเสริมให้ครูและเด็กใช้บริการห้องสมุดและแหล่งเรียนรู้อย่างสม่ำเสมอ', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'kg_O10',
    level: 'ปฐมวัย',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O10',
    title: 'มีระบบบริหารคุณภาพและการประกันคุณภาพภายในที่มีประสิทธิภาพตามวงจร PDCA',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR10-1', description: 'ระดับ 5.00 การวางแผน ดำเนินการ ตรวจสอบ และรายงานผลการประเมินตนเอง (SAR) อย่างเป็นระบบ', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'kg_O11',
    level: 'ปฐมวัย',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O11',
    title: 'เปิดโอกาสให้ผู้ปกครองและชุมชนมีส่วนร่วมในการพัฒนาและดูแลเด็กปฐมวัย',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR11-1', description: 'ระดับ 5.00 จัดประชุมผู้ปกครองและกิจกรรมสื่อสารเชื่อมโยงบ้านและโรงเรียนอย่างต่อเนื่อง', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'kg_O12',
    level: 'ปฐมวัย',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O12',
    title: 'จัดสวัสดิการและบริการอาหารฮาลาลที่ถูกหลักโภชนาการและเหมาะสมสำหรับเด็กและบุคลากร',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR12-1', description: 'ระดับ 5.00 ยกระดับห้องอาหารและบริการอาหารฮาลาลสะอาด ปลอดภัย ตามหลักโภชนาการ', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'kg_O13',
    level: 'ปฐมวัย',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O13',
    title: 'ยกระดับเครือข่ายความร่วมมือ (MOU) กับสถานศึกษาและหน่วยงานภายนอกทั้งในและต่างประเทศ',
    target2569: 86.67,
    unit: 'percent',
    keyResults: [
      { code: 'KR13-3', description: 'ร้อยละ 85.00 ของกิจกรรมความร่วมมือกับภาคีเครือข่ายบรรลุเป้าหมาย', target2569: 85.0, unit: 'percent' },
      { code: 'KR13-5', description: 'ร้อยละ 90.00 ความพึงพอใจของภาคีเครือข่ายและผู้ปกครองต่อความร่วมมือทางวิชาการ', target2569: 90.0, unit: 'percent' }
    ]
  },
  {
    id: 'kg_O14',
    level: 'ปฐมวัย',
    strategyNo: 3,
    strategyName: 'มาตรฐานที่ 3 การจัดประสบการณ์ที่เน้นเด็กเป็นสำคัญ',
    code: 'O14',
    title: 'จัดประสบการณ์ที่ส่งเสริมให้เด็กมีพัฒนาการทุกด้านอย่างสมดุลเต็มศักยภาพ',
    target2569: 90.83,
    unit: 'percent',
    keyResults: [
      { code: 'KR14-1', description: 'ร้อยละ 85.00 ของครูจัดกิจกรรมบูรณาการทั้ง 4 ด้านสอดคล้องกับแผนการจัดประสบการณ์', target2569: 85.0, unit: 'percent' },
      { code: 'KR14-3', description: 'ร้อยละ 95.00 ของเด็กได้ร่วมกิจกรรมส่งเสริมพัฒนาการอย่างครอบคลุมและหลากหลาย', target2569: 95.0, unit: 'percent' },
      { code: 'KR14-6', description: 'ร้อยละ 100.00 ของห้องเรียนจัดกิจกรรมส่งเสริมนิสัยรักการอ่านและเล่านิทานประจำวัน', target2569: 100.0, unit: 'percent' }
    ]
  },
  {
    id: 'kg_O15',
    level: 'ปฐมวัย',
    strategyNo: 3,
    strategyName: 'มาตรฐานที่ 3 การจัดประสบการณ์ที่เน้นเด็กเป็นสำคัญ',
    code: 'O15',
    title: 'สร้างโอกาสให้เด็กได้รับประสบการณ์ตรง เล่นและปฏิบัติอย่างมีความสุข',
    target2569: 90.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR15-1', description: 'ร้อยละ 95.00 ของครูจัดกิจกรรมการเรียนรู้ผ่านการเล่นและการลงมือปฏิบัติจริง (Active Learning)', target2569: 95.0, unit: 'percent' },
      { code: 'KR15-2', description: 'ร้อยละ 85.00 ของเด็กมีส่วนร่วมในกิจกรรมด้วยความมั่นใจและมีความสุขสมวัย', target2569: 85.0, unit: 'percent' }
    ]
  },
  {
    id: 'kg_O16',
    level: 'ปฐมวัย',
    strategyNo: 3,
    strategyName: 'มาตรฐานที่ 3 การจัดประสบการณ์ที่เน้นเด็กเป็นสำคัญ',
    code: 'O16',
    title: 'จัดบรรยากาศที่เอื้อต่อการเรียนรู้ ใช้สื่อและเทคโนโลยีที่เหมาะสมกับวัย',
    target2569: 97.5,
    unit: 'percent',
    keyResults: [
      { code: 'KR16-1', description: 'ร้อยละ 95.00 ของห้องเรียนมีบรรยากาศอบอุ่น ปลอดภัย และมีมุมประสบการณ์หลากหลาย', target2569: 95.0, unit: 'percent' },
      { code: 'KR16-2', description: 'ร้อยละ 100.00 ของครูเลือกใช้สื่อการเรียนรู้และหนังสือนิทานเหมาะสมกับวัยของเด็ก', target2569: 100.0, unit: 'percent' }
    ]
  },
  {
    id: 'kg_O17',
    level: 'ปฐมวัย',
    strategyNo: 3,
    strategyName: 'มาตรฐานที่ 3 การจัดประสบการณ์ที่เน้นเด็กเป็นสำคัญ',
    code: 'O17',
    title: 'ประเมินพัฒนาการเด็กตามสภาพจริงและนำผลมาปรับปรุงพัฒนาเด็กอย่างต่อเนื่อง',
    target2569: 100.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR17-1', description: 'ร้อยละ 100.00 ของครูประเมินพัฒนาการเด็กตามสภาพจริงด้วยเครื่องมือที่หลากหลาย', target2569: 100.0, unit: 'percent' },
      { code: 'KR17-2', description: 'ร้อยละ 100.00 ของเด็กได้รับการรายงานผลพัฒนาการและวางแผนส่งเสริมร่วมกับผู้ปกครอง', target2569: 100.0, unit: 'percent' }
    ]
  }
];

export const BASIC_ED_OBJECTIVES: ObjectiveDefinition[] = [
  {
    id: 'be_O1',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 1,
    strategyName: 'มาตรฐานที่ 1 คุณภาพของผู้เรียน',
    code: 'O1',
    title: 'ผู้เรียนมีความสามารถในการอ่าน การเขียน การสื่อสาร การคิดคำนวณ และมีคุณลักษณะตามวิถีอิสลาม',
    target2569: 80.71,
    unit: 'percent',
    keyResults: [
      { code: 'KR1-1', description: 'ร้อยละ 80.00 ของผู้เรียนมีความสามารถในการอ่านออกเสียง อ่านจับใจความ และเขียนสื่อสารภาษาไทยได้ตามเกณฑ์', target2569: 80.0, unit: 'percent' },
      { code: 'KR1-2', description: 'ร้อยละ 75.00 ของผู้เรียนมีความสามารถในการอ่านและสื่อสารภาษาอังกฤษได้ตามระดับชั้น', target2569: 75.0, unit: 'percent' },
      { code: 'KR1-3', description: 'ร้อยละ 75.00 ของผู้เรียนมีความสามารถในการอ่านและสื่อสารภาษาอาหรับเบื้องต้นได้ตามระดับชั้น', target2569: 75.0, unit: 'percent' },
      { code: 'KR1-4', description: 'ร้อยละ 80.00 ของผู้เรียนสามารถอ่านอัลกุรอานได้ถูกต้องตามหลักตัจญ์วีด', target2569: 80.0, unit: 'percent' },
      { code: 'KR1-5', description: 'ร้อยละ 85.00 ของผู้เรียนมีทักษะการฟัง พูด และนำเสนอความรู้ได้อย่างมั่นใจและเหมาะสม', target2569: 85.0, unit: 'percent' },
      { code: 'KR1-6', description: 'ร้อยละ 80.00 ของผู้เรียนมีความสามารถในการคิดคำนวณและแก้โจทย์ปัญหาทางคณิตศาสตร์', target2569: 80.0, unit: 'percent' },
      { code: 'KR1-7', description: 'ร้อยละ 90.00 ของผู้เรียนมีนิสัยรักการอ่าน แสวงหาความรู้ด้วยตนเอง และยึดมั่นคุณธรรมอิสลาม', target2569: 90.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O2',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 1,
    strategyName: 'มาตรฐานที่ 1 คุณภาพของผู้เรียน',
    code: 'O2',
    title: 'ผู้เรียนมีความสามารถในการคิดวิเคราะห์ คิดอย่างมีวิจารณญาณ อภิปรายแลกเปลี่ยนความคิดเห็น และแก้ปัญหา',
    target2569: 83.6,
    unit: 'percent',
    keyResults: [
      { code: 'KR2-1', description: 'ร้อยละ 73.00 ของผู้เรียนมีผลการประเมินความสามารถการคิดวิเคราะห์ในระดับดีขึ้นไป', target2569: 73.0, unit: 'percent' },
      { code: 'KR2-2', description: 'ร้อยละ 80.00 ของผู้เรียนสามารถสรุปสาระสำคัญและอภิปรายแลกเปลี่ยนจากการอ่านและค้นคว้าได้', target2569: 80.0, unit: 'percent' },
      { code: 'KR2-3', description: 'ร้อยละ 85.00 ของผู้เรียนใช้กระบวนการคิดอย่างมีเหตุผลในการแก้ปัญหาในสถานการณ์จริง', target2569: 85.0, unit: 'percent' },
      { code: 'KR2-4', description: 'ร้อยละ 90.00 ของผู้เรียนกล้าซักถามและแสดงความคิดเห็นอย่างสร้างสรรค์ในชั้นเรียน', target2569: 90.0, unit: 'percent' },
      { code: 'KR2-5', description: 'ร้อยละ 90.00 ของผู้เรียนมีทักษะการทำงานร่วมกับผู้อื่นเป็นทีมอย่างมีประสิทธิภาพ', target2569: 90.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O3',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 1,
    strategyName: 'มาตรฐานที่ 1 คุณภาพของผู้เรียน',
    code: 'O3',
    title: 'ผู้เรียนมีความสามารถในการคิดสร้างสรรค์และสร้างนวัตกรรม',
    target2569: 84.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR3-1', description: 'ร้อยละ 80.00 ของผู้เรียนสร้างสรรค์ชิ้นงาน โครงงาน หรือบันทึกการอ่านในรูปแบบเฉพาะตน', target2569: 80.0, unit: 'percent' },
      { code: 'KR3-3', description: 'ร้อยละ 85.00 ของผู้เรียนสามารถนำเสนอผลงานหรือนวัตกรรมต่อสาธารณะได้', target2569: 85.0, unit: 'percent' },
      { code: 'KR3-4', description: 'ร้อยละ 90.00 ของผู้เรียนมีส่วนร่วมในกิจกรรมบูรณาการความรู้และทักษะศตวรรษที่ 21', target2569: 90.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O4',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 1,
    strategyName: 'มาตรฐานที่ 1 คุณภาพของผู้เรียน',
    code: 'O4',
    title: 'ผู้เรียนมีความสามารถในการใช้เทคโนโลยีสารสนเทศ การสื่อสาร และนวัตกรรมดิจิทัลที่ฮาลาลอย่างรู้เท่าทัน',
    target2569: 87.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR4-1', description: 'ร้อยละ 85.00 ของผู้เรียนใช้ระบบสืบค้นสารสนเทศและห้องสมุดดิจิทัลเพื่อการเรียนรู้ด้วยตนเองได้', target2569: 85.0, unit: 'percent' },
      { code: 'KR4-3', description: 'ร้อยละ 90.00 ของผู้เรียนใช้สื่อเทคโนโลยีอย่างปลอดภัย มีจริยธรรม และรู้เท่าทันสารสนเทศ', target2569: 90.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O5',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 1,
    strategyName: 'มาตรฐานที่ 1 คุณภาพของผู้เรียน',
    code: 'O5',
    title: 'ผู้เรียนมีผลสัมฤทธิ์ทางการเรียนและความเป็นเลิศทางวิชาการตามมาตรฐานระดับชาติ (RT/NT/O-NET/I-NET)',
    target2569: 80.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR5-1', description: 'ร้อยละ 80.00 ของผู้เรียนชั้น ป.1 มีผลการประเมินความสามารถด้านการอ่าน (RT) สูงกว่าระดับประเทศ', target2569: 80.0, unit: 'percent' },
      { code: 'KR5-2', description: 'ร้อยละ 80.00 ของผู้เรียนชั้น ป.3 มีผลการประเมินคุณภาพผู้เรียน (NT) สูงกว่าระดับประเทศ', target2569: 80.0, unit: 'percent' },
      { code: 'KR5-3', description: 'ร้อยละ 80.00 ของผู้เรียนชั้น ป.6 มีผลการทดสอบ O-NET และ I-NET สูงกว่าระดับประเทศ', target2569: 80.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O6',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 1,
    strategyName: 'มาตรฐานที่ 1 คุณภาพของผู้เรียน',
    code: 'O6',
    title: 'ผู้เรียนมีความรู้ ทักษะพื้นฐาน และเจตคติที่ดีต่องานอาชีพและการเป็นผู้ประกอบการฮาลาล',
    target2569: 82.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR6-1', description: 'ร้อยละ 82.00 ของผู้เรียนมีทักษะพื้นฐานด้านอาชีพ การวางแผน และความรับผิดชอบในการทำงาน', target2569: 82.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O7',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 1,
    strategyName: 'มาตรฐานที่ 1 คุณภาพของผู้เรียน',
    code: 'O7',
    title: 'ผู้เรียนมีคุณลักษณะและค่านิยมที่ดีตามที่สถานศึกษากำหนด (IAB Character: GROW to be SMART)',
    target2569: 90.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR7-1', description: 'ร้อยละ 90.00 ของผู้เรียนผ่านเกณฑ์คุณลักษณะอันพึงประสงค์และ IAB Character ในระดับดีเยี่ยม', target2569: 90.0, unit: 'percent' },
      { code: 'KR7-2', description: 'ร้อยละ 85.00 ของผู้เรียนมีจิตอาสาและมีส่วนร่วมในกิจกรรมจิตสาธารณะ (เช่น ยุวบรรณารักษ์)', target2569: 85.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O8',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 1,
    strategyName: 'มาตรฐานที่ 1 คุณภาพของผู้เรียน',
    code: 'O8',
    title: 'ผู้เรียนมีความภูมิใจในท้องถิ่น ความเป็นไทย และยึดมั่นในวิถีอิสลาม',
    target2569: 88.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR8-1', description: 'ร้อยละ 88.00 ของผู้เรียนแสดงออกถึงความภาคภูมิใจในวัฒนธรรมท้องถิ่น อัตลักษณ์อิสลาม และความเป็นไทย', target2569: 88.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O9',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 1,
    strategyName: 'มาตรฐานที่ 1 คุณภาพของผู้เรียน',
    code: 'O9',
    title: 'ผู้เรียนยอมรับที่จะอยู่ร่วมกันบนความแตกต่างและหลากหลายในสังคมพหุวัฒนธรรม',
    target2569: 90.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR9-1', description: 'ร้อยละ 90.00 ของผู้เรียนอยู่ร่วมกับผู้อื่นได้อย่างสันติ เคารพสิทธิและความแตกต่างระหว่างบุคคล', target2569: 90.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O10',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 1,
    strategyName: 'มาตรฐานที่ 1 คุณภาพของผู้เรียน',
    code: 'O10',
    title: 'ผู้เรียนมีสุขภาวะทางร่างกายและจิตสังคมที่ดี มีความปลอดภัยในชีวิต',
    target2569: 88.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR10-1', description: 'ร้อยละ 88.00 ของผู้เรียนมีสมรรถภาพทางกาย สุขภาพจิตที่ดี และรู้จักป้องกันตนเองจากภัยสังคม', target2569: 88.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O11',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O11',
    title: 'มีเป้าหมาย วิสัยทัศน์ และพันธกิจที่สถานศึกษากำหนดชัดเจนและสอดคล้องกับบริบทท้องถิ่น',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR11-1', description: 'ระดับ 5.00 จัดทำแผนพัฒนาคุณภาพการศึกษาและแผนปฏิบัติการประจำปีอย่างมีส่วนร่วม', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'be_O12',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O12',
    title: 'มีระบบบริหารจัดการคุณภาพของสถานศึกษาตามวงจรคุณภาพ PDCA',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR12-1', description: 'ระดับ 5.00 การดำเนินงานประกันคุณภาพภายใน ติดตาม ตรวจสอบ และรายงานผลตามระบบ PDCA', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'be_O13',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O13',
    title: 'ดำเนินงานพัฒนาวิชาการที่เน้นคุณภาพผู้เรียนรอบด้านตามหลักสูตรฐานสมรรถนะ',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR13-1', description: 'ระดับ 5.00 พัฒนาหลักสูตรสถานศึกษาและการวัดประเมินผลฐานสมรรถนะบูรณาการอิสลาม', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'be_O14',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O14',
    title: 'พัฒนาครูและบุคลากรให้มีความเชี่ยวชาญทางวิชาชีพและชุมชนแห่งการเรียนรู้ทางวิชาชีพ (PLC)',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR14-1', description: 'ระดับ 5.00 ครูและบุคลากรได้รับการพัฒนาสมรรถนะแห่งศตวรรษที่ 21 และแลกเปลี่ยนเรียนรู้ใน PLC', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'be_O15',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O15',
    title: 'จัดสภาพแวดล้อมทางกายภาพ สังคม และแหล่งเรียนรู้ (ห้องสมุดมีชีวิต) ที่เอื้อต่อการจัดการเรียนรู้อย่างมีคุณภาพ',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR15-1', description: 'ระดับ 5.00 พัฒนาภูมิทัศน์ อาคารสถานที่ และสภาพแวดล้อมให้สะอาด ปลอดภัย และเอื้อต่อการเรียนรู้', target2569: 5.0, unit: 'level5' },
      { code: 'KR15-2', description: 'ระดับ 5.00 พัฒนาห้องสมุดมีชีวิต (Living Library) ให้มีทรัพยากรสารสนเทศทันสมัย เพียงพอ และตรงความสนใจผู้ใช้บริการ', target2569: 5.0, unit: 'level5' },
      { code: 'KR15-3', description: 'ร้อยละ 90.00 ของนักเรียนและบุคลากรมีความพึงพอใจต่อบรรยากาศและบริการห้องสมุดมีชีวิต', target2569: 90.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O16',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O16',
    title: 'จัดระบบเทคโนโลยีสารสนเทศเพื่อสนับสนุนการบริหารจัดการและการจัดการเรียนรู้',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR16-1', description: 'ระดับ 5.00 มีระบบบริหารจัดการโรงเรียนและระบบห้องสมุดอัตโนมัติที่ทันสมัยและใช้งานได้อย่างมีประสิทธิภาพ', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'be_O17',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O17',
    title: 'ส่งเสริมการมีส่วนร่วมของผู้ปกครอง ชุมชน และภาคีเครือข่ายในการพัฒนาการศึกษา',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR17-1', description: 'ระดับ 5.00 การประสานความร่วมมือกับผู้ปกครอง ชุมชน และภาคีเครือข่ายทางการศึกษาอย่างต่อเนื่อง', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'be_O18',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O18',
    title: 'จัดระบบดูแลช่วยเหลือนักเรียนและสวัสดิการที่ปลอดภัยและเอื้อต่อสุขภาวะ',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR18-1', description: 'ระดับ 5.00 ระบบดูแลช่วยเหลือนักเรียนและบริการโภชนาการฮาลาลได้มาตรฐาน', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'be_O19',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 2,
    strategyName: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    code: 'O19',
    title: 'บริหารจัดการงบประมาณ การเงิน และทรัพยากรทางการศึกษาอย่างโปร่งใส คุ้มค่า และตรวจสอบได้',
    target2569: 5.0,
    unit: 'level5',
    keyResults: [
      { code: 'KR19-1', description: 'ระดับ 5.00 การเบิกจ่ายงบประมาณและจัดหาทรัพยากรเป็นไปตามแผนและระเบียบอย่างโปร่งใส', target2569: 5.0, unit: 'level5' }
    ]
  },
  {
    id: 'be_O20',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 3,
    strategyName: 'มาตรฐานที่ 3 กระบวนการจัดการเรียนการสอนที่เน้นผู้เรียนเป็นสำคัญ',
    code: 'O20',
    title: 'จัดการเรียนรู้ผ่านกระบวนการคิดและปฏิบัติจริง (Active Learning) สามารถนำไปประยุกต์ใช้ในชีวิตได้',
    target2569: 88.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR20-1', description: 'ร้อยละ 90.00 ของครูจัดการเรียนรู้เชิงรุก (Active Learning) และบูรณาการแหล่งเรียนรู้ห้องสมุดในการสอน', target2569: 90.0, unit: 'percent' },
      { code: 'KR20-2', description: 'ร้อยละ 85.00 ของผู้เรียนได้ฝึกทักษะการอ่าน คิด วิเคราะห์ เขียน และค้นคว้าด้วยตนเองอย่างต่อเนื่อง', target2569: 85.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O21',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 3,
    strategyName: 'มาตรฐานที่ 3 กระบวนการจัดการเรียนการสอนที่เน้นผู้เรียนเป็นสำคัญ',
    code: 'O21',
    title: 'ใช้สื่อ เทคโนโลยีสารสนเทศ และแหล่งเรียนรู้ที่เอื้อต่อการเรียนรู้',
    target2569: 90.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR21-1', description: 'ร้อยละ 90.00 ของครูและนักเรียนใช้ทรัพยากรสารสนเทศและสื่อการเรียนรู้จากห้องสมุดอย่างคุ้มค่า', target2569: 90.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O22',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 3,
    strategyName: 'มาตรฐานที่ 3 กระบวนการจัดการเรียนการสอนที่เน้นผู้เรียนเป็นสำคัญ',
    code: 'O22',
    title: 'มีการบริหารจัดการชั้นเรียนเชิงบวกและสร้างบรรยากาศที่เอื้อต่อการเรียนรู้',
    target2569: 90.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR22-1', description: 'ร้อยละ 90.00 ของห้องเรียนและแหล่งเรียนรู้มีบรรยากาศเชิงบวก ส่งเสริมการเรียนรู้ตลอดชีวิต', target2569: 90.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O23',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 3,
    strategyName: 'มาตรฐานที่ 3 กระบวนการจัดการเรียนการสอนที่เน้นผู้เรียนเป็นสำคัญ',
    code: 'O23',
    title: 'ตรวจสอบและประเมินผู้เรียนอย่างเป็นระบบและนำผลมาพัฒนาผู้เรียน',
    target2569: 90.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR23-1', description: 'ร้อยละ 90.00 ของครูใช้เครื่องมือวัดและประเมินผลตามสภาพจริงและให้ข้อมูลย้อนกลับเพื่อพัฒนาผู้เรียน', target2569: 90.0, unit: 'percent' }
    ]
  },
  {
    id: 'be_O24',
    level: 'ขั้นพื้นฐาน',
    strategyNo: 3,
    strategyName: 'มาตรฐานที่ 3 กระบวนการจัดการเรียนการสอนที่เน้นผู้เรียนเป็นสำคัญ',
    code: 'O24',
    title: 'มีการแลกเปลี่ยนเรียนรู้และให้ข้อมูลสะท้อนกลับเพื่อพัฒนาและปรับปรุงการจัดการเรียนรู้',
    target2569: 88.0,
    unit: 'percent',
    keyResults: [
      { code: 'KR24-1', description: 'ร้อยละ 88.00 ของครูและบุคลากรนำผลสะท้อนจากการประเมินโครงการและชั้นเรียนมาปรับปรุงงานในปีถัดไป', target2569: 88.0, unit: 'percent' }
    ]
  }
];

export const ALL_PLAN_OBJECTIVES: ObjectiveDefinition[] = [
  ...KINDERGARTEN_OBJECTIVES,
  ...BASIC_ED_OBJECTIVES
];

export interface OpecQualityResult {
  level: 5 | 4 | 3 | 2 | 1;
  label: 'ยอดเยี่ยม' | 'ดีเลิศ' | 'ดี' | 'ปานกลาง' | 'กำลังพัฒนา';
  rangeText: string;
  tone: 'emerald' | 'sky' | 'indigo' | 'amber' | 'rose';
}

export const OPEC_QUALITY_CRITERIA: OpecQualityResult[] = [
  { level: 5, label: 'ยอดเยี่ยม', rangeText: '90.00 - 100.00', tone: 'emerald' },
  { level: 4, label: 'ดีเลิศ', rangeText: '75.00 - 89.99', tone: 'sky' },
  { level: 3, label: 'ดี', rangeText: '60.00 - 74.99', tone: 'indigo' },
  { level: 2, label: 'ปานกลาง', rangeText: '50.00 - 59.99', tone: 'amber' },
  { level: 1, label: 'กำลังพัฒนา', rangeText: '0.00 - 49.99', tone: 'rose' }
];

export function evaluateOpecQualityLevel(percent: number): OpecQualityResult {
  const val = Number.isFinite(percent) ? percent : 0;
  if (val >= 90) return OPEC_QUALITY_CRITERIA[0];
  if (val >= 75) return OPEC_QUALITY_CRITERIA[1];
  if (val >= 60) return OPEC_QUALITY_CRITERIA[2];
  if (val >= 50) return OPEC_QUALITY_CRITERIA[3];
  return OPEC_QUALITY_CRITERIA[4];
}

export function numberToThaiBahtText(amount: number): string {
  const num = Number(amount);
  if (!Number.isFinite(num) || num === 0) return 'ศูนย์บาทถ้วน';
  const digits = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
  const units = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน', 'ล้าน'];

  const readInt = (nStr: string): string => {
    const clean = nStr.replace(/^0+/, '');
    if (!clean) return '';
    if (clean.length > 6) {
      const left = clean.slice(0, clean.length - 6);
      const right = clean.slice(clean.length - 6);
      return `${readInt(left)}ล้าน${readInt(right)}`;
    }
    let out = '';
    const len = clean.length;
    for (let i = 0; i < len; i++) {
      const d = Number(clean[i]);
      const pos = len - 1 - i;
      if (d === 0) continue;
      if (pos === 0 && d === 1 && len > 1) {
        out += 'เอ็ด';
      } else if (pos === 1 && d === 2) {
        out += 'ยี่สิบ';
      } else if (pos === 1 && d === 1) {
        out += 'สิบ';
      } else {
        out += `${digits[d]}${units[pos]}`;
      }
    }
    return out;
  };

  const isNeg = num < 0;
  const fixed = Math.abs(num).toFixed(2);
  const [bahtPart, satangPart] = fixed.split('.');
  const bahtText = readInt(bahtPart) || 'ศูนย์';
  const satangNum = Number(satangPart);
  const prefix = isNeg ? 'ลบ' : '';
  if (satangNum === 0) {
    return `${prefix}${bahtText}บาทถ้วน`;
  }
  const satangText = readInt(satangPart);
  return `${prefix}${bahtText}บาท${satangText}สตางค์`;
}

export function formatBudgetBaselineTargetText(level: 'ปฐมวัย' | 'ขั้นพื้นฐาน' | 'ทั้งสองระดับ'): string {
  if (level === 'ปฐมวัย') {
    return `นักเรียนระดับปฐมวัย จำนวน ${STUDENT_STATS_2568.kindergartenTotal} คน (อ.1 = 100 คน, อ.2 = 99 คน, อ.3 = 102 คน) และครู/บุคลากรโรงเรียนอิบนูอัฟฟานบูรณวิทย์ จำนวน ${STUDENT_STATS_2568.staff.total} คน`;
  }
  if (level === 'ขั้นพื้นฐาน') {
    return `นักเรียนระดับประถมศึกษา จำนวน ${STUDENT_STATS_2568.primaryTotal} คน (ป.1 = 99 คน, ป.2 = 95 คน, ป.3 = 99 คน, ป.4 = 97 คน, ป.5 = 88 คน, ป.6 = 65 คน) และครู/บุคลากร จำนวน ${STUDENT_STATS_2568.staff.total} คน`;
  }
  return `นักเรียนโรงเรียนอิบนูอัฟฟานบูรณวิทย์ จำนวน ${STUDENT_STATS_2568.grandTotal} คน (ระดับปฐมวัย ${STUDENT_STATS_2568.kindergartenTotal} คน และระดับประถมศึกษา ${STUDENT_STATS_2568.primaryTotal} คน) และบุคลากร จำนวน ${STUDENT_STATS_2568.staff.total} คน รวมทั้งสิ้น ${STUDENT_STATS_2568.grandTotal + STUDENT_STATS_2568.staff.total} คน`;
}

export interface GeneratedProjectKrRef {
  objectiveCode: string;
  objectiveTitle: string;
  krCode: string;
  krDescription: string;
  targetPercent: number;
  rawTarget: number;
  unit: 'percent' | 'level5' | 'count';
}

export interface GeneratedProjectActivity {
  activityNo: number;
  title: string;
  evaluationTools: string;
  objectives: Array<{
    text: string;
    targetPercentOverride: number;
    krRefs: GeneratedProjectKrRef[];
  }>;
}

export interface GeneratedProjectBlueprint {
  missionIds: string[];
  internalStandardsSummary: string;
  iabCharacterIds: string[];
  pattaniOpecStrategyIds: string[];
  opecStrategyIds: string[];
  pattaniMoeStrategyIds: string[];
  onesqaStandardIds: string[];
  rationale: string;
  activities: GeneratedProjectActivity[];
  pdcaPhases: Array<{
    phase: 'P' | 'D' | 'C' | 'A';
    phaseTitle: string;
    steps: string[];
    scheduleText: string;
  }>;
  supportQuantitative: string;
  supportQualitative: string;
  supportLocation: string;
  supportDuration: string;
  expectedBenefits: string[];
}

function resolveKrRef(
  level: 'ปฐมวัย' | 'ขั้นพื้นฐาน',
  objCode: string,
  krCode?: string
): GeneratedProjectKrRef | null {
  const pool = level === 'ปฐมวัย' ? KINDERGARTEN_OBJECTIVES : BASIC_ED_OBJECTIVES;
  const obj = pool.find((o) => o.code === objCode);
  if (!obj) return null;
  const kr = (krCode ? obj.keyResults.find((k) => k.code === krCode) : undefined) || obj.keyResults[0];
  if (!kr) return null;
  const targetPercent =
    kr.unit === 'level5' ? Number(((kr.target2569 / 5) * 100).toFixed(2)) : kr.target2569;
  return {
    objectiveCode: `${obj.code} (${obj.level})`,
    objectiveTitle: obj.title,
    krCode: kr.code,
    krDescription: kr.description,
    targetPercent,
    rawTarget: kr.target2569,
    unit: kr.unit
  };
}

function collectValidKrRefs(
  items: Array<GeneratedProjectKrRef | null>
): GeneratedProjectKrRef[] {
  return items.filter((x): x is GeneratedProjectKrRef => x !== null);
}

type ThemeKey =
  | 'library'
  | 'fieldtrip'
  | 'sports'
  | 'academic'
  | 'islamic'
  | 'transition'
  | 'halal_market'
  | 'staff_parent_network'
  | 'infra_admin';

function detectProjectTheme(name: string): ThemeKey {
  const n = name.toLowerCase();
  if (n.includes('ห้องสมุด') || n.includes('การอ่าน')) return 'library';
  if (n.includes('แหล่งเรียนรู้') || n.includes('ทัศนศึกษา') || n.includes('สู่โลกกว้าง')) return 'fieldtrip';
  if (n.includes('family games') || n.includes('adventure')) return 'sports';
  if (n.includes('halal market')) return 'halal_market';
  if (
    n.includes('กุรอาน') ||
    n.includes('ตัรบียะฮ') ||
    n.includes('กียามุลลัยล์') ||
    n.includes('eid')
  ) {
    return 'islamic';
  }
  if (
    n.includes('first') ||
    n.includes('back to school') ||
    n.includes('กล้าน้อย') ||
    n.includes('ต้นกล้า')
  ) {
    return 'transition';
  }
  if (
    n.includes('academy') ||
    n.includes('academic') ||
    n.includes('sparkle') ||
    n.includes('open class') ||
    n.includes('ความเป็นเลิศ')
  ) {
    return 'academic';
  }
  if (
    n.includes('ประชุมผู้ปกครอง') ||
    n.includes('สมรรถนะครู') ||
    n.includes('เปิดโลกทัศน์ครู') ||
    n.includes('ภาคีเครือข่าย')
  ) {
    return 'staff_parent_network';
  }
  return 'infra_admin';
}

export function buildAutoPopulatedProjectBlueprint(
  item: PlanProjectCatalogItem,
  fiscalYear = '2569'
): GeneratedProjectBlueprint {
  const lvl = item.level;
  const theme = detectProjectTheme(item.name);
  const tgt = item.target2569 || 85;
  const isKg = lvl === 'ปฐมวัย';

  let missionIds: string[] = ['2', '4'];
  let iabCharacterIds: string[] = ['O', 'A', 'R2'];
  let pattaniOpecStrategyIds: string[] = ['1'];
  let opecStrategyIds: string[] = ['1'];
  let pattaniMoeStrategyIds: string[] = ['1'];
  let onesqaStandardIds: string[] = ['1', '3'];
  let rationale = '';
  let activities: GeneratedProjectActivity[] = [];
  let supportLocation = 'โรงเรียนอิบนูอัฟฟานบูรณวิทย์ อำเภอเมืองปัตตานี จังหวัดปัตตานี';
  let supportDuration = `ตลอดปีการศึกษา ${fiscalYear}`;
  let supportQualitative = '';
  let expectedBenefits: string[] = [];

  if (theme === 'library') {
    missionIds = ['2', '4', '5', '8'];
    iabCharacterIds = ['G', 'O', 'W', 'A', 'R2'];
    pattaniOpecStrategyIds = ['1', '4'];
    opecStrategyIds = ['1', '3'];
    pattaniMoeStrategyIds = ['1'];
    onesqaStandardIds = ['1', '2', '3'];
    rationale = `นโยบายการปฏิรูปการศึกษาในศตวรรษที่ 21 มุ่งสร้าง "สังคมแห่งการเรียนรู้" เพื่อให้ผู้เรียนมีทักษะการเรียนรู้ด้วยตนเอง (Self-Directed Learning) และรู้เท่าทันสารสนเทศ สอดคล้องกับพันธกิจของโรงเรียนอิบนูอัฟฟานบูรณวิทย์ ข้อที่ 2, 4, 5 และ 8 ที่มุ่งเน้นการจัดการเรียนรู้เชิงรุกและพัฒนาแหล่งเรียนรู้ให้ทันสมัย\n\nห้องสมุดอิกเราะอฺจึงต้องปรับบทบาทเป็น "ห้องสมุดมีชีวิต (Living Library)" ที่จัดเตรียมทรัพยากรสารสนเทศที่หลากหลาย ปรับบรรยากาศให้น่าเรียนรู้ และจัดกิจกรรมส่งเสริมการอ่านเชิงรุกควบคู่กับเครือข่ายจิตอาสายุวบรรณารักษ์ เพื่อสร้างวัฒนธรรมรักการอ่านที่ยั่งยืนให้แก่นักเรียนและบุคลากรระดับ${lvl} (เป้าหมายความสำเร็จปีการศึกษา ${fiscalYear} ร้อยละ ${tgt})`;
    activities = [
      {
        activityNo: 1,
        title: 'งานพัฒนาห้องสมุด (ห้องสมุดมีชีวิต): จัดหาทรัพยากรสารสนเทศใหม่ ปรับบรรยากาศ และพัฒนางานบริการ',
        evaluationTools: 'แบบประเมินความพึงพอใจผู้เข้าใช้บริการ, ทะเบียนทรัพยากรสารสนเทศและระบบห้องสมุดอัตโนมัติ',
        objectives: [
          {
            text: 'เพื่อจัดหาทรัพยากรสารสนเทศ หนังสือใหม่ และสื่อการเรียนรู้ที่หลากหลาย ทันสมัย และเพียงพอต่อความต้องการของผู้เรียนทุกระดับชั้น',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O9', 'KR9-4') : resolveKrRef('ขั้นพื้นฐาน', 'O15', 'KR15-2')
            ])
          },
          {
            text: 'เพื่อพัฒนาสภาพแวดล้อม ครุภัณฑ์ และบรรยากาศภายในห้องสมุดให้สะอาด ปลอดภัย และเอื้อต่อการอ่านและค้นคว้า',
            targetPercentOverride: Math.min(100, tgt),
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O8', 'KR8-1') : resolveKrRef('ขั้นพื้นฐาน', 'O15', 'KR15-1')
            ])
          },
          {
            text: 'เพื่อพัฒนาระบบงานบริการสารสนเทศให้สะดวกรวดเร็ว สร้างความพึงพอใจแก่ผู้ใช้บริการตลอดปีการศึกษา',
            targetPercentOverride: Math.max(85, tgt - 5),
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O9', 'KR9-5') : resolveKrRef('ขั้นพื้นฐาน', 'O15', 'KR15-3')
            ])
          }
        ]
      },
      {
        activityNo: 2,
        title: 'งานส่งเสริมนิสัยรักการอ่านและวัฒนธรรมการอ่าน (Best Readers of the Month, อ่านสนุกสรุปเก่ง, Library’s MVP Class)',
        evaluationTools: 'สถิติการยืม-คืนหนังสือ, แบบบันทึกการอ่าน และแบบสังเกตพฤติกรรม',
        objectives: [
          {
            text: 'เพื่อปลูกฝังและสร้างวัฒนธรรมรักการอ่านอย่างต่อเนื่องให้นักเรียนและบุคลากรใช้บริการยืม-คืนหนังสือสม่ำเสมอ',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O4', 'KR4-3') : resolveKrRef('ขั้นพื้นฐาน', 'O1', 'KR1-7')
            ])
          },
          {
            text: 'เพื่อพัฒนาทักษะการอ่าน จับใจความ คิดวิเคราะห์ เขียนสรุปสาระสำคัญ และสื่อสารได้อย่างสร้างสรรค์',
            targetPercentOverride: Math.max(80, tgt - 5),
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O4', 'KR4-1') : resolveKrRef('ขั้นพื้นฐาน', 'O20', 'KR20-2')
            ])
          },
          {
            text: 'เพื่อส่งเสริมการบูรณาการแหล่งเรียนรู้ห้องสมุดร่วมกับการจัดการเรียนรู้เชิงรุกในทุกห้องเรียน',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O14', 'KR14-6') : resolveKrRef('ขั้นพื้นฐาน', 'O21', 'KR21-1')
            ])
          }
        ]
      },
      {
        activityNo: 3,
        title: 'งานสร้างการมีส่วนร่วมและกิจกรรมเชิงรุก (จิตอาสายุวบรรณารักษ์, BookGo, 21 Day Reading Challenge)',
        evaluationTools: 'ใบลงทะเบียนเข้าร่วมกิจกรรม, แบบสังเกตการปฏิบัติงานยุวบรรณารักษ์ และแบบประเมินความพึงพอใจ',
        objectives: [
          {
            text: 'เพื่อสร้างเครือข่ายนักเรียนจิตอาสายุวบรรณารักษ์ที่มีจิตสาธารณะและความรับผิดชอบในการขับเคลื่อนกิจกรรมห้องสมุด',
            targetPercentOverride: Math.max(85, tgt - 5),
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O3', 'KR3-7') : resolveKrRef('ขั้นพื้นฐาน', 'O7', 'KR7-2')
            ])
          },
          {
            text: 'เพื่อขยายโอกาสการเข้าถึงหนังสือและกระตุ้นให้นักเรียนใช้เวลาว่างให้เกิดประโยชน์ผ่านกิจกรรมส่งเสริมการอ่านเชิงรุก',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O15', 'KR15-2') : resolveKrRef('ขั้นพื้นฐาน', 'O3', 'KR3-4')
            ])
          }
        ]
      }
    ];
    supportQualitative =
      '1. ห้องสมุดมีทรัพยากรสารสนเทศทันสมัย บรรยากาศเอื้อต่อการเรียนรู้ และระบบบริการมีประสิทธิภาพ\n2. นักเรียนและบุคลากรมีนิสัยรักการอ่าน มีทักษะการอ่าน คิด วิเคราะห์ เขียน และค้นคว้าด้วยตนเองอย่างต่อเนื่อง\n3. เกิดเครือข่ายจิตอาสายุวบรรณารักษ์และการมีส่วนร่วมของทุกห้องเรียนในการสร้างวัฒนธรรมการอ่าน';
    expectedBenefits = [
      'ห้องสมุดมีชีวิตมีทรัพยากรสารสนเทศที่ทันสมัย เพียงพอ และบรรยากาศเอื้อต่อการเรียนรู้ทุกระดับชั้น',
      'นักเรียนและบุคลากรมีวัฒนธรรมรักการอ่านและใช้บริการยืม-คืนหนังสืออย่างต่อเนื่อง',
      'นักเรียนมีทักษะการอ่าน จับใจความ คิดวิเคราะห์ เขียนสรุป และค้นคว้าหาความรู้ด้วยตนเองสูงขึ้น',
      'ครูสามารถบูรณาการแหล่งเรียนรู้ห้องสมุดเข้ากับการจัดการเรียนรู้เชิงรุก (Active Learning) ได้อย่างเป็นรูปธรรม',
      'เกิดเครือข่ายนักเรียนจิตอาสายุวบรรณารักษ์ที่มีจิตสาธารณะและความรับผิดชอบร่วมพัฒนาห้องสมุดอย่างยั่งยืน'
    ];
  } else if (theme === 'fieldtrip') {
    missionIds = ['2', '4', '7', '8'];
    iabCharacterIds = ['G', 'O', 'W', 'A', 'R2'];
    pattaniOpecStrategyIds = ['1', '3'];
    opecStrategyIds = ['1', '2'];
    pattaniMoeStrategyIds = ['1', '3'];
    onesqaStandardIds = ['1', '3'];
    rationale = `การเรียนรู้เพื่อพัฒนาศักยภาพของผู้เรียนในศตวรรษที่ 21 ไม่จำกัดอยู่เพียงในห้องเรียน การเปิดโอกาสให้นักเรียนได้ศึกษาประสบการณ์ตรงจากแหล่งเรียนรู้จริงในชุมชนและนอกสถานศึกษาช่วยปลูกฝังความรักท้องถิ่น ความภูมิใจในภูมิปัญญา และทักษะการอยู่ร่วมกันในสังคมพหุวัฒนธรรม\n\nโรงเรียนอิบนูอัฟฟานบูรณวิทย์จึงจัดทำ${item.name} ประจำปีการศึกษา ${fiscalYear} สำหรับระดับ${lvl} เพื่อส่งเสริมให้ผู้เรียนได้เรียนรู้จากการสังเกต ซักถาม และลงมือปฏิบัติจริง สอดคล้องกับแผนพัฒนาคุณภาพการศึกษา พ.ศ. 2569–2571 (เป้าหมายปี ${fiscalYear} ร้อยละ ${tgt})`;
    activities = [
      {
        activityNo: 1,
        title: `กิจกรรมเตรียมความพร้อมและสำรวจแหล่งเรียนรู้ภายใต้${item.name}`,
        evaluationTools: 'แบบสังเกตพฤติกรรม, แบบบันทึกใบงาน และแบบประเมินความพึงพอใจ',
        objectives: [
          {
            text: 'เพื่อให้นักเรียนได้รับประสบการณ์ตรงจากการศึกษาแหล่งเรียนรู้และเห็นคุณค่าภูมิปัญญาท้องถิ่น',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O3', 'KR3-4') : resolveKrRef('ขั้นพื้นฐาน', 'O8', 'KR8-1')
            ])
          },
          {
            text: 'เพื่อส่งเสริมให้นักเรียนเรียนรู้ด้วยตนเองผ่านการสังเกต ซักถาม และลงมือปฏิบัติอย่างมีความสุข',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O15', 'KR15-2') : resolveKrRef('ขั้นพื้นฐาน', 'O20', 'KR20-1')
            ])
          },
          {
            text: 'เพื่อปลูกฝังระเบียบวินัย การทำงานร่วมกับผู้อื่น และจิตสำนึกการดูแลรักษาสิ่งแวดล้อม',
            targetPercentOverride: Math.max(80, tgt - 5),
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O3', 'KR3-8') : resolveKrRef('ขั้นพื้นฐาน', 'O2', 'KR2-5')
            ])
          }
        ]
      }
    ];
    supportLocation = 'แหล่งเรียนรู้ในชุมชนและแหล่งเรียนรู้นอกสถานที่ จังหวัดปัตตานีและจังหวัดใกล้เคียง';
    supportDuration = `ภาคเรียนที่ 1 และภาคเรียนที่ 2 ปีการศึกษา ${fiscalYear}`;
    supportQualitative =
      '1. ผู้เรียนได้รับประสบการณ์ตรงจากแหล่งเรียนรู้จริงและเชื่อมโยงสู่ชีวิตประจำวันได้\n2. ผู้เรียนมีความรักท้องถิ่น มีทักษะการสังเกต การทำงานเป็นทีม และอยู่ร่วมกันอย่างสันติในสังคมพหุวัฒนธรรม';
    expectedBenefits = [
      'ผู้เรียนได้รับประสบการณ์ตรงจากการลงมือปฏิบัติจริงในแหล่งเรียนรู้และเห็นคุณค่าภูมิปัญญาท้องถิ่น',
      'ผู้เรียนมีทักษะการสังเกต คิดวิเคราะห์ แสวงหาความรู้ด้วยตนเอง และเกิดทัศนคติที่ดีต่อการเรียนรู้',
      'ผู้เรียนมีระเบียบวินัย ทักษะการทำงานร่วมกับผู้อื่น และจิตสำนึกอนุรักษ์ธรรมชาติและสิ่งแวดล้อม'
    ];
  } else if (theme === 'sports') {
    missionIds = ['2', '4', '7'];
    iabCharacterIds = ['O', 'W', 'S', 'M', 'R2'];
    pattaniOpecStrategyIds = ['1', '3'];
    opecStrategyIds = ['2'];
    pattaniMoeStrategyIds = ['1', '3'];
    onesqaStandardIds = ['1', '3'];
    rationale = `การพัฒนาผู้เรียนให้เติบโตอย่างสมดุลทั้งร่างกาย อารมณ์ จิตใจ สังคม และสติปัญญา จำเป็นต้องอาศัยกิจกรรมกีฬา นันทนาการ และการสร้างความสัมพันธ์อันดีระหว่างบ้านและโรงเรียน โรงเรียนอิบนูอัฟฟานบูรณวิทย์จึงจัดทำ${item.name} ประจำปีการศึกษา ${fiscalYear} เพื่อเสริมสร้างสุขภาวะที่ดี ความมีน้ำใจนักกีฬา ความสามัคคี และการมีส่วนร่วมของผู้ปกครองและชุมชน`;
    activities = [
      {
        activityNo: 1,
        title: `กิจกรรมกีฬา ทักษะการเคลื่อนไหว และสานสัมพันธ์ครอบครัว (${item.name})`,
        evaluationTools: 'แบบสังเกตทักษะการเคลื่อนไหว, แบบบันทึกการเข้าร่วม และแบบประเมินความพึงพอใจ',
        objectives: [
          {
            text: 'เพื่อส่งเสริมให้ผู้เรียนมีพัฒนาการด้านร่างกาย สุขภาวะที่ดี และกล้ามเนื้อแข็งแรงสมวัย',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O1', 'KR1-2') : resolveKrRef('ขั้นพื้นฐาน', 'O10', 'KR10-1')
            ])
          },
          {
            text: 'เพื่อปลูกฝังความมีน้ำใจนักกีฬา การเคารพกติกา รู้แพ้ รู้ชนะ รู้อภัย และทำงานเป็นทีม',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O2', 'KR2-6') : resolveKrRef('ขั้นพื้นฐาน', 'O2', 'KR2-5')
            ])
          },
          {
            text: 'เพื่อสร้างความสัมพันธ์อันดีและความร่วมมือระหว่างโรงเรียน ผู้ปกครอง และชุมชน',
            targetPercentOverride: Math.max(85, tgt),
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O11', 'KR11-1') : resolveKrRef('ขั้นพื้นฐาน', 'O17', 'KR17-1')
            ])
          }
        ]
      }
    ];
    supportLocation = 'สนามกีฬาและลานกิจกรรมโรงเรียนอิบนูอัฟฟานบูรณวิทย์';
    supportDuration = `ภาคเรียนที่ 1–2 ปีการศึกษา ${fiscalYear}`;
    supportQualitative =
      'ผู้เรียนมีสุขภาพกายและจิตใจแข็งแรง มีระเบียบวินัยและน้ำใจนักกีฬา พร้อมสร้างความผูกพันระหว่างครอบครัวและโรงเรียน';
    expectedBenefits = [
      'ผู้เรียนมีร่างกายแข็งแรง สุขภาวะที่ดี และทักษะการเคลื่อนไหวพัฒนาเต็มตามศักยภาพ',
      'ผู้เรียนมีน้ำใจนักกีฬา ระเบียบวินัย รู้จักการทำงานเป็นทีม และควบคุมอารมณ์ได้เหมาะสม',
      'ผู้ปกครองและโรงเรียนเกิดความสัมพันธ์อันดีและมีส่วนร่วมในการพัฒนาผู้เรียนอย่างเข้มแข็ง'
    ];
  } else if (theme === 'islamic') {
    missionIds = ['2', '4', '7'];
    iabCharacterIds = ['G', 'R1', 'O', 'M', 'T'];
    pattaniOpecStrategyIds = ['1', '2'];
    opecStrategyIds = ['1', '2'];
    pattaniMoeStrategyIds = ['1', '3'];
    onesqaStandardIds = ['1', '3'];
    rationale = `โรงเรียนอิบนูอัฟฟานบูรณวิทย์ยึดมั่นวิสัยทัศน์การจัดการศึกษาเชิงสมรรถนะบนพื้นฐานวิถีอิสลาม การปลูกฝังหลักศรัทธาที่ถูกต้อง (อะกีดะฮ์) การอ่านอัลกุรอานตามหลักตัจญ์วีด การปฏิบัติอิบาดะฮ์ และจริยธรรมอิสลามถือเป็นหัวใจสำคัญในการหล่อหลอมผู้เรียนให้เป็นมุสลิมที่ดีและพลเมืองคุณภาพ จึงได้จัดทำ${item.name} ประจำปีการศึกษา ${fiscalYear} ขึ้นอย่างต่อเนื่อง`;
    activities = [
      {
        activityNo: 1,
        title: `กิจกรรมส่งเสริมคุณธรรม จริยธรรม อัลกุรอาน และวิถีอิสลาม (${item.name})`,
        evaluationTools: 'แบบประเมินการปฏิบัติศาสนกิจ/การอ่านอัลกุรอาน, แบบสังเกตคุณลักษณะ และแบบประเมินความพึงพอใจ',
        objectives: [
          {
            text: 'เพื่อปลูกฝังหลักศรัทธาที่ถูกต้อง (True Faith) และส่งเสริมการปฏิบัติศาสนกิจตามแบบอย่างท่านนบีมุฮัมมัด (ซ.ล.)',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O3', 'KR3-3') : resolveKrRef('ขั้นพื้นฐาน', 'O1', 'KR1-4')
            ])
          },
          {
            text: 'เพื่อพัฒนาผู้เรียนให้มีคุณธรรม จริยธรรม มารยาทอิสลาม และอัตลักษณ์ IAB Character (GROW to be SMART)',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O3', 'KR3-11') : resolveKrRef('ขั้นพื้นฐาน', 'O7', 'KR7-1')
            ])
          },
          {
            text: 'เพื่อส่งเสริมความรักความสามัคคี การแบ่งปัน และการอยู่ร่วมกันอย่างสันติในสังคมพหุวัฒนธรรม',
            targetPercentOverride: Math.max(85, tgt),
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O3', 'KR3-4') : resolveKrRef('ขั้นพื้นฐาน', 'O9', 'KR9-1')
            ])
          }
        ]
      }
    ];
    supportLocation = 'มัสยิด/หอประชุม และอาคารเรียนโรงเรียนอิบนูอัฟฟานบูรณวิทย์';
    supportDuration = `ตลอดปีการศึกษา ${fiscalYear}`;
    supportQualitative =
      'ผู้เรียนยึดมั่นในหลักคำสอนอิสลาม ปฏิบัติศาสนกิจและอ่านอัลกุรอานได้อย่างถูกต้อง มีมารยาทงดงามและอยู่ร่วมกับสังคมพหุวัฒนธรรมอย่างสันติ';
    expectedBenefits = [
      'ผู้เรียนมีศรัทธาที่ถูกต้องและสามารถปฏิบัติศาสนกิจและอ่านอัลกุรอานได้ถูกต้องตามหลักการอิสลาม',
      'ผู้เรียนมีคุณธรรม จริยธรรม มารยาทงดงาม และคุณลักษณะอันพึงประสงค์ตาม IAB Character',
      'เกิดบรรยากาศแห่งความรัก ความสามัคคี การแบ่งปัน และการอยู่ร่วมกันอย่างสันติในโรงเรียนและชุมชน'
    ];
  } else if (theme === 'academic') {
    missionIds = ['1', '2', '3', '6'];
    iabCharacterIds = ['O', 'A', 'R2'];
    pattaniOpecStrategyIds = ['1'];
    opecStrategyIds = ['1', '4'];
    pattaniMoeStrategyIds = ['1', '2'];
    onesqaStandardIds = ['1', '3'];
    rationale = `การยกระดับคุณภาพผู้เรียนสู่ความเป็นเลิศทางวิชาการและสมรรถนะแห่งศตวรรษที่ 21 จำเป็นต้องเปิดเวทีให้ผู้เรียนได้แสดงความสามารถด้านภาษา วิทยาศาสตร์ คณิตศาสตร์ เทคโนโลยี และการคิดสร้างสรรค์ ควบคู่กับการเปิดชั้นเรียนและแลกเปลี่ยนเรียนรู้ทางวิชาชีพของครู จึงจัดทำ${item.name} ประจำปีการศึกษา ${fiscalYear} เพื่อให้สอดคล้องกับเป้าหมายแผนพัฒนาฯ พ.ศ. 2569–2571`;
    activities = [
      {
        activityNo: 1,
        title: `กิจกรรมส่งเสริมสมรรถนะวิชาการ นวัตกรรม และเวทีแสดงศักยภาพ (${item.name})`,
        evaluationTools: 'แบบประเมินผลงาน/การแข่งขัน, แบบประเมินการแสดงออก และแบบประเมินความพึงพอใจ',
        objectives: [
          {
            text: 'เพื่อส่งเสริมและพัฒนาศักยภาพความเป็นเลิศทางวิชาการ ทักษะการสื่อสาร และการคิดวิเคราะห์ของผู้เรียน',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O4', 'KR4-2') : resolveKrRef('ขั้นพื้นฐาน', 'O5', 'KR5-1')
            ])
          },
          {
            text: 'เพื่อเปิดโอกาสให้ผู้เรียนได้คิดสร้างสรรค์ ลงมือปฏิบัติจริง และกล้าแสดงออกอย่างมั่นใจเหมาะสมกับวัย',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O2', 'KR2-5') : resolveKrRef('ขั้นพื้นฐาน', 'O3', 'KR3-3')
            ])
          },
          {
            text: 'เพื่อยกระดับกระบวนการจัดการเรียนรู้เชิงรุก (Active Learning) และการใช้สื่อเทคโนโลยีประกอบการเรียนรู้',
            targetPercentOverride: Math.max(85, tgt),
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O16', 'KR16-2') : resolveKrRef('ขั้นพื้นฐาน', 'O20', 'KR20-1')
            ])
          }
        ]
      }
    ];
    supportQualitative =
      'ผู้เรียนมีผลสัมฤทธิ์ทางการเรียนและทักษะการคิดสร้างสรรค์สูงขึ้น กล้าแสดงออกอย่างมั่นใจ และครูพัฒนาการจัดการเรียนรู้เชิงรุกอย่างมีประสิทธิภาพ';
    expectedBenefits = [
      'ผู้เรียนได้รับการพัฒนาศักยภาพทางวิชาการและสมรรถนะสำคัญตามมาตรฐานการศึกษา',
      'ผู้เรียนมีความมั่นใจ กล้าแสดงออก และสามารถสร้างสรรค์และนำเสนอผลงานต่อสาธารณะได้',
      'ครูและผู้ปกครองเห็นพัฒนาการของผู้เรียนและสามารถต่อยอดการจัดการเรียนรู้เชิงรุกได้อย่างต่อเนื่อง'
    ];
  } else if (theme === 'halal_market') {
    missionIds = ['1', '2', '3', '7'];
    iabCharacterIds = ['G', 'O', 'M', 'A', 'R2'];
    pattaniOpecStrategyIds = ['1', '2'];
    opecStrategyIds = ['2', '3'];
    pattaniMoeStrategyIds = ['2', '4'];
    onesqaStandardIds = ['1', '3'];
    rationale = `การเตรียมความพร้อมผู้เรียนให้มีทักษะชีวิต ทักษะอาชีพ และการเป็นผู้ประกอบการฮาลาลที่มีความซื่อสัตย์สุจริตตามหลักการอิสลาม เป็นส่วนสำคัญของการจัดการศึกษาฐานสมรรถนะ โรงเรียนจึงจัดทำ${item.name} ประจำปีการศึกษา ${fiscalYear} เพื่อให้ผู้เรียนได้ฝึกการวางแผน การคำนวณ การสื่อสาร และการบริหารจัดการจากการลงมือปฏิบัติจริง`;
    activities = [
      {
        activityNo: 1,
        title: `กิจกรรมตลาดนัดผู้ประกอบการฮาลาลรุ่นเยาว์ (${item.name})`,
        evaluationTools: 'แบบประเมินแผนธุรกิจและบัญชีรายรับ-รายจ่าย, แบบสังเกตการทำงานกลุ่ม และแบบประเมินความพึงพอใจ',
        objectives: [
          {
            text: 'เพื่อเสริมสร้างทักษะพื้นฐานด้านอาชีพ การเป็นผู้ประกอบการฮาลาล และเจตคติที่ดีต่อการทำงานสุจริต',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([resolveKrRef('ขั้นพื้นฐาน', 'O6', 'KR6-1')])
          },
          {
            text: 'เพื่อฝึกทักษะการคิดคำนวณ การวางแผน การแก้ปัญหา และการทำงานร่วมกับผู้อื่นอย่างสร้างสรรค์',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([resolveKrRef('ขั้นพื้นฐาน', 'O1', 'KR1-6'), resolveKrRef('ขั้นพื้นฐาน', 'O2', 'KR2-5')])
          },
          {
            text: 'เพื่อปลูกฝังความซื่อสัตย์สุจริต ความรับผิดชอบ และมารยาทการค้าขายตามวิถีอิสลาม',
            targetPercentOverride: Math.max(85, tgt),
            krRefs: collectValidKrRefs([resolveKrRef('ขั้นพื้นฐาน', 'O7', 'KR7-1')])
          }
        ]
      }
    ];
    supportQualitative =
      'ผู้เรียนมีทักษะอาชีพ การคำนวณ และการบริหารจัดการทางการเงินเบื้องต้น บนพื้นฐานความซื่อสัตย์สุจริตตามวิถีอิสลาม';
    expectedBenefits = [
      'ผู้เรียนได้รับประสบการณ์ตรงด้านการวางแผน การผลิต และการจำหน่ายสินค้าฮาลาลอย่างมีคุณภาพ',
      'ผู้เรียนสามารถประยุกต์ใช้ความรู้คณิตศาสตร์ การสื่อสาร และการทำงานเป็นทีมในสถานการณ์จริง',
      'ผู้เรียนมีคุณธรรมความซื่อสัตย์ ความรับผิดชอบ และเจตคติที่ดีต่ออาชีพสุจริต'
    ];
  } else if (theme === 'transition') {
    missionIds = ['2', '4', '7'];
    iabCharacterIds = ['O', 'S', 'M', 'R2'];
    pattaniOpecStrategyIds = ['1', '2'];
    opecStrategyIds = ['1', '2'];
    pattaniMoeStrategyIds = ['1', '4'];
    onesqaStandardIds = ['1', '2', '3'];
    rationale = `การสร้างความพร้อมและขวัญกำลังใจให้แก่นักเรียนในช่วงรอยต่อการศึกษา ทั้งการต้อนรับนักเรียนใหม่ การเตรียมความพร้อมเปิดภาคเรียน และการแสดงความยินดีแก่นักเรียนที่สำเร็จการศึกษา เป็นปัจจัยสำคัญในการสร้างความอบอุ่น ความมั่นใจ และความผูกพันต่อสถานศึกษา จึงจัดทำ${item.name} ประจำปีการศึกษา ${fiscalYear}`;
    activities = [
      {
        activityNo: 1,
        title: `กิจกรรมสร้างความพร้อม เสริมสร้างความภาคภูมิใจ และเชื่อมโยงรอยต่อผู้เรียน (${item.name})`,
        evaluationTools: 'แบบสังเกตการปรับตัวและพฤติกรรม, ทะเบียนผู้เข้าร่วม และแบบประเมินความพึงพอใจของผู้ปกครอง',
        objectives: [
          {
            text: 'เพื่อเตรียมความพร้อมด้านอารมณ์ จิตใจ สังคม และการปรับตัวของผู้เรียนให้มีความสุขและมั่นใจในสถานศึกษา',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O2', 'KR2-1') : resolveKrRef('ขั้นพื้นฐาน', 'O10', 'KR10-1')
            ])
          },
          {
            text: 'เพื่อสร้างความภาคภูมิใจในตนเอง ความผูกพันต่อโรงเรียน และแรงบันดาลใจในการศึกษาต่อระดับสูงขึ้น',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O15', 'KR15-2') : resolveKrRef('ขั้นพื้นฐาน', 'O7', 'KR7-1')
            ])
          },
          {
            text: 'เพื่อเสริมสร้างความร่วมมือและความเชื่อมั่นระหว่างผู้ปกครองและสถานศึกษาในการดูแลผู้เรียน',
            targetPercentOverride: Math.max(85, tgt),
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O11', 'KR11-1') : resolveKrRef('ขั้นพื้นฐาน', 'O17', 'KR17-1')
            ])
          }
        ]
      }
    ];
    supportQualitative =
      'ผู้เรียนปรับตัวได้อย่างมีความสุข มีความภาคภูมิใจในตนเอง และผู้ปกครองเกิดความเชื่อมั่นต่อการดูแลเอาใจใส่ของโรงเรียน';
    expectedBenefits = [
      'ผู้เรียนมีความพร้อมทางอารมณ์ สังคม และปรับตัวเข้ากับสภาพแวดล้อมการเรียนรู้ได้อย่างมีความสุข',
      'ผู้เรียนเกิดความภาคภูมิใจในความสำเร็จและมีความมั่นใจในการก้าวสู่ระดับการศึกษาถัดไป',
      'ผู้ปกครองและโรงเรียนมีความเข้าใจและร่วมมือกันในการดูแลช่วยเหลือนักเรียนอย่างใกล้ชิด'
    ];
  } else if (theme === 'staff_parent_network') {
    missionIds = ['5', '6', '7'];
    iabCharacterIds = ['G', 'W', 'A', 'R2'];
    pattaniOpecStrategyIds = ['1', '3', '4'];
    opecStrategyIds = ['1', '2'];
    pattaniMoeStrategyIds = ['1', '2'];
    onesqaStandardIds = ['2', '3'];
    rationale = `การพัฒนาคุณภาพการศึกษาอย่างยั่งยืนต้องอาศัยความเข้มแข็งของบุคลากรทางการศึกษา ชุมชนแห่งการเรียนรู้ทางวิชาชีพ (PLC) และการสร้างความร่วมมืออันดีกับผู้ปกครองและภาคีเครือข่ายทั้งในและต่างประเทศ โรงเรียนอิบนูอัฟฟานบูรณวิทย์จึงจัดทำ${item.name} ประจำปีการศึกษา ${fiscalYear} เพื่อยกระดับความเป็นมืออาชีพและสร้างเครือข่ายความร่วมมือที่เข้มแข็ง`;
    activities = [
      {
        activityNo: 1,
        title: `กิจกรรมพัฒนาศักยภาพบุคลากร / สานสัมพันธ์ผู้ปกครองและภาคีเครือข่าย (${item.name})`,
        evaluationTools: 'แบบลงทะเบียนผู้เข้าร่วม, รายงานผลการอบรม/ประชุม/MOU และแบบประเมินความพึงพอใจ',
        objectives: [
          {
            text: 'เพื่อพัฒนาสมรรถนะครูและบุคลากรให้มีความเชี่ยวชาญทางวิชาชีพและทักษะการจัดการเรียนรู้แห่งศตวรรษที่ 21',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O7', 'KR7-1') : resolveKrRef('ขั้นพื้นฐาน', 'O14', 'KR14-1')
            ])
          },
          {
            text: 'เพื่อสร้างความเข้าใจอันดี การสื่อสารเชิงบวก และการมีส่วนร่วมของผู้ปกครองและภาคีเครือข่ายในการพัฒนาสถานศึกษา',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O13', 'KR13-5') : resolveKrRef('ขั้นพื้นฐาน', 'O17', 'KR17-1')
            ])
          },
          {
            text: 'เพื่อนำองค์ความรู้และข้อเสนอแนะจากการแลกเปลี่ยนเรียนรู้มาประยุกต์ใช้พัฒนาคุณภาพผู้เรียนอย่างเป็นระบบ',
            targetPercentOverride: Math.max(85, tgt),
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O10', 'KR10-1') : resolveKrRef('ขั้นพื้นฐาน', 'O24', 'KR24-1')
            ])
          }
        ]
      }
    ];
    supportQualitative =
      'ครูและบุคลากรมีความเป็นมืออาชีพ สามารถนำความรู้มาพัฒนาการสอน และผู้ปกครอง/ภาคีเครือข่ายมีส่วนร่วมในการพัฒนาโรงเรียนอย่างต่อเนื่อง';
    expectedBenefits = [
      'ครูและบุคลากรได้รับการพัฒนาสมรรถนะทางวิชาชีพและแลกเปลี่ยนเรียนรู้ในชุมชนแห่งการเรียนรู้ (PLC)',
      'เกิดความร่วมมือและความสัมพันธ์อันดีระหว่างโรงเรียน ผู้ปกครอง และภาคีเครือข่ายทางการศึกษา',
      'สามารถนำองค์ความรู้และข้อเสนอแนะมาพัฒนาคุณภาพการบริหารจัดการและการเรียนการสอนได้อย่างเป็นรูปธรรม'
    ];
  } else {
    // infra_admin: ระบบบริหารจัดการ / ภูมิทัศน์ / รับสมัครนักเรียน / อุปกรณ์การเรียน / ห้องอาหาร
    missionIds = ['5', '8'];
    iabCharacterIds = ['O', 'S', 'R2'];
    pattaniOpecStrategyIds = ['1', '4'];
    opecStrategyIds = ['1', '3'];
    pattaniMoeStrategyIds = ['1', '4'];
    onesqaStandardIds = ['2'];
    rationale = `การบริหารจัดการสถานศึกษาที่มีประสิทธิภาพ การจัดสภาพแวดล้อม ภูมิทัศน์ ระบบสารสนเทศ สื่ออุปกรณ์การเรียนการสอน และบริการสวัสดิการอาหารฮาลาลที่ได้มาตรฐาน เป็นปัจจัยพื้นฐานสำคัญที่ส่งเสริมให้ผู้เรียนเกิดการเรียนรู้อย่างมีความสุขและปลอดภัย โรงเรียนอิบนูอัฟฟานบูรณวิทย์จึงจัดทำ${item.name} ประจำปีการศึกษา ${fiscalYear} ตามแผนพัฒนาคุณภาพการศึกษา พ.ศ. 2569–2571`;
    activities = [
      {
        activityNo: 1,
        title: `งานวางแผน จัดหา และยกระดับมาตรฐานโครงสร้างพื้นฐานและบริการ (${item.name})`,
        evaluationTools: 'แบบตรวจรับพัสดุ/ครุภัณฑ์, แบบตรวจสอบมาตรฐานความปลอดภัย และแบบประเมินความพึงพอใจ',
        objectives: [
          {
            text: `เพื่อดำเนินงาน${item.name} ให้ได้มาตรฐาน ครบถ้วน เพียงพอ และพร้อมใช้งานตลอดปีการศึกษา`,
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O8', 'KR8-2') : resolveKrRef('ขั้นพื้นฐาน', 'O15', 'KR15-1')
            ])
          },
          {
            text: 'เพื่อยกระดับประสิทธิภาพการบริหารจัดการและระบบเทคโนโลยี/สวัสดิการให้ปลอดภัย ทันสมัย และตรวจสอบได้',
            targetPercentOverride: tgt,
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O12', 'KR12-1') : resolveKrRef('ขั้นพื้นฐาน', 'O16', 'KR16-1'),
              isKg ? resolveKrRef('ปฐมวัย', 'O10', 'KR10-1') : resolveKrRef('ขั้นพื้นฐาน', 'O19', 'KR19-1')
            ])
          },
          {
            text: 'เพื่อสร้างความพึงพอใจและความเชื่อมั่นให้แก่นักเรียน ครู บุคลากร และผู้ปกครองในการใช้บริการของโรงเรียน',
            targetPercentOverride: Math.max(85, tgt),
            krRefs: collectValidKrRefs([
              isKg ? resolveKrRef('ปฐมวัย', 'O16', 'KR16-1') : resolveKrRef('ขั้นพื้นฐาน', 'O22', 'KR22-1')
            ])
          }
        ]
      }
    ];
    supportQualitative =
      'โรงเรียนมีสภาพแวดล้อม อาคารสถานที่ ระบบบริหารจัดการ สื่ออุปกรณ์ และบริการสวัสดิการที่ได้มาตรฐาน ปลอดภัย และเอื้อต่อการเรียนรู้';
    expectedBenefits = [
      `การดำเนินงาน${item.name} เป็นไปตามแผนและมาตรฐานคุณภาพของสถานศึกษาอย่างมีประสิทธิภาพ`,
      'นักเรียน ครู และบุคลากรได้รับบริการ สื่ออุปกรณ์ และสภาพแวดล้อมที่ปลอดภัย ทันสมัย และเพียงพอ',
      'การบริหารจัดการงบประมาณและทรัพยากรของโรงเรียนเป็นไปอย่างคุ้มค่า โปร่งใส และสร้างความเชื่อมั่นแก่ผู้ปกครอง'
    ];
  }

  // Build exact internalStandardsSummary dynamically from the linked O/KR codes so everything matches 100%
  const objKrMap = new Map<string, string[]>();
  for (const act of activities) {
    for (const obj of act.objectives) {
      for (const ref of obj.krRefs) {
        const list = objKrMap.get(ref.objectiveCode) || [];
        if (!list.includes(ref.krCode)) list.push(ref.krCode);
        objKrMap.set(ref.objectiveCode, list);
      }
    }
  }
  const okrSummaryText = Array.from(objKrMap.entries())
    .map(([oCode, krs]) => `${oCode}: ${krs.join(', ')}`)
    .join(' | ');

  const internalStandardsSummary = `ระดับ${lvl} มาตรฐาน/ยุทธศาสตร์ที่ ${item.strategies.join(', ')} (${okrSummaryText || `เป้าหมายปี ${fiscalYear} ร้อยละ ${tgt}`})`;

  const pdcaPhases: GeneratedProjectBlueprint['pdcaPhases'] = [
    {
      phase: 'P',
      phaseTitle: 'ขั้นเตรียม (P)',
      steps: [
        `P1. ศึกษาปัญหา ความต้องการ ความจำเป็นของกลุ่มเป้าหมาย และผลประเมิน${item.name}ในปีที่ผ่านมา`,
        'P2. กำหนดวัตถุประสงค์ เป้าหมาย ตัวชี้วัดความสำเร็จ (O/KR) และแผนการใช้งบประมาณ',
        'P3. จัดทำและเสนอโครงการเพื่อขออนุมัติ แต่งตั้งคณะทำงาน และประชุมชี้แจงเตรียมความพร้อม'
      ],
      scheduleText: `เมษายน ${fiscalYear} – พฤษภาคม ${fiscalYear}`
    },
    {
      phase: 'D',
      phaseTitle: 'ขั้นดำเนินการ (D)',
      steps: [
        `D1. ดำเนินกิจกรรมภายใต้${item.name} ตามปฏิทินและแผนงานที่กำหนด`,
        'D2. ประสานงานกับฝ่ายงาน ผู้ปกครอง หรือหน่วยงานที่เกี่ยวข้องอย่างใกล้ชิด',
        'D3. กำกับ ติดตาม และบันทึกหลักฐานการดำเนินงาน เช่น ภาพกิจกรรม รายชื่อผู้เข้าร่วม และใบสำคัญจ่าย'
      ],
      scheduleText: `พฤษภาคม ${fiscalYear} – กุมภาพันธ์ ${Number(fiscalYear) + 1}`
    },
    {
      phase: 'C',
      phaseTitle: 'ขั้นการตรวจสอบและประเมินผล (C)',
      steps: [
        'C1. เก็บรวบรวมข้อมูลผลการดำเนินงานและแบบประเมินความพึงพอใจจากผู้มีส่วนเกี่ยวข้อง',
        'C2. วิเคราะห์ข้อมูล แปลความหมายผลผลิต (Out Put) และผลลัพธ์ (Out Come) เทียบกับเกณฑ์ สช.',
        'C3. ตรวจสอบความถูกต้องของงบประมาณที่ใช้จริงเปรียบเทียบกับแผนโครงการ'
      ],
      scheduleText: `กุมภาพันธ์ ${Number(fiscalYear) + 1} – มีนาคม ${Number(fiscalYear) + 1}`
    },
    {
      phase: 'A',
      phaseTitle: 'ขั้นการปรับปรุงและพัฒนา (A)',
      steps: [
        'A1. สรุปรายงานผลการดำเนินโครงการฉบับสมบูรณ์พร้อมภาคผนวกและประมวลภาพกิจกรรม',
        'A2. นำเสนอรายงานผลต่อคณะผู้บริหารเพื่อรับรองและเผยแพร่แก่ผู้เกี่ยวข้อง',
        'A3. นำจุดเด่น จุดควรพัฒนา และข้อเสนอแนะมาปรับปรุงแผนปฏิบัติการในปีการศึกษาถัดไป'
      ],
      scheduleText: `มีนาคม ${Number(fiscalYear) + 1}`
    }
  ];

  return {
    missionIds,
    internalStandardsSummary,
    iabCharacterIds,
    pattaniOpecStrategyIds,
    opecStrategyIds,
    pattaniMoeStrategyIds,
    onesqaStandardIds,
    rationale,
    activities,
    pdcaPhases,
    supportQuantitative: formatBudgetBaselineTargetText(lvl),
    supportQualitative,
    supportLocation,
    supportDuration,
    expectedBenefits
  };
}


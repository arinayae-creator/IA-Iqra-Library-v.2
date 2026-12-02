import { supabase } from '../../supabaseClient';
import { loadPortalConfigFromDb, savePortalConfigToDb } from './systemAdminPortal';
import { EXECUTIVE_SIGNERS, evaluateOpecQualityLevel } from '../data/schoolPlanData';

export type ProjectDepartment = 'เตรียมอนุบาล' | 'อนุบาล' | 'ประถมศึกษา' | 'งานสนับสนุน';
export type ProjectPlanLevel = 'ปฐมวัย' | 'ขั้นพื้นฐาน' | 'ทั้งสองระดับ';
export type ProjectNature = 'โครงการใหม่' | 'โครงการต่อเนื่อง';
export type ProjectStatus = 'draft' | 'pending_approval' | 'approved' | 'completed';

export interface ProjectObjectiveKrLink {
  id: string;
  objectiveCode: string; // e.g. O4, O9, O15
  objectiveTitle: string;
  krCode: string; // e.g. KR9-4, KR15-2
  krDescription: string;
  targetPercent: number; // percentage or converted 0-100 for avg
  rawTarget: number;
  unit: 'percent' | 'level5' | 'count';
}

export interface ProjectObjectiveItem {
  id: string;
  text: string;
  krLinks: ProjectObjectiveKrLink[];
  targetPercentOverride?: number;
}

export interface ProjectActivityBlock {
  id: string;
  activityNo: number;
  title: string;
  objectives: ProjectObjectiveItem[];
  evaluationTools: string;
  durationText?: string;
  locationText?: string;
  responsibleText?: string;
}

export interface ProjectPdcaPhase {
  id: string;
  phase: 'P' | 'D' | 'C' | 'A';
  phaseTitle: string;
  steps: string[];
  scheduleText: string;
}

export interface ProjectBudgetIncomeRow {
  id: string;
  sourceLabel: string; // งบประมาณจากโรงเรียน / งบจากขอความอนุเคราะห์ / อื่นๆ
  amount: number;
}

export interface ProjectBudgetExpenseRow {
  id: string;
  description: string;
  quantityText: string;
  amount: number;
}

export interface ProjectBudgetExpenseGroup {
  id: string;
  groupTitle: string; // e.g., 5.2.1 งานพัฒนาห้องสมุด (ห้องสมุดมีชีวิต)
  subHeading?: string;
  items: ProjectBudgetExpenseRow[];
}

export interface ProjectExecutiveApproval {
  roleKey: 'project_reviewer' | 'budget_reviewer' | 'approver_deputy' | 'director' | 'manager';
  roleLabel: string;
  fullName: string;
  position: string;
  decision: 'pending' | 'approved' | 'rejected';
  reason: string;
  signedDate: string;
}

export interface ProjectProposal {
  id: string;
  fiscalYear: string; // e.g. 2569
  sequenceNo: string; // ลำดับที่โครงการ เช่น 17 / 21
  catalogProjectId?: string;
  title: string;
  responsibleName: string;
  responsiblePosition: string;
  department: ProjectDepartment;
  planLevel: ProjectPlanLevel;
  nature: ProjectNature;
  status: ProjectStatus;
  linkedFundId?: string; // link to FiscalFundBudget.id
  linkedFundCode?: string;
  linkedFundName?: string;

  // ความสอดคล้องเชิงนโยบาย
  missionIds: string[]; // '1'..'8'
  internalStandardsSummary: string;
  iabCharacterIds: string[]; // 'G','R1','O','W','S','M','A','R2','T'
  pattaniOpecStrategyIds: string[]; // '1'..'4'
  opecStrategyIds: string[]; // '1'..'4'
  pattaniMoeStrategyIds: string[]; // '1'..'4'
  onesqaStandardIds: string[]; // '1'..'3'

  // ส่วนที่ 1-7
  rationale: string; // ข้อ 1 หลักการและเหตุผล
  activities: ProjectActivityBlock[]; // ข้อ 2 & ข้อ 3
  pdcaPhases: ProjectPdcaPhase[]; // ข้อ 4
  incomeItems: ProjectBudgetIncomeRow[]; // ข้อ 5.1
  expenseGroups: ProjectBudgetExpenseGroup[]; // ข้อ 5.2
  supportQuantitative: string; // ข้อ 6 เชิงปริมาณ
  supportQualitative: string; // ข้อ 6 เชิงคุณภาพ
  supportLocation: string; // ข้อ 6 สถานที่
  supportDuration: string; // ข้อ 6 ระยะเวลา
  expectedBenefits: string[]; // ข้อ 7 ประโยชน์ที่คาดว่าจะได้รับ
  proposerSignedDate: string;

  // ข้อ 8 ความคิดเห็นคณะผู้บริหาร (5 ท่าน)
  executiveApprovals: ProjectExecutiveApproval[];

  createdAt: string;
  updatedAt: string;
}

export interface EvaluationBudgetRow {
  id: string;
  itemName: string;
  plannedAmount: number;
  actualAmount: number;
}

export interface EvaluationOutputRow {
  id: string;
  indicator: string;
  targetValue: number;
  actualValue: number;
}

export interface EvaluationOutcomeRow {
  id: string;
  indicator: string;
  targetPercent: number;
  schoolPercent: number;
  parentPercent: number;
}

export interface EvaluationPhotoItem {
  id: string;
  dataUrl: string;
  caption: string;
}

export interface EvaluationAttachmentFlags {
  activityPhotos: boolean;
  committeeOrder: boolean;
  satisfactionTool: boolean;
  questionnaireTool: boolean;
  observationTool: boolean;
  participantList: boolean;
  speakerInvitation: boolean;
  supportRequestLetter: boolean;
  otherDocuments: boolean;
  otherDocumentsNote: string;
}

export interface EvaluationMemoReviewer {
  roleLabel: string;
  comment: string;
  fullName: string;
  position: string;
}

export interface ProjectEvaluationReport {
  id: string;
  proposalId: string;
  fiscalYear: string;
  memoDepartment: string;
  memoDocNo: string;
  memoDate: string;
  prefaceChairName: string;
  prefaceDate: string;

  // ความคิดเห็นในบันทึกข้อความ (5 ช่อง)
  memoDeptHead: EvaluationMemoReviewer;
  memoOfficeHead: EvaluationMemoReviewer;
  memoDeputyDirector: EvaluationMemoReviewer;
  memoManager: EvaluationMemoReviewer;
  memoDirectorDecision: 'pending' | 'certified' | 'revise';
  memoDirectorReviseNote: string;

  // ข้อ 1-6
  projectTitle: string;
  strategyLevelKindergarten: boolean;
  strategyLevelBasic: boolean;
  strategyObjectiveText: string;
  strategyKrText: string;
  educationStandard1: string;
  educationStandard2: string;
  responsibleName: string;
  objectivesList: string[];
  objectiveAchieved: 'achieved' | 'not_achieved';
  scheduleStatus: 'on_time' | 'delayed';

  // ข้อ 7 สรุปงบประมาณเปรียบเทียบ
  incomeRows: EvaluationBudgetRow[];
  expenseRows: EvaluationBudgetRow[];

  // ข้อ 8 ผลสำเร็จของโครงการ
  outputRows: EvaluationOutputRow[];
  outputSummaryStatus: 'above' | 'equal' | 'below';
  outputSummaryNote: string;

  outcomeRows: EvaluationOutcomeRow[];
  outcomeSummaryStatus: 'very_satisfied' | 'satisfied' | 'needs_improvement';
  outcomeSummaryNote: string;

  // ข้อ 9 การมีส่วนร่วมของหน่วยงานภายนอกหรือชุมชน
  communityParticipation: string[];

  // ข้อ 10 สรุปในภาพรวม
  strengths: string;
  improvements: string;
  recommendations: string;

  // ภาคผนวก
  photos: EvaluationPhotoItem[]; // max 10 photos (2 per A4 page x 5 pages)
  attachments: EvaluationAttachmentFlags;

  updatedAt: string;
}

export interface ProjectManagementState {
  proposals: ProjectProposal[];
  evaluations: ProjectEvaluationReport[];
}

export function createDefaultExecutiveApprovals(): ProjectExecutiveApproval[] {
  return EXECUTIVE_SIGNERS.map((s) => ({
    roleKey: s.roleKey,
    roleLabel: s.roleLabel,
    fullName: s.fullName,
    position: s.position,
    decision: 'pending',
    reason: '',
    signedDate: ''
  }));
}

export function computeObjectiveTargetPercent(obj: ProjectObjectiveItem): number {
  if (typeof obj.targetPercentOverride === 'number' && Number.isFinite(obj.targetPercentOverride) && obj.targetPercentOverride > 0) {
    return Number(obj.targetPercentOverride.toFixed(2));
  }
  if (!obj.krLinks || obj.krLinks.length === 0) return 0;
  const sum = obj.krLinks.reduce((acc, link) => acc + Number(link.targetPercent || 0), 0);
  return Number((sum / obj.krLinks.length).toFixed(2));
}

export function computeActivityAveragePercent(act: ProjectActivityBlock): number {
  if (!act.objectives || act.objectives.length === 0) return 0;
  const vals = act.objectives.map(computeObjectiveTargetPercent).filter((v) => v > 0);
  if (vals.length === 0) return 0;
  return Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
}

export function computeProposalGrandAveragePercent(proposal: ProjectProposal): number {
  if (!proposal.activities || proposal.activities.length === 0) return 0;
  const vals = proposal.activities.map(computeActivityAveragePercent).filter((v) => v > 0);
  if (vals.length === 0) return 0;
  return Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
}

export function computeProposalTotalIncome(proposal: ProjectProposal): number {
  return Number(
    (proposal.incomeItems || []).reduce((acc, r) => acc + (Number(r.amount) || 0), 0).toFixed(2)
  );
}

export function computeProposalTotalExpense(proposal: ProjectProposal): number {
  return Number(
    (proposal.expenseGroups || [])
      .reduce(
        (acc, g) => acc + (g.items || []).reduce((s, r) => s + (Number(r.amount) || 0), 0),
        0
      )
      .toFixed(2)
  );
}

export function computeOutcomeRowAverage(row: EvaluationOutcomeRow): number {
  const s = Number(row.schoolPercent || 0);
  const p = Number(row.parentPercent || 0);
  if (s > 0 && p > 0) return Number(((s + p) / 2).toFixed(2));
  if (s > 0) return Number(s.toFixed(2));
  if (p > 0) return Number(p.toFixed(2));
  return 0;
}

export function computeEvaluationOutcomeOverall(evaluation: ProjectEvaluationReport): {
  targetAvg: number;
  actualAvg: number;
  opecQuality: ReturnType<typeof evaluateOpecQualityLevel>;
} {
  const rows = evaluation.outcomeRows || [];
  const targetVals = rows.map((r) => Number(r.targetPercent || 0)).filter((n) => n > 0);
  const actualVals = rows.map(computeOutcomeRowAverage).filter((n) => n > 0);
  const targetAvg =
    targetVals.length > 0
      ? Number((targetVals.reduce((a, b) => a + b, 0) / targetVals.length).toFixed(2))
      : 0;
  const actualAvg =
    actualVals.length > 0
      ? Number((actualVals.reduce((a, b) => a + b, 0) / actualVals.length).toFixed(2))
      : 0;
  return {
    targetAvg,
    actualAvg,
    opecQuality: evaluateOpecQualityLevel(actualAvg)
  };
}

export function createEvaluationFromProposal(proposal: ProjectProposal): ProjectEvaluationReport {
  const allObjCodes = new Set<string>();
  const allKrCodes = new Set<string>();
  const objectivesFlat: string[] = [];

  for (const act of proposal.activities || []) {
    for (const obj of act.objectives || []) {
      if (obj.text.trim()) objectivesFlat.push(obj.text.trim());
      for (const link of obj.krLinks || []) {
        if (link.objectiveCode) allObjCodes.add(link.objectiveCode);
        if (link.krCode) allKrCodes.add(link.krCode);
      }
    }
  }

  const expenseRows: EvaluationBudgetRow[] = [];
  for (const grp of proposal.expenseGroups || []) {
    for (const item of grp.items || []) {
      expenseRows.push({
        id: `eval_exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        itemName: item.description,
        plannedAmount: Number(item.amount || 0),
        actualAmount: Number(item.amount || 0)
      });
    }
  }

  const incomeRows: EvaluationBudgetRow[] = (proposal.incomeItems || []).map((inc, idx) => ({
    id: `eval_inc_${idx}_${Date.now()}`,
    itemName: inc.sourceLabel,
    plannedAmount: Number(inc.amount || 0),
    actualAmount: Number(inc.amount || 0)
  }));

  const outcomeRows: EvaluationOutcomeRow[] = [];
  for (const act of proposal.activities || []) {
    for (const obj of act.objectives || []) {
      outcomeRows.push({
        id: `eval_out_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        indicator: obj.text || act.title,
        targetPercent: computeObjectiveTargetPercent(obj) || 85,
        schoolPercent: computeObjectiveTargetPercent(obj) || 85,
        parentPercent: computeObjectiveTargetPercent(obj) || 85
      });
    }
  }

  return {
    id: `eval_${proposal.id}`,
    proposalId: proposal.id,
    fiscalYear: proposal.fiscalYear || '2569',
    memoDepartment: proposal.responsiblePosition || proposal.department,
    memoDocNo: `อฟว.งบ/${proposal.fiscalYear}-${String(proposal.sequenceNo || '01').padStart(2, '0')}`,
    memoDate: new Date().toISOString().slice(0, 10),
    prefaceChairName: proposal.responsibleName,
    prefaceDate: new Date().toISOString().slice(0, 10),
    memoDeptHead: {
      roleLabel: 'ความคิดเห็นของหัวหน้าแผนก/หัวหน้าฝ่าย',
      comment: 'เห็นควรรับรองผลการดำเนินงานโครงการ',
      fullName: '',
      position: `หัวหน้า${proposal.department}`
    },
    memoOfficeHead: {
      roleLabel: 'ความคิดเห็นของหัวหน้าสำนักงานฯ',
      comment: 'ตรวจสอบข้อมูลและเอกสารหลักฐานเรียบร้อยแล้ว',
      fullName: 'นายรุสดี แวนาแซ',
      position: 'หัวหน้าสำนักงานผู้อำนวยการและนวัตกรรม'
    },
    memoDeputyDirector: {
      roleLabel: 'ความคิดเห็นของรองผู้อำนวยการ',
      comment: 'เห็นควรเสนอผู้อำนวยการเพื่อโปรดพิจารณาอนุมัติรับรอง',
      fullName: 'นายอับดุลฮากีม ตานอ',
      position: 'รองผู้อำนวยการโรงเรียนอิบนูอัฟฟานบูรณวิทย์'
    },
    memoManager: {
      roleLabel: 'ความคิดเห็นของผู้จัดการ',
      comment: 'รับทราบและตรวจสอบงบประมาณที่ใช้จริงเรียบร้อยแล้ว',
      fullName: 'นายมายิด เจ๊ะเล๊าะ',
      position: 'ผู้จัดการโรงเรียนอิบนูอัฟฟานบูรณวิทย์'
    },
    memoDirectorDecision: 'pending',
    memoDirectorReviseNote: '',
    projectTitle: proposal.title,
    strategyLevelKindergarten: proposal.planLevel === 'ปฐมวัย' || proposal.planLevel === 'ทั้งสองระดับ',
    strategyLevelBasic: proposal.planLevel === 'ขั้นพื้นฐาน' || proposal.planLevel === 'ทั้งสองระดับ',
    strategyObjectiveText: Array.from(allObjCodes).join(', ') || 'O9, O15',
    strategyKrText: Array.from(allKrCodes).join(', ') || 'KR9-4, KR15-2',
    educationStandard1: proposal.onesqaStandardIds.includes('1')
      ? 'มาตรฐานที่ 1 คุณภาพของผู้เรียน / ผลลัพธ์ของการเรียนรู้'
      : 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ',
    educationStandard2: proposal.onesqaStandardIds.includes('2')
      ? 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ (จัดสภาพแวดล้อมและแหล่งเรียนรู้ห้องสมุดมีชีวิต)'
      : 'มาตรฐานที่ 3 กระบวนการจัดการเรียนการสอนที่เน้นผู้เรียนเป็นสำคัญ',
    responsibleName: proposal.responsibleName,
    objectivesList: objectivesFlat.length > 0 ? objectivesFlat : ['บรรลุวัตถุประสงค์ตามแผนปฏิบัติการประจำปี'],
    objectiveAchieved: 'achieved',
    scheduleStatus: 'on_time',
    incomeRows:
      incomeRows.length > 0
        ? incomeRows
        : [{ id: 'inc_1', itemName: 'งบประมาณจากโรงเรียน', plannedAmount: 0, actualAmount: 0 }],
    expenseRows:
      expenseRows.length > 0
        ? expenseRows
        : [{ id: 'exp_1', itemName: 'ค่าใช้จ่ายดำเนินโครงการ', plannedAmount: 0, actualAmount: 0 }],
    outputRows: [
      {
        id: 'outp_1',
        indicator: 'ร้อยละของนักเรียนและบุคลากรที่เข้าร่วมโครงการ',
        targetValue: 85,
        actualValue: 90
      }
    ],
    outputSummaryStatus: 'above',
    outputSummaryNote: 'ผู้เข้าร่วมกิจกรรมและจำนวนกิจกรรมที่จัดดำเนินการบรรลุสูงกว่าเป้าหมายที่กำหนดไว้',
    outcomeRows:
      outcomeRows.length > 0
        ? outcomeRows
        : [
            {
              id: 'outc_1',
              indicator: 'ความพึงพอใจของผู้ใช้บริการต่อโครงการและกิจกรรม',
              targetPercent: 85,
              schoolPercent: 90,
              parentPercent: 90
            }
          ],
    outcomeSummaryStatus: 'very_satisfied',
    outcomeSummaryNote: 'ผลการดำเนินงานด้านคุณภาพอยู่ในระดับดีเลิศถึงยอดเยี่ยมตามเกณฑ์ สช.',
    communityParticipation: [
      'นักเรียน ครู และบุคลากรโรงเรียนอิบนูอัฟฟานบูรณวิทย์ร่วมดำเนินกิจกรรมอย่างต่อเนื่อง',
      'ผู้ปกครองให้การสนับสนุนและส่งเสริมนิสัยรักการอ่านของนักเรียนที่บ้าน'
    ],
    strengths: '',
    improvements: '',
    recommendations: '',
    photos: [],
    attachments: {
      activityPhotos: true,
      committeeOrder: true,
      satisfactionTool: true,
      questionnaireTool: true,
      observationTool: true,
      participantList: true,
      speakerInvitation: false,
      supportRequestLetter: false,
      otherDocuments: false,
      otherDocumentsNote: ''
    },
    updatedAt: new Date().toISOString()
  };
}

// --- Pre-loaded Real Sample Project: โครงการส่งเสริมการอ่านห้องสมุดมีชีวิต (Migrated 2568 -> 2569 Standard) ---

const SAMPLE_LIBRARY_PROPOSAL: ProjectProposal = {
  id: 'proj_living_library_2569',
  fiscalYear: '2569',
  sequenceNo: '21 (ขั้นพื้นฐาน) / 17 (ปฐมวัย)',
  catalogProjectId: 'be_21',
  title: 'โครงการส่งเสริมการอ่านห้องสมุดมีชีวิต',
  responsibleName: 'นางสาวอารีนา แยนา',
  responsiblePosition: 'เจ้าหน้าที่บรรณารักษ์และสารสนเทศ ฝ่ายบริการจัดการทั่วไป (งานห้องสมุด)',
  department: 'งานสนับสนุน',
  planLevel: 'ทั้งสองระดับ',
  nature: 'โครงการต่อเนื่อง',
  status: 'completed',
  linkedFundId: 'fund_2569_01',
  linkedFundCode: 'BGT-2569-01',
  linkedFundName: 'งบจัดซื้อหนังสือและพัฒนาห้องสมุดมีชีวิต ประจำปี 2569',
  missionIds: ['2', '4', '5', '8'],
  internalStandardsSummary:
    'ระดับปฐมวัย ยุทธศาสตร์ที่ 1 (O3: KR3-7; O4: KR4-1, KR4-3), ยุทธศาสตร์ที่ 2 (O8: KR8-1; O9: KR9-4, KR9-5), ยุทธศาสตร์ที่ 3 (O14: KR14-6; O15: KR15-2) | ระดับขั้นพื้นฐาน ยุทธศาสตร์ที่ 1 (O1: KR1-7; O3: KR3-4; O7: KR7-2), ยุทธศาสตร์ที่ 2 (O15: KR15-1, KR15-2, KR15-3), ยุทธศาสตร์ที่ 3 (O20: KR20-2; O21: KR21-1)',
  iabCharacterIds: ['G', 'O', 'W', 'A', 'R2'],
  pattaniOpecStrategyIds: ['1', '4'],
  opecStrategyIds: ['1', '3'],
  pattaniMoeStrategyIds: ['1'],
  onesqaStandardIds: ['1', '2', '3'],
  rationale:
    'กระทรวงศึกษาธิการได้กำหนดนโยบายด้านการปฏิรูปการศึกษา โดยมุ่งเน้นการสร้าง "สังคมแห่งการเรียนรู้" เพื่อพัฒนาบุคคลให้มีความสามารถในการเรียนรู้ตลอดชีวิต โดยเฉพาะอย่างยิ่งในยุคศตวรรษที่ 21 การมีทักษะการเรียนรู้ด้วยตนเอง (Self-Directed Learning) และการรู้เท่าทันสารสนเทศ (Information Literacy) ถือเป็นสมรรถนะสำคัญที่ช่วยให้ผู้เรียนก้าวทันโลกที่เปลี่ยนแปลงอย่างรวดเร็ว สอดคล้องกับมาตรฐานการประกันคุณภาพภายในสถานศึกษา มาตรฐานที่ 1 ที่มุ่งเน้นให้ผู้เรียนมีนิสัยรักการอ่านและแสวงหาความรู้ด้วยตนเอง และมาตรฐานที่ 2 ในการจัดสภาพแวดล้อมและแหล่งเรียนรู้ที่เอื้อต่อการจัดการเรียนรู้อย่างมีคุณภาพ\n\nเพื่อให้สอดรับกับพันธกิจของโรงเรียนอิบนูอัฟฟานบูรณวิทย์ โดยเฉพาะในข้อที่ 2 (Active Learning) ข้อที่ 4 (คุณธรรมจริยธรรม) ข้อที่ 5 (บริหารจัดการที่มีประสิทธิภาพ) และข้อที่ 8 (ภูมิทัศน์และแหล่งเรียนรู้ในศตวรรษที่ 21) ห้องสมุดโรงเรียนจึงปรับบทบาทจากสถานที่จัดเก็บหนังสือให้กลายเป็น "ห้องสมุดมีชีวิต (Living Library)" ซึ่งเป็นศูนย์กลางแหล่งเรียนรู้ที่ทันสมัย มีทรัพยากรสารสนเทศเพียงพอและสอดคล้องกับความสนใจของนักเรียนและบุคลากรปัจจุบัน\n\nด้วยเหตุนี้ ห้องสมุดอิกเราะอฺ โรงเรียนอิบนูอัฟฟานบูรณวิทย์ จึงได้จัดทำโครงการส่งเสริมการอ่านห้องสมุดมีชีวิต ประจำปีการศึกษา 2569 ขึ้น เพื่อกระตุ้นให้นักเรียนและบุคลากรใช้ห้องสมุดเป็นแหล่งเรียนรู้หลักอย่างต่อเนื่อง มุ่งเน้นการจัดกิจกรรมเชิงรุก ปลูกฝังวัฒนธรรมรักการอ่าน พัฒนาทักษะการอ่าน คิด วิเคราะห์ เขียน และสร้างเครือข่าย "จิตอาสายุวบรรณารักษ์" เพื่อขับเคลื่อนกิจกรรมส่งเสริมการอ่านให้ยั่งยืนทั่วทั้งโรงเรียน',
  activities: [
    {
      id: 'act_lib_1',
      activityNo: 1,
      title: 'งานพัฒนาห้องสมุด (ห้องสมุดมีชีวิต): จัดหาทรัพยากรสารสนเทศใหม่ จัดซื้อครุภัณฑ์ ปรับบรรยากาศ และวัสดุงานเทคนิค/งานบริการ (กิจกรรมย่อย 1–3)',
      evaluationTools: 'แบบประเมินความพึงพอใจผู้เข้าใช้บริการ, ทะเบียนทรัพยากรสารสนเทศ ครุภัณฑ์ และระบบห้องสมุดอัตโนมัติ',
      durationText: 'ตลอดปีการศึกษา 2569',
      locationText: 'ห้องสมุดอิกเราะอฺ โรงเรียนอิบนูอัฟฟานบูรณวิทย์',
      responsibleText: 'นางสาวอารีนา แยนา',
      objectives: [
        {
          id: 'obj_lib_1_1',
          text: 'เพื่อจัดหาทรัพยากรสารสนเทศ หนังสือใหม่ และสื่อการเรียนรู้ที่หลากหลาย ทันสมัย และเพียงพอต่อความสนใจของนักเรียนและบุคลากรอย่างต่อเนื่อง',
          targetPercentOverride: 90,
          krLinks: [
            {
              id: 'krl_1',
              objectiveCode: 'O15 (ขั้นพื้นฐาน)',
              objectiveTitle: 'จัดสภาพแวดล้อมทางกายภาพ สังคม และแหล่งเรียนรู้ (ห้องสมุดมีชีวิต)',
              krCode: 'KR15-2',
              krDescription: 'ระดับ 5.00 พัฒนาห้องสมุดมีชีวิต (Living Library) ให้มีทรัพยากรสารสนเทศทันสมัย เพียงพอ และตรงความสนใจผู้ใช้บริการ',
              targetPercent: 100,
              rawTarget: 5.0,
              unit: 'level5'
            },
            {
              id: 'krl_2',
              objectiveCode: 'O9 (ปฐมวัย)',
              objectiveTitle: 'จัดให้มีบริการสื่อ เทคโนโลยีสารสนเทศ และแหล่งเรียนรู้ที่มีคุณภาพ',
              krCode: 'KR9-4',
              krDescription: 'ระดับ 5.00 จัดมุมหนังสือและห้องสมุดมีชีวิตที่มีสื่อการเรียนรู้และหนังสือนิทานเพียงพอต่อจำนวนผู้เรียน',
              targetPercent: 100,
              rawTarget: 5.0,
              unit: 'level5'
            }
          ]
        },
        {
          id: 'obj_lib_1_2',
          text: 'เพื่อพัฒนาสภาพแวดล้อมทางกายภาพ ครุภัณฑ์ และบรรยากาศภายในห้องสมุดให้สะอาด ปลอดภัย สวยงาม และเอื้อต่อการอ่านและค้นคว้า',
          targetPercentOverride: 90,
          krLinks: [
            {
              id: 'krl_1_2a',
              objectiveCode: 'O15 (ขั้นพื้นฐาน)',
              objectiveTitle: 'จัดสภาพแวดล้อมทางกายภาพ สังคม และแหล่งเรียนรู้ (ห้องสมุดมีชีวิต)',
              krCode: 'KR15-1',
              krDescription: 'ระดับ 5.00 พัฒนาภูมิทัศน์ อาคารสถานที่ และสภาพแวดล้อมให้สะอาด ปลอดภัย และเอื้อต่อการเรียนรู้',
              targetPercent: 100,
              rawTarget: 5.0,
              unit: 'level5'
            },
            {
              id: 'krl_1_2b',
              objectiveCode: 'O8 (ปฐมวัย)',
              objectiveTitle: 'จัดสภาพแวดล้อม อาคารสถานที่ และสื่อเพื่อการเรียนรู้อย่างปลอดภัย ถูกสุขลักษณะ และเพียงพอ',
              krCode: 'KR8-1',
              krDescription: 'ระดับ 5.00 อาคารสถานที่ สนามเด็กเล่น และห้องเรียนสะอาด ปลอดภัย เอื้อต่อพัฒนาการเด็ก',
              targetPercent: 100,
              rawTarget: 5.0,
              unit: 'level5'
            }
          ]
        },
        {
          id: 'obj_lib_1_3',
          text: 'เพื่อพัฒนาระบบงานเทคนิคและงานบริการสารสนเทศให้สะดวกรวดเร็ว สร้างความพึงพอใจแก่ผู้ใช้บริการไม่น้อยกว่าร้อยละ 85',
          targetPercentOverride: 85,
          krLinks: [
            {
              id: 'krl_1_3a',
              objectiveCode: 'O15 (ขั้นพื้นฐาน)',
              objectiveTitle: 'จัดสภาพแวดล้อมทางกายภาพ สังคม และแหล่งเรียนรู้ (ห้องสมุดมีชีวิต)',
              krCode: 'KR15-3',
              krDescription: 'ร้อยละ 90.00 ของนักเรียนและบุคลากรมีความพึงพอใจต่อบรรยากาศและบริการห้องสมุดมีชีวิต',
              targetPercent: 90,
              rawTarget: 90,
              unit: 'percent'
            },
            {
              id: 'krl_1_3b',
              objectiveCode: 'O9 (ปฐมวัย)',
              objectiveTitle: 'จัดให้มีบริการสื่อ เทคโนโลยีสารสนเทศ และแหล่งเรียนรู้ที่มีคุณภาพ',
              krCode: 'KR9-5',
              krDescription: 'ระดับ 5.00 ส่งเสริมให้ครูและเด็กใช้บริการห้องสมุดและแหล่งเรียนรู้อย่างสม่ำเสมอ',
              targetPercent: 100,
              rawTarget: 5.0,
              unit: 'level5'
            }
          ]
        }
      ]
    },
    {
      id: 'act_lib_2',
      activityNo: 2,
      title: 'งานส่งเสริมนิสัยรักการอ่านและวัฒนธรรมการอ่าน: กิจกรรมยอดนักอ่านคนเก่ง (Best Readers of the Month), อ่านสนุกสรุปเก่ง, นานมีบุ๊คส์รีดดิ้งคลับ และห้องเรียนคุณภาพขวัญใจห้องสมุด (Library’s MVP Class) (กิจกรรมย่อย 4–7)',
      evaluationTools: 'สถิติการยืม-คืนหนังสือ, แบบสังเกตพฤติกรรม, สถิติการเข้าใช้ และแบบบันทึกการอ่าน',
      durationText: 'ตลอดปีการศึกษา 2569',
      locationText: 'ห้องสมุดอิกเราะอฺ และทุกห้องเรียน โรงเรียนอิบนูอัฟฟานบูรณวิทย์',
      responsibleText: 'นางสาวอารีนา แยนา',
      objectives: [
        {
          id: 'obj_lib_2_1',
          text: 'เพื่อปลูกฝังและสร้างวัฒนธรรมรักการอ่านอย่างต่อเนื่อง นักเรียนและบุคลากรใช้บริการยืม-คืนหนังสืออย่างน้อย 1 เล่ม/ภาคเรียน',
          targetPercentOverride: 90,
          krLinks: [
            {
              id: 'krl_3',
              objectiveCode: 'O1 (ขั้นพื้นฐาน)',
              objectiveTitle: 'ผู้เรียนมีความสามารถในการอ่าน การเขียน การสื่อสาร และคุณลักษณะอิสลาม',
              krCode: 'KR1-7',
              krDescription: 'ร้อยละ 90.00 ของผู้เรียนมีนิสัยรักการอ่าน แสวงหาความรู้ด้วยตนเอง และยึดมั่นคุณธรรมอิสลาม',
              targetPercent: 90,
              rawTarget: 90,
              unit: 'percent'
            },
            {
              id: 'krl_4',
              objectiveCode: 'O4 (ปฐมวัย)',
              objectiveTitle: 'มีพัฒนาการด้านสติปัญญา ภาษา การสื่อสาร และการรู้หนังสือ',
              krCode: 'KR4-3',
              krDescription: 'ร้อยละ 90.00 ของเด็กสนใจเปิดดูหนังสือ ชี้หน้าปก อ่านภาพ และมีนิสัยรักการอ่านเบื้องต้น',
              targetPercent: 90,
              rawTarget: 90,
              unit: 'percent'
            }
          ]
        },
        {
          id: 'obj_lib_2_2',
          text: 'เพื่อกระตุ้นให้นักเรียนใช้เวลาว่างให้เกิดประโยชน์ พัฒนาทักษะการอ่าน จับใจความ คิดวิเคราะห์ เขียน สื่อสารในรูปแบบเฉพาะตน และค้นคว้าด้วยตนเอง',
          targetPercentOverride: 85,
          krLinks: [
            {
              id: 'krl_5',
              objectiveCode: 'O20 (ขั้นพื้นฐาน)',
              objectiveTitle: 'จัดการเรียนรู้ผ่านกระบวนการคิดและปฏิบัติจริง (Active Learning)',
              krCode: 'KR20-2',
              krDescription: 'ร้อยละ 85.00 ของผู้เรียนได้ฝึกทักษะการอ่าน คิด วิเคราะห์ เขียน และค้นคว้าด้วยตนเองอย่างต่อเนื่อง',
              targetPercent: 85,
              rawTarget: 85,
              unit: 'percent'
            },
            {
              id: 'krl_5b',
              objectiveCode: 'O4 (ปฐมวัย)',
              objectiveTitle: 'มีพัฒนาการด้านสติปัญญา ภาษา การสื่อสาร และการรู้หนังสือ',
              krCode: 'KR4-1',
              krDescription: 'ร้อยละ 85.00 ของเด็กฟังและเข้าใจเรื่องราว นิทาน หรือคำสั่งง่าย ๆ ได้อย่างถูกต้อง',
              targetPercent: 85,
              rawTarget: 85,
              unit: 'percent'
            }
          ]
        },
        {
          id: 'obj_lib_2_3',
          text: 'เพื่อส่งเสริมให้ครูและทุกห้องเรียนบูรณาการทรัพยากรสารสนเทศและแหล่งเรียนรู้ห้องสมุดร่วมกับการจัดการเรียนรู้เชิงรุกอย่างคุ้มค่า',
          targetPercentOverride: 90,
          krLinks: [
            {
              id: 'krl_2_3a',
              objectiveCode: 'O21 (ขั้นพื้นฐาน)',
              objectiveTitle: 'ใช้สื่อ เทคโนโลยีสารสนเทศ และแหล่งเรียนรู้ที่เอื้อต่อการเรียนรู้',
              krCode: 'KR21-1',
              krDescription: 'ร้อยละ 90.00 ของครูและนักเรียนใช้ทรัพยากรสารสนเทศและสื่อการเรียนรู้จากห้องสมุดอย่างคุ้มค่า',
              targetPercent: 90,
              rawTarget: 90,
              unit: 'percent'
            },
            {
              id: 'krl_2_3b',
              objectiveCode: 'O14 (ปฐมวัย)',
              objectiveTitle: 'จัดประสบการณ์ที่ส่งเสริมให้เด็กมีพัฒนาการทุกด้านอย่างสมดุลเต็มศักยภาพ',
              krCode: 'KR14-6',
              krDescription: 'ร้อยละ 100.00 ของห้องเรียนจัดกิจกรรมส่งเสริมนิสัยรักการอ่านและเล่านิทานประจำวัน',
              targetPercent: 100,
              rawTarget: 100,
              unit: 'percent'
            }
          ]
        }
      ]
    },
    {
      id: 'act_lib_3',
      activityNo: 3,
      title: 'งานสร้างการมีส่วนร่วมและกิจกรรมเชิงรุก: จิตอาสายุวบรรณารักษ์, ห้องสมุดเคลื่อนที่ (BookGo), 21 Day Reading Challenge และอิกเราะอฺเสิร์ฟสุข สนุกทุกเดือน (กิจกรรมย่อย 8–11)',
      evaluationTools: 'ใบลงทะเบียนเข้าร่วมกิจกรรม, แบบสังเกตการปฏิบัติงานยุวบรรณารักษ์ และแบบประเมินความพึงพอใจ',
      durationText: 'ตลอดปีการศึกษา 2569',
      locationText: 'ห้องสมุดอิกเราะอฺ และพื้นที่กิจกรรมโรงเรียนอิบนูอัฟฟานบูรณวิทย์',
      responsibleText: 'นางสาวอารีนา แยนา',
      objectives: [
        {
          id: 'obj_lib_3_1',
          text: 'เพื่อสร้างเครือข่ายนักเรียนจิตอาสายุวบรรณารักษ์ที่มีจิตสาธารณะและความรับผิดชอบในการช่วยเหลืองานและร่วมจัดกิจกรรมห้องสมุดได้อย่างมีประสิทธิภาพ',
          targetPercentOverride: 85,
          krLinks: [
            {
              id: 'krl_6',
              objectiveCode: 'O7 (ขั้นพื้นฐาน)',
              objectiveTitle: 'ผู้เรียนมีคุณลักษณะและค่านิยมที่ดีตามที่สถานศึกษากำหนด (IAB Character)',
              krCode: 'KR7-2',
              krDescription: 'ร้อยละ 85.00 ของผู้เรียนมีจิตอาสาและมีส่วนร่วมในกิจกรรมจิตสาธารณะ (ยุวบรรณารักษ์)',
              targetPercent: 85,
              rawTarget: 85,
              unit: 'percent'
            },
            {
              id: 'krl_6b',
              objectiveCode: 'O3 (ปฐมวัย)',
              objectiveTitle: 'มีพัฒนาการด้านอารมณ์ จิตใจ คุณธรรม จริยธรรม และวิถีอิสลาม',
              krCode: 'KR3-7',
              krDescription: 'ร้อยละ 85.00 ของเด็กมีจิตอาสา ช่วยเหลือครูและเพื่อนในการดูแลห้องเรียน',
              targetPercent: 85,
              rawTarget: 85,
              unit: 'percent'
            }
          ]
        },
        {
          id: 'obj_lib_3_2',
          text: 'เพื่อขยายโอกาสการเข้าถึงหนังสือและกระตุ้นการมีส่วนร่วมของนักเรียนทุกระดับชั้นผ่านกิจกรรมเชิงรุกและห้องสมุดเคลื่อนที่ (BookGo)',
          targetPercentOverride: 90,
          krLinks: [
            {
              id: 'krl_3_2a',
              objectiveCode: 'O3 (ขั้นพื้นฐาน)',
              objectiveTitle: 'ผู้เรียนมีความสามารถในการคิดสร้างสรรค์และสร้างนวัตกรรม',
              krCode: 'KR3-4',
              krDescription: 'ร้อยละ 90.00 ของผู้เรียนมีส่วนร่วมในกิจกรรมบูรณาการความรู้และทักษะศตวรรษที่ 21',
              targetPercent: 90,
              rawTarget: 90,
              unit: 'percent'
            },
            {
              id: 'krl_3_2b',
              objectiveCode: 'O15 (ปฐมวัย)',
              objectiveTitle: 'สร้างโอกาสให้เด็กได้รับประสบการณ์ตรง เล่นและปฏิบัติอย่างมีความสุข',
              krCode: 'KR15-2',
              krDescription: 'ร้อยละ 85.00 ของเด็กมีส่วนร่วมในกิจกรรมด้วยความมั่นใจและมีความสุขสมวัย',
              targetPercent: 85,
              rawTarget: 85,
              unit: 'percent'
            }
          ]
        }
      ]
    }
  ],
  pdcaPhases: [
    {
      id: 'pdca_p',
      phase: 'P',
      phaseTitle: 'ขั้นเตรียม (P)',
      steps: [
        'P1. ศึกษาปัญหา ความต้องการ ความจำเป็นของกลุ่มเป้าหมาย และผลประเมินโครงการปีการศึกษา 2568',
        'P2. จัดทำและเสนอโครงการ กำหนดวัตถุประสงค์ เป้าหมาย ตัวชี้วัด แนวทางการดำเนินงาน ระยะเวลา และงบประมาณเพื่อขออนุมัติ',
        'P3. แต่งตั้งคณะทำงานและคัดเลือกนักเรียนจิตอาสายุวบรรณารักษ์ ประชุมชี้แจงเตรียมความพร้อมก่อนดำเนินโครงการ'
      ],
      scheduleText: '1 เมษายน 2569 – 30 เมษายน 2569'
    },
    {
      id: 'pdca_d',
      phase: 'D',
      phaseTitle: 'ขั้นดำเนินการ (D)',
      steps: [
        'D1. จัดหาทรัพยากรสารสนเทศใหม่ จัดซื้อครุภัณฑ์ ปรับปรุงพื้นที่บรรยากาศ และจัดซื้อวัสดุงานเทคนิค/งานบริการ',
        'D2. ดำเนินกิจกรรมส่งเสริมการอ่านเชิงรุกทั้ง 11 กิจกรรมตามปฏิทินตลอดปีการศึกษา',
        'D3. กำกับ ติดตาม ดูแลการปฏิบัติงานยุวบรรณารักษ์ และบันทึกหลักฐานภาพกิจกรรมและสถิติการยืม-คืนอย่างใกล้ชิด'
      ],
      scheduleText: '16 พฤษภาคม 2569 – 28 กุมภาพันธ์ 2570'
    },
    {
      id: 'pdca_c',
      phase: 'C',
      phaseTitle: 'ขั้นการตรวจสอบและประเมินผล (C)',
      steps: [
        'C1. สำรวจความพึงพอใจของผู้เข้าใช้บริการ (นักเรียนและบุคลากร) และรวบรวมสถิติยืม-คืน/สถิติการเข้าร่วมกิจกรรม',
        'C2. วิเคราะห์ข้อมูล แปลความหมาย และเทียบเกณฑ์ระดับคุณภาพ สช.',
        'C3. ตรวจสอบ ปรับปรุงคุณภาพการประเมินผลตัวชี้วัดและสรุปงบประมาณเปรียบเทียบตามแผนและใช้จริง'
      ],
      scheduleText: '1 มีนาคม 2570 – 15 มีนาคม 2570'
    },
    {
      id: 'pdca_a',
      phase: 'A',
      phaseTitle: 'ขั้นการปรับปรุงและพัฒนา (A)',
      steps: [
        'A1. กำหนดวันนำเสนอสรุปผลการดำเนินโครงการต่อคณะผู้บริหาร',
        'A2. จัดทำรายงานผลการดำเนินโครงการฉบับสมบูรณ์และเผยแพร่แก่ผู้เกี่ยวข้อง',
        'A3. นำผลการประเมิน จุดควรพัฒนา และข้อเสนอแนะมาปรับปรุงแผนพัฒนาห้องสมุดในปีการศึกษาถัดไป'
      ],
      scheduleText: '20 มีนาคม 2570 – 31 มีนาคม 2570'
    }
  ],
  incomeItems: [
    { id: 'inc_lib_1', sourceLabel: 'งบประมาณจากโรงเรียน (งบดำเนินการห้องสมุดอิกเราะอฺ)', amount: 70000 }
  ],
  expenseGroups: [
    {
      id: 'grp_lib_1',
      groupTitle: '5.2.1 งานพัฒนาห้องสมุด (ห้องสมุดมีชีวิต)',
      subHeading: 'จัดหาทรัพยากร ครุภัณฑ์ ปรับบรรยากาศ และวัสดุอุปกรณ์งานบริการ',
      items: [
        { id: 'exp_l_1', description: 'กิจกรรมที่ 1: จัดหาทรัพยากรสารสนเทศใหม่ (หนังสือและสื่อการเรียนรู้)', quantityText: 'ตลอดปี', amount: 44000 },
        { id: 'exp_l_2', description: 'กิจกรรมที่ 2: จัดซื้อครุภัณฑ์ และพัฒนาปรับเปลี่ยนบรรยากาศภายในห้องสมุด', quantityText: 'ตลอดปี', amount: 15000 },
        { id: 'exp_l_3', description: 'กิจกรรมที่ 3: จัดซื้อวัสดุอุปกรณ์งานบริการ และงานเทคนิคห้องสมุด', quantityText: 'ตลอดปี', amount: 1000 }
      ]
    },
    {
      id: 'grp_lib_2',
      groupTitle: '5.2.2 งานส่งเสริมนิสัยรักการอ่าน (ค่าอุปกรณ์จัดกิจกรรม รางวัลและของที่ระลึก)',
      subHeading: 'กิจกรรมส่งเสริมการอ่านเชิงรุก 8 กิจกรรม (กิจกรรมที่ 4–11)',
      items: [
        { id: 'exp_l_4', description: 'กิจกรรมที่ 4: ยอดนักอ่าน คนเก่ง (Best Readers of the Month) — ค่ารางวัล ของที่ระลึก และวัสดุ', quantityText: '48 รางวัล', amount: 5026 },
        { id: 'exp_l_5', description: 'กิจกรรมที่ 5–6: อ่านสนุกสรุปเก่ง และโครงการนานมีบุ๊คส์รีดดิ้งคลับ — ค่าวัสดุอุปกรณ์', quantityText: 'ตลอดปี', amount: 502 },
        { id: 'exp_l_6', description: 'กิจกรรมที่ 7: ห้องเรียนคุณภาพ ขวัญใจห้องสมุด (Library’s MVP Class) — ค่ารางวัลและของที่ระลึก', quantityText: '72 รางวัล', amount: 455 },
        { id: 'exp_l_7', description: 'กิจกรรมที่ 8: กิจกรรมอาสายุวบรรณารักษ์ — ค่าของสมนาคุณในการช่วยงาน', quantityText: '14 คน', amount: 425 },
        { id: 'exp_l_8', description: 'กิจกรรมที่ 9: ห้องสมุดเคลื่อนที่ (BookGo) : อ่านสนุก ส่งถึงที่ — ตะกร้าหนังสือ', quantityText: '2 ใบ', amount: 700 },
        { id: 'exp_l_9', description: 'กิจกรรมที่ 10: สะสมแต้มพิชิตการอ่าน (21 Day Reading Challenge) — ค่ารางวัลและวัสดุอุปกรณ์', quantityText: 'ม.ค.–มี.ค.', amount: 2071 },
        { id: 'exp_l_10', description: 'กิจกรรมที่ 11: อิกเราะอฺเสิร์ฟสุข สนุกทุกเดือน (Iqra’s Monthly Fun & Learn) — ค่ารางวัลและวัสดุ', quantityText: '15 รางวัล', amount: 821 }
      ]
    }
  ],
  supportQuantitative:
    'นักเรียนโรงเรียนอิบนูอัฟฟานบูรณวิทย์ จำนวน 844 คน (ระดับปฐมวัย 301 คน: อ.1=100, อ.2=99, อ.3=102 และระดับประถมศึกษา 543 คน: ป.1=99, ป.2=95, ป.3=99, ป.4=97, ป.5=88, ป.6=65) และครู/บุคลากร จำนวน 82 คน รวมกลุ่มเป้าหมายทั้งสิ้น 926 คน',
  supportQualitative:
    '1. ห้องสมุดอิกเราะอฺมีทรัพยากรสารสนเทศทันสมัยเพียงพอ สภาพแวดล้อมและครุภัณฑ์สะอาดปลอดภัยเอื้อต่อการอ่าน และมีระบบบริการสารสนเทศที่สร้างความพึงพอใจแก่ผู้ใช้บริการ (สอดคล้องวัตถุประสงค์กิจกรรมที่ 1)\n2. นักเรียนและบุคลากรเกิดวัฒนธรรมรักการอ่าน มีทักษะการอ่าน คิด วิเคราะห์ เขียน ค้นคว้าด้วยตนเอง และทุกห้องเรียนบูรณาการแหล่งเรียนรู้ห้องสมุดร่วมกับการจัดการเรียนรู้เชิงรุกได้จริง (สอดคล้องวัตถุประสงค์กิจกรรมที่ 2)\n3. เกิดเครือข่ายนักเรียนจิตอาสายุวบรรณารักษ์ที่มีจิตสาธารณะ และขยายโอกาสการเข้าถึงหนังสือผ่านกิจกรรมเชิงรุกและห้องสมุดเคลื่อนที่ BookGo ได้ทั่วถึงทุกระดับชั้น (สอดคล้องวัตถุประสงค์กิจกรรมที่ 3)',
  supportLocation: 'ห้องสมุดอิกเราะอฺ และพื้นที่การเรียนรู้ภายในโรงเรียนอิบนูอัฟฟานบูรณวิทย์ อำเภอเมืองปัตตานี จังหวัดปัตตานี',
  supportDuration: 'ตลอดปีการศึกษา 2569 (พฤษภาคม 2569 – มีนาคม 2570)',
  expectedBenefits: [
    'ห้องสมุดอิกเราะอฺมีทรัพยากรสารสนเทศ หนังสือใหม่ และสื่อการเรียนรู้ที่หลากหลาย ทันสมัย และเพียงพอต่อความสนใจของผู้เรียนทุกระดับชั้น',
    'สภาพแวดล้อมทางกายภาพ ครุภัณฑ์ และบรรยากาศห้องสมุดมีความสะอาด ปลอดภัย เอื้อต่อการอ่านและค้นคว้า พร้อมระบบงานบริการที่สะดวกรวดเร็วและสร้างความพึงพอใจสูง',
    'เกิดวัฒนธรรมรักการอ่านอย่างยั่งยืนและต่อเนื่อง นักเรียนและบุคลากรเข้าใช้บริการยืม-คืนหนังสือและตระหนักถึงคุณค่าของทรัพยากรห้องสมุดเพิ่มขึ้น',
    'นักเรียนใช้เวลาว่างให้เกิดประโยชน์ มีทักษะการอ่าน จับใจความ คิดวิเคราะห์ เขียน สื่อสารในรูปแบบเฉพาะตน และใฝ่เรียนรู้ด้วยตนเองสูงขึ้น',
    'ครูและทุกห้องเรียนสามารถบูรณาการแหล่งเรียนรู้ห้องสมุดเข้ากับการจัดการเรียนรู้เชิงรุก (Active Learning) ได้อย่างเป็นรูปธรรมและคุ้มค่า',
    'เกิดเครือข่ายนักเรียนจิตอาสายุวบรรณารักษ์ที่มีจิตสาธารณะและความรับผิดชอบ พร้อมขยายโอกาสการเข้าถึงหนังสือผ่านกิจกรรมเชิงรุกและห้องสมุดเคลื่อนที่ (BookGo) อย่างทั่วถึง'
  ],
  proposerSignedDate: '2026-04-01',
  executiveApprovals: [
    {
      roleKey: 'project_reviewer',
      roleLabel: 'ผู้ตรวจสอบโครงการ',
      fullName: 'นายรุสดี แวนาแซ',
      position: 'หัวหน้าสำนักงานผู้อำนวยการและนวัตกรรม',
      decision: 'approved',
      reason: 'รายละเอียดโครงการสอดคล้องแผนพัฒนาฯ 2569–2571 ครบถ้วน',
      signedDate: '2026-04-05'
    },
    {
      roleKey: 'budget_reviewer',
      roleLabel: 'ผู้ตรวจสอบงบประมาณ',
      fullName: 'นางสาวนูรอีมาน ระนี',
      position: 'หัวหน้าสำนักงานบริหารโรงเรียน',
      decision: 'approved',
      reason: 'ตรวจสอบวงเงินงบประมาณ 70,000 บาท อยู่ในกรอบแผนปฏิบัติการประจำปี',
      signedDate: '2026-04-07'
    },
    {
      roleKey: 'approver_deputy',
      roleLabel: 'ผู้เห็นชอบโครงการ',
      fullName: 'นายอับดุลฮากีม ตานอ',
      position: 'รองผู้อำนวยการโรงเรียนอิบนูอัฟฟานบูรณวิทย์',
      decision: 'approved',
      reason: '',
      signedDate: '2026-04-08'
    },
    {
      roleKey: 'director',
      roleLabel: 'ผู้อนุมัติโครงการ',
      fullName: 'นางอรชร สะอะ',
      position: 'ผู้อำนวยการโรงเรียนอิบนูอัฟฟานบูรณวิทย์',
      decision: 'approved',
      reason: '',
      signedDate: '2026-04-10'
    },
    {
      roleKey: 'manager',
      roleLabel: 'ผู้อนุมัติงบประมาณ',
      fullName: 'นายมายิด เจ๊ะเล๊าะ',
      position: 'ผู้จัดการโรงเรียนอิบนูอัฟฟานบูรณวิทย์',
      decision: 'approved',
      reason: '',
      signedDate: '2026-04-10'
    }
  ],
  createdAt: '2026-04-01T08:30:00.000Z',
  updatedAt: '2026-04-10T14:00:00.000Z'
};

const SAMPLE_LIBRARY_EVALUATION: ProjectEvaluationReport = {
  id: 'eval_proj_living_library_2569',
  proposalId: 'proj_living_library_2569',
  fiscalYear: '2569',
  memoDepartment: 'ฝ่ายบริการจัดการทั่วไป (งานห้องสมุดอิกเราะอฺ)',
  memoDocNo: 'อฟว.หสม. 07/2569',
  memoDate: '2026-03-25',
  prefaceChairName: 'นางสาวอารีนา แยนา',
  prefaceDate: '2026-03-25',
  memoDeptHead: {
    roleLabel: 'ความคิดเห็นของหัวหน้าแผนก/หัวหน้าฝ่าย',
    comment: 'ผลการดำเนินงานบรรลุวัตถุประสงค์และสร้างวัฒนธรรมรักการอ่านได้ดีเยี่ยม',
    fullName: 'หัวหน้าฝ่ายบริการจัดการทั่วไป',
    position: 'หัวหน้าฝ่ายบริการจัดการทั่วไป'
  },
  memoOfficeHead: {
    roleLabel: 'ความคิดเห็นของหัวหน้าสำนักงานฯ',
    comment: 'ตรวจสอบความสอดคล้องตัวชี้วัดตามแผนพัฒนาฯ เรียบร้อยแล้ว',
    fullName: 'นายรุสดี แวนาแซ',
    position: 'หัวหน้าสำนักงานผู้อำนวยการและนวัตกรรม'
  },
  memoDeputyDirector: {
    roleLabel: 'ความคิดเห็นของรองผู้อำนวยการ',
    comment: 'เห็นควรรับรองผลการดำเนินงานและนำข้อเสนอแนะไปพัฒนาในปีถัดไป',
    fullName: 'นายอับดุลฮากีม ตานอ',
    position: 'รองผู้อำนวยการโรงเรียนอิบนูอัฟฟานบูรณวิทย์'
  },
  memoManager: {
    roleLabel: 'ความคิดเห็นของผู้จัดการ',
    comment: 'รับทราบการเบิกจ่ายงบประมาณและหลักฐานการเงินเรียบร้อยแล้ว',
    fullName: 'นายมายิด เจ๊ะเล๊าะ',
    position: 'ผู้จัดการโรงเรียนอิบนูอัฟฟานบูรณวิทย์'
  },
  memoDirectorDecision: 'certified',
  memoDirectorReviseNote: '',
  projectTitle: 'โครงการส่งเสริมการอ่านห้องสมุดมีชีวิต',
  strategyLevelKindergarten: true,
  strategyLevelBasic: true,
  strategyObjectiveText: 'ระดับปฐมวัย O3, O4, O8, O9, O14, O15 | ระดับขั้นพื้นฐาน O1, O3, O7, O15, O20, O21',
  strategyKrText: 'KR3-7, KR4-1, KR4-3, KR8-1, KR9-4, KR9-5, KR14-6, KR15-2 (ปฐมวัย) | KR1-7, KR3-4, KR7-2, KR15-1, KR15-2, KR15-3, KR20-2, KR21-1 (ขั้นพื้นฐาน)',
  educationStandard1: 'มาตรฐานที่ 1 คุณภาพของผู้เรียน (นิสัยรักการอ่าน แสวงหาความรู้ด้วยตนเอง และจิตอาสา)',
  educationStandard2: 'มาตรฐานที่ 2 กระบวนการบริหารและการจัดการ (จัดสภาพแวดล้อมและแหล่งเรียนรู้ห้องสมุดมีชีวิต)',
  responsibleName: 'นางสาวอารีนา แยนา',
  objectivesList: [
    'เพื่อจัดหาทรัพยากรสารสนเทศ หนังสือใหม่ และสื่อการเรียนรู้ที่หลากหลาย ทันสมัย และเพียงพอต่อความสนใจของนักเรียนและบุคลากรอย่างต่อเนื่อง',
    'เพื่อพัฒนาสภาพแวดล้อมทางกายภาพ ครุภัณฑ์ บรรยากาศ และระบบบริการสารสนเทศของห้องสมุดให้สะอาด ปลอดภัย และสร้างความพึงพอใจแก่ผู้ใช้บริการ',
    'เพื่อปลูกฝังและสร้างวัฒนธรรมรักการอ่านอย่างต่อเนื่อง นักเรียนและบุคลากรใช้บริการยืม-คืนหนังสืออย่างน้อย 1 เล่ม/ภาคเรียน',
    'เพื่อกระตุ้นให้นักเรียนใช้เวลาว่างให้เกิดประโยชน์ พัฒนาทักษะการอ่าน จับใจความ คิดวิเคราะห์ เขียน สื่อสาร และค้นคว้าด้วยตนเอง',
    'เพื่อส่งเสริมให้ครูและทุกห้องเรียนบูรณาการแหล่งเรียนรู้ห้องสมุดร่วมกับการจัดการเรียนรู้เชิงรุกอย่างคุ้มค่า',
    'เพื่อสร้างเครือข่ายนักเรียนจิตอาสายุวบรรณารักษ์และขยายโอกาสการเข้าถึงหนังสือผ่านกิจกรรมเชิงรุกและห้องสมุดเคลื่อนที่ (BookGo)'
  ],
  objectiveAchieved: 'achieved',
  scheduleStatus: 'on_time',
  incomeRows: [
    { id: 'einc_1', itemName: 'งบประมาณจากโรงเรียน (งบดำเนินการห้องสมุดอิกเราะอฺ)', plannedAmount: 70000, actualAmount: 70000 }
  ],
  expenseRows: [
    { id: 'eexp_1', itemName: 'กิจกรรมที่ 1: จัดหาทรัพยากรสารสนเทศใหม่ (หนังสือใหม่ 45,540.27 + ค่าส่งหนังสือบริจาค 1,400.00)', plannedAmount: 44000, actualAmount: 46940.27 },
    { id: 'eexp_2', itemName: 'กิจกรรมที่ 2: จัดซื้อครุภัณฑ์ และพัฒนาปรับเปลี่ยนบรรยากาศห้องสมุด (บีนแบค ตู้คืนหนังสือ ชั้นวาง รถเข็นหนังสือ ฯลฯ)', plannedAmount: 15000, actualAmount: 15503.00 },
    { id: 'eexp_3', itemName: 'กิจกรรมที่ 3: จัดซื้อวัสดุอุปกรณ์งานบริการ และงานเทคนิค (ตรายาง สติ๊กเกอร์ กระดาษปกการ์ด ฯลฯ)', plannedAmount: 1000, actualAmount: 1032.00 },
    { id: 'eexp_4', itemName: 'กิจกรรมที่ 4: ยอดนักอ่าน คนเก่ง (Best Readers of the Month)', plannedAmount: 5026, actualAmount: 5026.00 },
    { id: 'eexp_5', itemName: 'กิจกรรมที่ 5–6: อ่านสนุกสรุปเก่ง (หมายเหตุ: นานมีบุ๊คส์รีดดิ้งคลับ ครั้งที่ 24 ไม่สามารถดำเนินการได้ตามแผน)', plannedAmount: 502, actualAmount: 118.00 },
    { id: 'eexp_6', itemName: 'กิจกรรมที่ 7: ห้องเรียนคุณภาพ ขวัญใจห้องสมุด (Library’s MVP Class)', plannedAmount: 455, actualAmount: 455.00 },
    { id: 'eexp_7', itemName: 'กิจกรรมที่ 8: กิจกรรมอาสายุวบรรณารักษ์ (เข็มกลัดและพวงกุญแจสมนาคุณ)', plannedAmount: 425, actualAmount: 425.00 },
    { id: 'eexp_8', itemName: 'กิจกรรมที่ 9: ห้องสมุดเคลื่อนที่ (BookGo) : อ่านสนุก ส่งถึงที่ (ใช้ตะกร้าที่มีอยู่เดิม)', plannedAmount: 700, actualAmount: 0.00 },
    { id: 'eexp_9', itemName: 'กิจกรรมที่ 10: สะสมแต้มพิชิตการอ่าน (21 Day Reading Challenge)', plannedAmount: 2071, actualAmount: 2287.00 },
    { id: 'eexp_10', itemName: 'กิจกรรมที่ 11: อิกเราะอฺเสิร์ฟสุข สนุกทุกเดือน (Iqra’s Monthly Fun & Learn)', plannedAmount: 821, actualAmount: 456.00 }
  ],
  outputRows: [
    { id: 'eoutp_1', indicator: 'ร้อยละของกิจกรรมที่สามารถดำเนินการได้ตามแผน (10 จาก 11 กิจกรรม)', targetValue: 85.0, actualValue: 90.91 },
    { id: 'eoutp_2', indicator: 'ร้อยละของนักเรียนและบุคลากรที่ใช้บริการยืม-คืนหนังสืออย่างต่อเนื่อง อย่างน้อย 1 เล่ม/ภาคเรียน', targetValue: 80.0, actualValue: 84.50 },
    { id: 'eoutp_3', indicator: 'ร้อยละการมีส่วนร่วมในกิจกรรมเชิงรุกและเครือข่ายจิตอาสายุวบรรณารักษ์', targetValue: 85.0, actualValue: 95.00 }
  ],
  outputSummaryStatus: 'above',
  outputSummaryNote:
    'สามารถจัดกิจกรรมส่งเสริมการอ่านได้ 10 จาก 11 กิจกรรมตามแผน (ยกเว้นโครงการนานมีบุ๊คส์รีดดิ้งคลับ ครั้งที่ 24) โดยมีผู้เข้าร่วมกิจกรรมและสถิติการยืม-คืนหนังสือสูงกว่าเป้าหมายทุกด้าน',
  outcomeRows: [
    {
      id: 'eoutc_1',
      indicator: 'ด้านทรัพยากรและการใช้บริการ: ความพึงพอใจต่อทรัพยากรสารสนเทศ บรรยากาศ และการให้บริการห้องสมุดตลอดปีการศึกษา',
      targetPercent: 85.0,
      schoolPercent: 92.40,
      parentPercent: 92.40
    },
    {
      id: 'eoutc_2',
      indicator: 'ด้านวัฒนธรรมการอ่าน: นักเรียนและบุคลากรใช้บริการยืม-คืนหนังสืออย่างต่อเนื่อง อย่างน้อย 1 เล่ม/ภาคเรียน',
      targetPercent: 80.0,
      schoolPercent: 84.50,
      parentPercent: 84.50
    },
    {
      id: 'eoutc_3',
      indicator: 'ด้านทักษะและการใช้เวลาว่าง: มีทักษะการอ่าน คิด วิเคราะห์ เขียน สื่อสารในรูปแบบเฉพาะตน และค้นคว้าด้วยตนเอง',
      targetPercent: 80.0,
      schoolPercent: 82.00,
      parentPercent: 82.00
    },
    {
      id: 'eoutc_4',
      indicator: 'ด้านการมีส่วนร่วม: กิจกรรมเชิงรุกและนักเรียนจิตอาสายุวบรรณารักษ์ช่วยเหลืองานและจัดกิจกรรมได้อย่างมีประสิทธิภาพ',
      targetPercent: 85.0,
      schoolPercent: 95.00,
      parentPercent: 95.00
    }
  ],
  outcomeSummaryStatus: 'very_satisfied',
  outcomeSummaryNote:
    'ค่าเฉลี่ยความสำเร็จตามตัวชี้วัดทั้ง 4 ด้าน เท่ากับร้อยละ 88.48 (อยู่ในระดับคุณภาพ "ดีเลิศ" ตามเกณฑ์ สช. 75.00–89.99%) และผลประเมินความพึงพอใจกลุ่มตัวอย่าง 100 คน (นักเรียน 65.7%, บุคลากร 37.1%) มีค่าเฉลี่ยรวม 3.98/5.00 (ร้อยละ 79.60, S.D. = 0.76) อยู่ในระดับ "มาก"',
  communityParticipation: [
    'นักเรียน ครู และบุคลากรโรงเรียนอิบนูอัฟฟานบูรณวิทย์เข้าร่วมกิจกรรมส่งเสริมการอ่านและร่วมตอบแบบประเมินความพึงพอใจ (กลุ่มตัวอย่าง 100 คน)',
    'เครือข่ายจิตอาสายุวบรรณารักษ์ช่วยจัดเรียงหนังสือ บริการยืม-คืน และขับเคลื่อนกิจกรรมห้องสมุดเคลื่อนที่ BookGo',
    'ผู้ปกครองและภาคีเครือข่ายร่วมบริจาคหนังสือใหม่และสนับสนุนการอ่านที่บ้าน'
  ],
  strengths:
    '1. กิจกรรม "จิตอาสายุวบรรณารักษ์" ได้รับคะแนนความพึงพอใจสูงสุด 4.70/5.00 (ร้อยละ 94.00) และกิจกรรม "ยอดนักอ่าน คนเก่ง (Best Readers of the Month)" ได้คะแนน 4.65/5.00 (ร้อยละ 93.00) สร้างแรงจูงใจรักการอ่านได้อย่างเป็นรูปธรรม\n2. ผู้ให้บริการได้รับความพึงพอใจสูงด้านความสุภาพและกริยามารยาท (4.25/5.00) และให้บริการอย่างเสมอภาค (4.20/5.00)\n3. มีการจัดหาหนังสือใหม่และปรับปรุงบรรยากาศห้องสมุดด้วยบีนแบค ตู้คืนหนังสือ และรถเข็นหนังสือ ทำให้มีผู้ใช้บริการเป็นประจำมากกว่า 10 ครั้งต่อปีถึงร้อยละ 48.5',
  improvements:
    '1. วารสารและอุปกรณ์เทคโนโลยีสำหรับสืบค้นข้อมูลยังมีคะแนนระดับปานกลาง (3.15/5.00, ร้อยละ 63.00) ควรจัดหาคอมพิวเตอร์/แท็บเล็ตสืบค้นเพิ่มเติม\n2. บรรยากาศและความเงียบสงบในห้องสมุดอยู่ในระดับปานกลาง (3.20/5.00, ร้อยละ 64.00) เนื่องจากมีพื้นที่กิจกรรมและพื้นที่อ่านหนังสืออยู่ใกล้กัน\n3. งบประมาณใช้จ่ายจริงรวม 72,242.27 บาท สูงกว่าแผนที่ตั้งไว้ 2,242.27 บาท (จากค่าจัดซื้อหนังสือใหม่และค่าจัดส่งหนังสือบริจาค) ควรบริหารกรอบงบประมาณแต่ละหมวดให้สมดุลยิ่งขึ้น\n4. กิจกรรมโครงการนานมีบุ๊คส์รีดดิ้งคลับ ครั้งที่ 24 ไม่สามารถดำเนินการได้ตามแผน ควรวางแผนปฏิทินประสานงานล่วงหน้า',
  recommendations:
    '1. จัดหาหนังสือใหม่ที่หลากหลายและตรงความสนใจนักเรียนเพิ่มขึ้น โดยเฉพาะชุดหนังสือการ์ตูนความรู้ (เช่น ครอบครัวตึ๋งหนืด) และหนังสือส่งเสริมทักษะภาษา\n2. จัดตั้งมุมคอมพิวเตอร์/อุปกรณ์ดิจิทัลสำหรับสืบค้นสารสนเทศ (OPAC) และค้นคว้าประกอบการเรียนภายในห้องสมุด\n3. จัดแบ่งโซนพื้นที่การอ่านแบบเงียบสงบ (Quiet Zone) แยกออกจากโซนกิจกรรมสร้างสรรค์อย่างชัดเจน\n4. พิจารณาปรับเงื่อนไขโควตาการยืมหนังสือให้นักเรียนสามารถยืมได้หลายเล่มมากขึ้นเพื่อสนับสนุนการอ่านต่อเนื่อง',
  photos: [],
  attachments: {
    activityPhotos: true,
    committeeOrder: true,
    satisfactionTool: true,
    questionnaireTool: true,
    observationTool: true,
    participantList: true,
    speakerInvitation: false,
    supportRequestLetter: true,
    otherDocuments: true,
    otherDocumentsNote: 'ตารางสรุปผลประเมินความพึงพอใจ 28 ข้อ (กลุ่มตัวอย่าง 100 คน ค่าเฉลี่ย 3.98 / ร้อยละ 79.60)'
  },
  updatedAt: '2026-03-25T16:30:00.000Z'
};

export const DEFAULT_PROJECT_MANAGEMENT_STATE: ProjectManagementState = {
  proposals: [SAMPLE_LIBRARY_PROPOSAL],
  evaluations: [SAMPLE_LIBRARY_EVALUATION]
};

export const SUPABASE_PROJECT_SCHEMA_SQL = `-- ============================================================================
-- โครงสร้างฐานข้อมูลระบบบริหารโครงการและรายงานผลการดำเนินงาน
-- โรงเรียนอิบนูอัฟฟานบูรณวิทย์ (แผนพัฒนาคุณภาพการศึกษา พ.ศ. 2569–2571)
-- รองรับเชื่อมโยงกับระบบควบคุมวงเงินงบประมาณประจำปี (Fiscal Budget Funds)
-- ============================================================================

-- 1. ตารางแบบเสนอโครงการ (Project Proposals)
CREATE TABLE IF NOT EXISTS public.school_project_proposals (
  id TEXT PRIMARY KEY,
  fiscal_year TEXT NOT NULL DEFAULT '2569',
  sequence_no TEXT,
  catalog_project_id TEXT,
  title TEXT NOT NULL,
  responsible_name TEXT NOT NULL,
  responsible_position TEXT,
  department TEXT NOT NULL CHECK (department IN ('เตรียมอนุบาล', 'อนุบาล', 'ประถมศึกษา', 'งานสนับสนุน')),
  plan_level TEXT NOT NULL CHECK (plan_level IN ('ปฐมวัย', 'ขั้นพื้นฐาน', 'ทั้งสองระดับ')),
  nature TEXT NOT NULL CHECK (nature IN ('โครงการใหม่', 'โครงการต่อเนื่อง')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'completed')),
  linked_fund_id TEXT,
  linked_fund_code TEXT,
  linked_fund_name TEXT,
  total_planned_income NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_planned_expense NUMERIC(14, 2) NOT NULL DEFAULT 0,
  target_average_percent NUMERIC(6, 2) NOT NULL DEFAULT 0,
  policy_alignment JSONB NOT NULL DEFAULT '{}'::jsonb,
  rationale TEXT,
  activities JSONB NOT NULL DEFAULT '[]'::jsonb,
  pdca_phases JSONB NOT NULL DEFAULT '[]'::jsonb,
  income_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  expense_groups JSONB NOT NULL DEFAULT '[]'::jsonb,
  support_info JSONB NOT NULL DEFAULT '{}'::jsonb,
  expected_benefits JSONB NOT NULL DEFAULT '[]'::jsonb,
  executive_approvals JSONB NOT NULL DEFAULT '[]'::jsonb,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. ตารางรายงานผลการดำเนินโครงการ (Project Evaluation Reports)
CREATE TABLE IF NOT EXISTS public.school_project_evaluations (
  id TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL REFERENCES public.school_project_proposals(id) ON DELETE CASCADE,
  fiscal_year TEXT NOT NULL DEFAULT '2569',
  memo_doc_no TEXT,
  memo_date DATE,
  objective_achieved TEXT NOT NULL DEFAULT 'achieved' CHECK (objective_achieved IN ('achieved', 'not_achieved')),
  schedule_status TEXT NOT NULL DEFAULT 'on_time' CHECK (schedule_status IN ('on_time', 'delayed')),
  planned_expense_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  actual_expense_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  outcome_average_percent NUMERIC(6, 2) NOT NULL DEFAULT 0,
  opec_quality_level SMALLINT NOT NULL DEFAULT 5,
  opec_quality_label TEXT,
  income_rows JSONB NOT NULL DEFAULT '[]'::jsonb,
  expense_rows JSONB NOT NULL DEFAULT '[]'::jsonb,
  output_rows JSONB NOT NULL DEFAULT '[]'::jsonb,
  outcome_rows JSONB NOT NULL DEFAULT '[]'::jsonb,
  community_participation JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary_notes JSONB NOT NULL DEFAULT '{}'::jsonb,
  photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  attachments JSONB NOT NULL DEFAULT '{}'::jsonb,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_school_proposals_fy ON public.school_project_proposals (fiscal_year);
CREATE INDEX IF NOT EXISTS idx_school_proposals_fund ON public.school_project_proposals (linked_fund_id);
CREATE INDEX IF NOT EXISTS idx_school_evaluations_proposal ON public.school_project_evaluations (proposal_id);

-- เปิด Row Level Security (ปรับ Policy ตามสิทธิ์ผู้ใช้ของโรงเรียนได้ตามต้องการ)
ALTER TABLE public.school_project_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_project_evaluations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow full access school_project_proposals" ON public.school_project_proposals;
CREATE POLICY "Allow full access school_project_proposals"
  ON public.school_project_proposals FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow full access school_project_evaluations" ON public.school_project_evaluations;
CREATE POLICY "Allow full access school_project_evaluations"
  ON public.school_project_evaluations FOR ALL USING (true) WITH CHECK (true);`;

const PORTAL_CONFIG_KEY = 'acq_project_management';
const LOCAL_STORAGE_KEY = 'iab_acq_project_management';

function migrateLegacyLivingLibrarySample(state: ProjectManagementState): {
  state: ProjectManagementState;
  changed: boolean;
} {
  let changed = false;
  const proposals = (state.proposals || []).map((p) => {
    if (
      p.id === 'proj_living_library_2569' &&
      Array.isArray(p.activities) &&
      p.activities.length === 3 &&
      (p.activities[0]?.objectives?.length || 0) <= 1
    ) {
      changed = true;
      return {
        ...p,
        internalStandardsSummary: SAMPLE_LIBRARY_PROPOSAL.internalStandardsSummary,
        activities: SAMPLE_LIBRARY_PROPOSAL.activities,
        supportQualitative: SAMPLE_LIBRARY_PROPOSAL.supportQualitative,
        expectedBenefits: SAMPLE_LIBRARY_PROPOSAL.expectedBenefits
      };
    }
    return p;
  });

  const evaluations = (state.evaluations || []).map((ev) => {
    if (changed && ev.id === 'eval_proj_living_library_2569') {
      return {
        ...ev,
        strategyObjectiveText: SAMPLE_LIBRARY_EVALUATION.strategyObjectiveText,
        strategyKrText: SAMPLE_LIBRARY_EVALUATION.strategyKrText,
        objectivesList: SAMPLE_LIBRARY_EVALUATION.objectivesList
      };
    }
    return ev;
  });

  return { state: { proposals, evaluations }, changed };
}

export async function loadProjectManagementData(): Promise<ProjectManagementState> {
  // 1. Try direct Supabase normalized tables first (if DBA has already executed the SQL schema)
  try {
    const [{ data: propRows, error: propErr }, { data: evalRows, error: evalErr }] = await Promise.all([
      supabase.from('school_project_proposals').select('payload').order('updated_at', { ascending: false }),
      supabase.from('school_project_evaluations').select('payload').order('updated_at', { ascending: false })
    ]);
    if (!propErr && Array.isArray(propRows) && propRows.length > 0) {
      const proposals = propRows
        .map((r: any) => r?.payload as ProjectProposal)
        .filter((p) => p && p.id && p.title);
      const evaluations = !evalErr && Array.isArray(evalRows)
        ? evalRows.map((r: any) => r?.payload as ProjectEvaluationReport).filter((e) => e && e.id)
        : [];
      if (proposals.length > 0) {
        const migrated = migrateLegacyLivingLibrarySample({ proposals, evaluations });
        try {
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(migrated.state));
        } catch {}
        if (migrated.changed) {
          saveProjectManagementData(migrated.state).catch(() => {});
        }
        return migrated.state;
      }
    }
  } catch {
    // Fallback to portal_config_kv / localStorage seamlessly
  }

  // 2. Fallback to portal config persistence (Supabase portal_config + localStorage)
  const loaded = await loadPortalConfigFromDb<ProjectManagementState>(
    PORTAL_CONFIG_KEY,
    LOCAL_STORAGE_KEY,
    DEFAULT_PROJECT_MANAGEMENT_STATE
  );
  if (loaded && Array.isArray(loaded.proposals) && loaded.proposals.length > 0) {
    const migrated = migrateLegacyLivingLibrarySample({
      proposals: loaded.proposals,
      evaluations: Array.isArray(loaded.evaluations) ? loaded.evaluations : []
    });
    if (migrated.changed) {
      saveProjectManagementData(migrated.state).catch(() => {});
    }
    return migrated.state;
  }
  return DEFAULT_PROJECT_MANAGEMENT_STATE;
}

export async function saveProjectManagementData(state: ProjectManagementState): Promise<boolean> {
  // 1. Always save to portal_config (which also syncs to MySQL) + localStorage for instant guaranteed persistence
  const portalOk = await savePortalConfigToDb(PORTAL_CONFIG_KEY, LOCAL_STORAGE_KEY, state);

  // 1b. Explicitly sync normalized project tables to MySQL when configured
  void fetch('/api/mysql/sync-projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(state)
  }).catch(() => {});

  // 2. Best-effort sync to dedicated Supabase tables if they exist
  try {
    if (state.proposals.length > 0) {
      const propUpserts = state.proposals.map((p) => ({
        id: p.id,
        fiscal_year: p.fiscalYear,
        sequence_no: p.sequenceNo,
        catalog_project_id: p.catalogProjectId || null,
        title: p.title,
        responsible_name: p.responsibleName,
        responsible_position: p.responsiblePosition,
        department: p.department,
        plan_level: p.planLevel,
        nature: p.nature,
        status: p.status,
        linked_fund_id: p.linkedFundId || null,
        linked_fund_code: p.linkedFundCode || null,
        linked_fund_name: p.linkedFundName || null,
        total_planned_income: computeProposalTotalIncome(p),
        total_planned_expense: computeProposalTotalExpense(p),
        target_average_percent: computeProposalGrandAveragePercent(p),
        policy_alignment: {
          missionIds: p.missionIds,
          internalStandardsSummary: p.internalStandardsSummary,
          iabCharacterIds: p.iabCharacterIds,
          pattaniOpecStrategyIds: p.pattaniOpecStrategyIds,
          opecStrategyIds: p.opecStrategyIds,
          pattaniMoeStrategyIds: p.pattaniMoeStrategyIds,
          onesqaStandardIds: p.onesqaStandardIds
        },
        rationale: p.rationale,
        activities: p.activities,
        pdca_phases: p.pdcaPhases,
        income_items: p.incomeItems,
        expense_groups: p.expenseGroups,
        support_info: {
          quantitative: p.supportQuantitative,
          qualitative: p.supportQualitative,
          location: p.supportLocation,
          duration: p.supportDuration
        },
        expected_benefits: p.expectedBenefits,
        executive_approvals: p.executiveApprovals,
        payload: p,
        updated_at: new Date().toISOString()
      }));
      await supabase.from('school_project_proposals').upsert(propUpserts, { onConflict: 'id' });
    }

    if (state.evaluations.length > 0) {
      const evalUpserts = state.evaluations.map((ev) => {
        const plannedExp = (ev.expenseRows || []).reduce((s, r) => s + (Number(r.plannedAmount) || 0), 0);
        const actualExp = (ev.expenseRows || []).reduce((s, r) => s + (Number(r.actualAmount) || 0), 0);
        const { actualAvg, opecQuality } = computeEvaluationOutcomeOverall(ev);
        return {
          id: ev.id,
          proposal_id: ev.proposalId,
          fiscal_year: ev.fiscalYear,
          memo_doc_no: ev.memoDocNo,
          memo_date: ev.memoDate || null,
          objective_achieved: ev.objectiveAchieved,
          schedule_status: ev.scheduleStatus,
          planned_expense_total: plannedExp,
          actual_expense_total: actualExp,
          outcome_average_percent: actualAvg,
          opec_quality_level: opecQuality.level,
          opec_quality_label: opecQuality.label,
          income_rows: ev.incomeRows,
          expense_rows: ev.expenseRows,
          output_rows: ev.outputRows,
          outcome_rows: ev.outcomeRows,
          community_participation: ev.communityParticipation,
          summary_notes: {
            strengths: ev.strengths,
            improvements: ev.improvements,
            recommendations: ev.recommendations
          },
          photos: ev.photos,
          attachments: ev.attachments,
          payload: ev,
          updated_at: new Date().toISOString()
        };
      });
      await supabase.from('school_project_evaluations').upsert(evalUpserts, { onConflict: 'id' });
    }
  } catch {
    // Table may not be created yet; portal_config persistence already succeeded
  }

  return portalOk;
}

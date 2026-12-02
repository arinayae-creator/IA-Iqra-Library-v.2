import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Coins,
  FileText,
  Layers,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Users
} from 'lucide-react';
import {
  ALL_PLAN_OBJECTIVES,
  IAB_CHARACTERS,
  ONESQA_STANDARDS_2567_2571,
  OPEC_STRATEGIES_2566_2570,
  PATTANI_MOE_STRATEGIES_2566_2570,
  PATTANI_OPEC_STRATEGIES_2566_2570,
  SCHOOL_MISSIONS,
  SCHOOL_PLAN_PROJECTS_2569_2571,
  buildAutoPopulatedProjectBlueprint,
  formatBudgetBaselineTargetText,
  numberToThaiBahtText
} from '../../data/schoolPlanData';
import {
  ProjectActivityBlock,
  ProjectBudgetExpenseGroup,
  ProjectBudgetExpenseRow,
  ProjectDepartment,
  ProjectNature,
  ProjectObjectiveItem,
  ProjectObjectiveKrLink,
  ProjectPlanLevel,
  ProjectProposal,
  ProjectStatus,
  computeActivityAveragePercent,
  computeObjectiveTargetPercent,
  computeProposalGrandAveragePercent,
  computeProposalTotalExpense,
  computeProposalTotalIncome,
  createDefaultExecutiveApprovals
} from '../../types/projectManagement';
import {
  FiscalFundBudget,
  PurchaseOrder,
  formatThb,
  getProjectAnnualBudgetCap,
  normalizeFundProjectCategory
} from '../../types/acquisitionFinance';

interface ProjectProposalFormProps {
  initialProposal: ProjectProposal;
  funds: FiscalFundBudget[];
  purchaseOrders?: PurchaseOrder[];
  annualBudgetCaps?: Record<string, number>;
  projectAnnualBudgetCaps?: Record<string, Record<string, number>>;
  onSave: (proposal: ProjectProposal) => void;
  onCancel: () => void;
  onPreviewPrint: (proposal: ProjectProposal) => void;
}

interface ProjectAnnualBudgetGroup {
  key: string;
  fiscalYear: string;
  projectName: string;
  funds: FiscalFundBudget[];
  annualCap: number;
  totalAllocated: number;
  totalCommitted: number;
  totalSpent: number;
  totalRemaining: number;
}

function makeProjectBudgetKey(fiscalYear: string, projectName: string): string {
  return `project_budget::${fiscalYear}::${projectName}`;
}

function isBookPurchaseCategory(categoryName: string): boolean {
  const normalized = String(categoryName || '').replace(/\s+/g, '').trim();
  if (!normalized) return false;
  return (
    normalized === 'ค่าจัดซื้อหนังสือและทรัพยากร' ||
    normalized === 'ค่าจัดหนังสือและทรัพยากร' ||
    (normalized.includes('หนังสือและทรัพยากร') && normalized.includes('ค่าจัด')) ||
    normalized.includes('ค่าจัดซื้อหนังสือ')
  );
}

function buildExpenseRowsForFund(
  fund: FiscalFundBudget,
  fiscalYear: string,
  purchaseOrders: PurchaseOrder[],
  seedTs: number,
  idx: number
): {
  isBookSummary: boolean;
  pulledCount: number;
  summaryAmount: number;
  items: ProjectBudgetExpenseRow[];
} {
  const matchedPos = (purchaseOrders || []).filter(
    (po) =>
      po.status !== 'cancelled' &&
      po.fiscalYear === fiscalYear &&
      (po.fundId === fund.id ||
        (po.fundName && po.fundName.trim() === fund.name.trim()))
  );

  if (isBookPurchaseCategory(fund.name)) {
    const poTotal = matchedPos.reduce((sum, po) => sum + Number(po.netTotal || 0), 0);
    const totalBookQty = matchedPos.reduce(
      (sum, po) =>
        sum + (po.items || []).reduce((itemSum, it) => itemSum + Math.max(0, Number(it.quantity || 0)), 0),
      0
    );
    const summaryAmount = Number(
      (
        matchedPos.length > 0
          ? poTotal
          : Number(fund.spentAmount || 0) + Number(fund.committedAmount || 0)
      ).toFixed(2)
    );
    const qtyText =
      matchedPos.length > 0
        ? totalBookQty > 0
          ? `${totalBookQty} เล่ม (${matchedPos.length} ใบสั่งซื้อ)`
          : `${matchedPos.length} ใบสั่งซื้อ`
        : 'ตลอดปี';

    return {
      isBookSummary: true,
      pulledCount: matchedPos.length,
      summaryAmount,
      items: [
        {
          id: `exp_${seedTs}_${idx}_0`,
          description: 'ค่าจัดซื้อหนังสือและทรัพยากร (ยอดรวมค่าจัดซื้อหนังสือทั้งหมด)',
          quantityText: qtyText,
          amount: summaryAmount
        }
      ]
    };
  }

  const pulledRows: ProjectBudgetExpenseRow[] = [];
  let rowIdx = 0;
  for (const po of matchedPos) {
    for (const item of po.items || []) {
      const title = (item.title || '').trim();
      if (!title) continue;
      rowIdx += 1;
      const qty = Math.max(1, Number(item.quantity || 1));
      const amount = Number(
        (
          item.lineTotal ??
          qty * Number(item.unitPrice || 0) * (1 - Number(item.discountPercent || 0) / 100)
        ).toFixed(2)
      );
      pulledRows.push({
        id: `exp_${seedTs}_${idx}_${rowIdx}`,
        description: title,
        quantityText: `${qty} รายการ`,
        amount
      });
    }
  }

  if (pulledRows.length > 0) {
    const summaryAmount = Number(
      pulledRows.reduce((s, r) => s + Number(r.amount || 0), 0).toFixed(2)
    );
    return {
      isBookSummary: false,
      pulledCount: pulledRows.length,
      summaryAmount,
      items: pulledRows
    };
  }

  return {
    isBookSummary: false,
    pulledCount: 0,
    summaryAmount: 0,
    items: [
      {
        id: `exp_${seedTs}_${idx}_0`,
        description: '',
        quantityText: '',
        amount: 0
      }
    ]
  };
}

function buildExpenseGroupsFromProjectBudget(
  group: ProjectAnnualBudgetGroup,
  purchaseOrders: PurchaseOrder[]
): { groups: ProjectBudgetExpenseGroup[]; totalPulledItems: number; hasBookSummary: boolean } {
  const ts = Date.now();
  let totalPulledItems = 0;
  let hasBookSummary = false;

  const groups: ProjectBudgetExpenseGroup[] = group.funds.map((fund, idx) => {
    const built = buildExpenseRowsForFund(fund, group.fiscalYear, purchaseOrders, ts, idx + 1);
    if (built.isBookSummary) {
      hasBookSummary = true;
    } else {
      totalPulledItems += built.pulledCount;
    }
    return {
      id: `grp_${ts}_${idx + 1}`,
      groupTitle: `5.2.${idx + 1} ${fund.name}`,
      subHeading: `วงเงินจัดสรร ${formatThb(fund.allocatedAmount)} บาท`,
      items: built.items
    };
  });

  return { groups, totalPulledItems, hasBookSummary };
}

type FormStep = 'general' | 'objectives' | 'pdca_budget' | 'support_exec';

const DEPARTMENTS: ProjectDepartment[] = ['เตรียมอนุบาล', 'อนุบาล', 'ประถมศึกษา', 'งานสนับสนุน'];
const PLAN_LEVELS: ProjectPlanLevel[] = ['ปฐมวัย', 'ขั้นพื้นฐาน', 'ทั้งสองระดับ'];
const NATURES: ProjectNature[] = ['โครงการใหม่', 'โครงการต่อเนื่อง'];
const STATUS_OPTIONS: Array<{ value: ProjectStatus; label: string }> = [
  { value: 'draft', label: 'ร่างแบบเสนอ' },
  { value: 'pending_approval', label: 'เสนอขออนุมัติ' },
  { value: 'approved', label: 'อนุมัติโครงการแล้ว' },
  { value: 'completed', label: 'ดำเนินการและสรุปผลแล้ว' }
];

export const ProjectProposalForm: React.FC<ProjectProposalFormProps> = ({
  initialProposal,
  funds,
  purchaseOrders = [],
  annualBudgetCaps,
  projectAnnualBudgetCaps,
  onSave,
  onCancel,
  onPreviewPrint
}) => {
  const [form, setForm] = useState<ProjectProposal>(initialProposal);
  const [step, setStep] = useState<FormStep>('general');
  const [krPickerTarget, setKrPickerTarget] = useState<{ actId: string; objId: string } | null>(null);
  const [krFilterLevel, setKrFilterLevel] = useState<'ปฐมวัย' | 'ขั้นพื้นฐาน'>('ขั้นพื้นฐาน');
  const [krSearch, setKrSearch] = useState('');
  const [autoFillNotice, setAutoFillNotice] = useState<string | null>(null);
  const [budgetSyncNotice, setBudgetSyncNotice] = useState<string | null>(null);
  const [showAddExpensePanel, setShowAddExpensePanel] = useState(false);
  const [addExpenseMode, setAddExpenseMode] = useState<'from_fund' | 'manual'>('from_fund');
  const [pickerFundId, setPickerFundId] = useState('');
  const [manualGroupTitle, setManualGroupTitle] = useState('');

  const totalIncome = useMemo(() => computeProposalTotalIncome(form), [form.incomeItems]);
  const totalExpense = useMemo(() => computeProposalTotalExpense(form), [form.expenseGroups]);
  const grandAvg = useMemo(() => computeProposalGrandAveragePercent(form), [form.activities]);

  const projectBudgetGroups = useMemo<ProjectAnnualBudgetGroup[]>(() => {
    const map = new Map<string, { fiscalYear: string; projectName: string; funds: FiscalFundBudget[] }>();

    for (const f of funds || []) {
      const fy = f.fiscalYear || '2569';
      const proj = normalizeFundProjectCategory(f.category);
      const key = makeProjectBudgetKey(fy, proj);
      const bucket = map.get(key) || { fiscalYear: fy, projectName: proj, funds: [] };
      bucket.funds.push(f);
      map.set(key, bucket);
    }

    if (projectAnnualBudgetCaps) {
      for (const [fy, byProject] of Object.entries(projectAnnualBudgetCaps)) {
        if (!byProject || typeof byProject !== 'object') continue;
        for (const projName of Object.keys(byProject)) {
          const cleanProj = normalizeFundProjectCategory(projName);
          const key = makeProjectBudgetKey(fy, cleanProj);
          if (!map.has(key)) {
            map.set(key, { fiscalYear: fy, projectName: cleanProj, funds: [] });
          }
        }
      }
    }

    const capState = { funds, annualBudgetCaps, projectAnnualBudgetCaps };
    const list: ProjectAnnualBudgetGroup[] = Array.from(map.entries()).map(([key, bucket]) => {
      const sortedFunds = [...bucket.funds].sort((a, b) =>
        a.code.localeCompare(b.code, 'th', { numeric: true })
      );
      const totalAllocated = Number(
        sortedFunds.reduce((s, f) => s + Number(f.allocatedAmount || 0), 0).toFixed(2)
      );
      const totalCommitted = Number(
        sortedFunds.reduce((s, f) => s + Number(f.committedAmount || 0), 0).toFixed(2)
      );
      const totalSpent = Number(
        sortedFunds.reduce((s, f) => s + Number(f.spentAmount || 0), 0).toFixed(2)
      );
      const annualCap = getProjectAnnualBudgetCap(capState, bucket.fiscalYear, bucket.projectName);
      const totalRemaining = Number((totalAllocated - totalCommitted - totalSpent).toFixed(2));
      return {
        key,
        fiscalYear: bucket.fiscalYear,
        projectName: bucket.projectName,
        funds: sortedFunds,
        annualCap,
        totalAllocated,
        totalCommitted,
        totalSpent,
        totalRemaining
      };
    });

    const targetTitle = (form.title || '').trim();
    const targetFy = (form.fiscalYear || '').trim();
    return list.sort((a, b) => {
      const aExact = (a.projectName === targetTitle ? 2 : 0) + (a.fiscalYear === targetFy ? 1 : 0);
      const bExact = (b.projectName === targetTitle ? 2 : 0) + (b.fiscalYear === targetFy ? 1 : 0);
      if (bExact !== aExact) return bExact - aExact;
      if (b.fiscalYear !== a.fiscalYear) return b.fiscalYear.localeCompare(a.fiscalYear, 'th', { numeric: true });
      return a.projectName.localeCompare(b.projectName, 'th');
    });
  }, [funds, annualBudgetCaps, projectAnnualBudgetCaps, form.title, form.fiscalYear]);

  const selectedProjectBudget = useMemo<ProjectAnnualBudgetGroup | undefined>(() => {
    if (!form.linkedFundId && !form.linkedFundName) return undefined;
    const byKey = projectBudgetGroups.find((g) => g.key === form.linkedFundId);
    if (byKey) return byKey;

    const legacyFund = funds.find(
      (f) => f.id === form.linkedFundId || (form.linkedFundCode && f.code === form.linkedFundCode)
    );
    if (legacyFund) {
      const resolvedKey = makeProjectBudgetKey(
        legacyFund.fiscalYear || form.fiscalYear || '2569',
        normalizeFundProjectCategory(legacyFund.category)
      );
      return projectBudgetGroups.find((g) => g.key === resolvedKey);
    }

    if (form.linkedFundName) {
      return projectBudgetGroups.find(
        (g) =>
          g.projectName === form.linkedFundName &&
          (!form.fiscalYear || g.fiscalYear === form.fiscalYear)
      );
    }
    return undefined;
  }, [projectBudgetGroups, funds, form.linkedFundId, form.linkedFundCode, form.linkedFundName, form.fiscalYear]);

  const selectedProjectBudgetLimit = useMemo(() => {
    if (!selectedProjectBudget) return null;
    return selectedProjectBudget.totalAllocated > 0
      ? selectedProjectBudget.totalAllocated
      : selectedProjectBudget.annualCap;
  }, [selectedProjectBudget]);

  const isOverFundBalance =
    selectedProjectBudgetLimit !== null && totalExpense > selectedProjectBudgetLimit;

  const availableFundsForExpensePicker = useMemo(() => {
    if (selectedProjectBudget && selectedProjectBudget.funds.length > 0) {
      return selectedProjectBudget.funds;
    }
    const fy = (form.fiscalYear || '').trim();
    const byFy = (funds || [])
      .filter((f) => !fy || f.fiscalYear === fy)
      .sort((a, b) => a.code.localeCompare(b.code, 'th', { numeric: true }));
    if (byFy.length > 0) return byFy;
    return [...(funds || [])].sort((a, b) => {
      if (b.fiscalYear !== a.fiscalYear) {
        return b.fiscalYear.localeCompare(a.fiscalYear, 'th', { numeric: true });
      }
      return a.code.localeCompare(b.code, 'th', { numeric: true });
    });
  }, [selectedProjectBudget, funds, form.fiscalYear]);

  const selectedPickerFund = useMemo(
    () =>
      availableFundsForExpensePicker.find((f) => f.id === pickerFundId) ||
      availableFundsForExpensePicker[0],
    [availableFundsForExpensePicker, pickerFundId]
  );

  const selectedPickerFundPreview = useMemo(() => {
    if (!selectedPickerFund) return null;
    return buildExpenseRowsForFund(
      selectedPickerFund,
      selectedPickerFund.fiscalYear || form.fiscalYear || '2569',
      purchaseOrders,
      0,
      1
    );
  }, [selectedPickerFund, form.fiscalYear, purchaseOrders]);

  const toggleIdInArray = (field: keyof ProjectProposal, id: string) => {
    setForm((prev) => {
      const current = Array.isArray(prev[field]) ? (prev[field] as string[]) : [];
      const exists = current.includes(id);
      return {
        ...prev,
        [field]: exists ? current.filter((x) => x !== id) : [...current, id]
      };
    });
  };

  const handleSelectPlanProject = (catalogId: string) => {
    if (!catalogId) {
      setForm((prev) => ({ ...prev, catalogProjectId: '' }));
      setAutoFillNotice(null);
      return;
    }
    const item = SCHOOL_PLAN_PROJECTS_2569_2571.find((p) => p.id === catalogId);
    if (!item) return;

    const fy = form.fiscalYear || '2569';
    const bp = buildAutoPopulatedProjectBlueprint(item, fy);
    const ts = Date.now();

    const generatedActivities: ProjectActivityBlock[] = bp.activities.map((act, aIdx) => ({
      id: `act_${ts}_${aIdx + 1}`,
      activityNo: act.activityNo,
      title: act.title,
      evaluationTools: act.evaluationTools,
      durationText: bp.supportDuration,
      locationText: bp.supportLocation,
      responsibleText: form.responsibleName || '',
      objectives: act.objectives.map((obj, oIdx) => ({
        id: `obj_${ts}_${aIdx + 1}_${oIdx + 1}`,
        text: obj.text,
        targetPercentOverride: obj.targetPercentOverride,
        krLinks: obj.krRefs.map((ref, kIdx) => ({
          id: `krl_${ts}_${aIdx + 1}_${oIdx + 1}_${kIdx + 1}`,
          objectiveCode: ref.objectiveCode,
          objectiveTitle: ref.objectiveTitle,
          krCode: ref.krCode,
          krDescription: ref.krDescription,
          targetPercent: ref.targetPercent,
          rawTarget: ref.rawTarget,
          unit: ref.unit
        }))
      }))
    }));

    const generatedPdca = bp.pdcaPhases.map((ph, pIdx) => ({
      id: `pdca_${ph.phase.toLowerCase()}_${ts}_${pIdx}`,
      phase: ph.phase,
      phaseTitle: ph.phaseTitle,
      steps: [...ph.steps],
      scheduleText: ph.scheduleText
    }));

    setForm((prev) => ({
      ...prev,
      catalogProjectId: item.id,
      sequenceNo: String(item.orderNo),
      title: item.name,
      department: item.defaultDepartment,
      planLevel: item.level,
      missionIds: [...bp.missionIds],
      internalStandardsSummary: bp.internalStandardsSummary,
      iabCharacterIds: [...bp.iabCharacterIds],
      pattaniOpecStrategyIds: [...bp.pattaniOpecStrategyIds],
      opecStrategyIds: [...bp.opecStrategyIds],
      pattaniMoeStrategyIds: [...bp.pattaniMoeStrategyIds],
      onesqaStandardIds: [...bp.onesqaStandardIds],
      rationale: bp.rationale,
      activities: generatedActivities,
      pdcaPhases: generatedPdca,
      supportQuantitative: bp.supportQuantitative,
      supportQualitative: bp.supportQualitative,
      supportLocation: bp.supportLocation,
      supportDuration: bp.supportDuration,
      expectedBenefits: [...bp.expectedBenefits]
    }));

    const totalObjectives = generatedActivities.reduce((s, a) => s + a.objectives.length, 0);
    setAutoFillNotice(
      `จำลองข้อมูลอัตโนมัติสำหรับ "${item.name}" แล้ว: กำหนดความสอดคล้องเชิงนโยบายและมาตรฐานการศึกษา + หลักการและเหตุผล (ข้อ 1) + ${generatedActivities.length} กิจกรรม ${totalObjectives} วัตถุประสงค์พร้อมเชื่อม O/KR (ข้อ 2–3) + ขั้นตอน PDCA (ข้อ 4) + ข้อมูลสนับสนุนและประโยชน์ที่คาดว่าจะได้รับ (ข้อ 6–7) — สามารถแก้ไขเพิ่มเติมได้ทุกส่วน`
    );
  };

  const applyProjectBudgetSync = (group: ProjectAnnualBudgetGroup) => {
    const built = buildExpenseGroupsFromProjectBudget(group, purchaseOrders);
    const totalBudgetAmt = group.totalAllocated > 0 ? group.totalAllocated : group.annualCap;
    const codeSummary =
      group.funds.length > 0
        ? group.funds.map((f) => f.code).join(', ')
        : `งบโครงการ-${group.fiscalYear}`;

    setForm((prev) => {
      const hasNonZeroIncome = prev.incomeItems.some((inc) => Number(inc.amount || 0) > 0);
      const nextIncomeItems = hasNonZeroIncome
        ? prev.incomeItems
        : [
            {
              id: prev.incomeItems[0]?.id || `inc_${Date.now()}`,
              sourceLabel: `งบประมาณจากโรงเรียน (${group.projectName})`,
              amount: totalBudgetAmt
            }
          ];

      return {
        ...prev,
        linkedFundId: group.key,
        linkedFundCode: codeSummary,
        linkedFundName: group.projectName,
        incomeItems: nextIncomeItems,
        expenseGroups: built.groups.length > 0 ? built.groups : prev.expenseGroups
      };
    });

    if (group.funds.length > 0) {
      setBudgetSyncNotice(
        `เชื่อมโยงวงเงินจัดสรรรวมของ "${group.projectName}" (ปี ${group.fiscalYear}) แล้ว: ดึงชื่อหมวดงบประมาณ/ประเภทค่าใช้จ่ายอัตโนมัติ ${group.funds.length} หมวด${
          built.totalPulledItems > 0
            ? ` พร้อมดึงรายการทรัพยากรที่สั่งซื้ออัตโนมัติ ${built.totalPulledItems} รายการ`
            : ''
        }${
          built.hasBookSummary
            ? ' และสรุปยอดรวมค่าจัดซื้อหนังสือสำหรับหมวดค่าจัดซื้อหนังสือและทรัพยากร'
            : ''
        }`
      );
    } else {
      setBudgetSyncNotice(
        `เชื่อมโยง "${group.projectName}" (ปี ${group.fiscalYear}) แล้ว (ยังไม่มีหมวดงบประมาณย่อยในทะเบียนคุม สามารถเพิ่มหมวดรายจ่ายเองได้)`
      );
    }
  };

  const handleSelectProjectBudget = (groupKey: string) => {
    if (!groupKey) {
      setForm((prev) => ({
        ...prev,
        linkedFundId: '',
        linkedFundCode: '',
        linkedFundName: ''
      }));
      setBudgetSyncNotice(null);
      return;
    }
    const group = projectBudgetGroups.find((g) => g.key === groupKey);
    if (!group) return;
    applyProjectBudgetSync(group);
  };

  const handleOpenAddExpensePanel = () => {
    const unusedFund = availableFundsForExpensePicker.find(
      (f) => !form.expenseGroups.some((g) => g.groupTitle.includes(f.name))
    );
    const defaultFund = unusedFund || availableFundsForExpensePicker[0];
    setPickerFundId(defaultFund?.id || '');
    setManualGroupTitle('');
    setAddExpenseMode(availableFundsForExpensePicker.length > 0 ? 'from_fund' : 'manual');
    setShowAddExpensePanel(true);
  };

  const handleConfirmAddExpenseFromFund = () => {
    const targetFund = selectedPickerFund;
    if (!targetFund) return;
    const ts = Date.now();
    setForm((prev) => {
      const nextIdx = prev.expenseGroups.length + 1;
      const built = buildExpenseRowsForFund(
        targetFund,
        targetFund.fiscalYear || prev.fiscalYear || '2569',
        purchaseOrders,
        ts,
        nextIdx
      );
      return {
        ...prev,
        expenseGroups: [
          ...prev.expenseGroups,
          {
            id: `grp_${ts}`,
            groupTitle: `5.2.${nextIdx} ${targetFund.name}`,
            subHeading: `วงเงินจัดสรร ${formatThb(targetFund.allocatedAmount)} บาท`,
            items: built.items
          }
        ]
      };
    });
    setShowAddExpensePanel(false);
  };

  const handleConfirmAddExpenseManual = () => {
    const ts = Date.now();
    const customTitle = manualGroupTitle.trim();
    setForm((prev) => {
      const nextIdx = prev.expenseGroups.length + 1;
      const resolvedTitle = customTitle
        ? customTitle.startsWith('5.2.')
          ? customTitle
          : `5.2.${nextIdx} ${customTitle}`
        : `5.2.${nextIdx} หมวดรายจ่ายใหม่`;
      return {
        ...prev,
        expenseGroups: [
          ...prev.expenseGroups,
          {
            id: `grp_${ts}`,
            groupTitle: resolvedTitle,
            subHeading: '',
            items: [{ id: `exp_${ts}`, description: '', quantityText: '', amount: 0 }]
          }
        ]
      };
    });
    setManualGroupTitle('');
    setShowAddExpensePanel(false);
  };

  // Activity & Objective Handlers
  const addActivity = () => {
    const nextNo = (form.activities || []).length + 1;
    const newAct: ProjectActivityBlock = {
      id: `act_${Date.now()}`,
      activityNo: nextNo,
      title: `กิจกรรมที่ ${nextNo}`,
      evaluationTools: 'แบบสังเกตพฤติกรรม และแบบประเมินความพึงพอใจ',
      objectives: [
        {
          id: `obj_${Date.now()}`,
          text: '',
          krLinks: []
        }
      ]
    };
    setForm((prev) => ({ ...prev, activities: [...prev.activities, newAct] }));
  };

  const removeActivity = (actId: string) => {
    setForm((prev) => ({
      ...prev,
      activities: prev.activities
        .filter((a) => a.id !== actId)
        .map((a, idx) => ({ ...a, activityNo: idx + 1 }))
    }));
  };

  const updateActivity = (actId: string, patch: Partial<ProjectActivityBlock>) => {
    setForm((prev) => ({
      ...prev,
      activities: prev.activities.map((a) => (a.id === actId ? { ...a, ...patch } : a))
    }));
  };

  const addObjectiveToActivity = (actId: string) => {
    const newObj: ProjectObjectiveItem = {
      id: `obj_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      text: '',
      krLinks: []
    };
    setForm((prev) => ({
      ...prev,
      activities: prev.activities.map((a) =>
        a.id === actId ? { ...a, objectives: [...a.objectives, newObj] } : a
      )
    }));
  };

  const updateObjective = (actId: string, objId: string, patch: Partial<ProjectObjectiveItem>) => {
    setForm((prev) => ({
      ...prev,
      activities: prev.activities.map((a) =>
        a.id === actId
          ? {
              ...a,
              objectives: a.objectives.map((o) => (o.id === objId ? { ...o, ...patch } : o))
            }
          : a
      )
    }));
  };

  const removeObjective = (actId: string, objId: string) => {
    setForm((prev) => ({
      ...prev,
      activities: prev.activities.map((a) =>
        a.id === actId
          ? { ...a, objectives: a.objectives.filter((o) => o.id !== objId) }
          : a
      )
    }));
  };

  const addKrLinkToObjective = (actId: string, objId: string, link: ProjectObjectiveKrLink) => {
    setForm((prev) => ({
      ...prev,
      activities: prev.activities.map((a) =>
        a.id === actId
          ? {
              ...a,
              objectives: a.objectives.map((o) => {
                if (o.id !== objId) return o;
                const already = o.krLinks.some(
                  (l) => l.objectiveCode === link.objectiveCode && l.krCode === link.krCode
                );
                if (already) return o;
                return { ...o, krLinks: [...o.krLinks, link] };
              })
            }
          : a
      )
    }));
  };

  const removeKrLinkFromObjective = (actId: string, objId: string, linkId: string) => {
    setForm((prev) => ({
      ...prev,
      activities: prev.activities.map((a) =>
        a.id === actId
          ? {
              ...a,
              objectives: a.objectives.map((o) =>
                o.id === objId ? { ...o, krLinks: o.krLinks.filter((l) => l.id !== linkId) } : o
              )
            }
          : a
      )
    }));
  };

  const filteredObjectivesForPicker = useMemo(() => {
    const q = krSearch.trim().toLowerCase();
    return ALL_PLAN_OBJECTIVES.filter((o) => {
      if (o.level !== krFilterLevel) return false;
      if (!q) return true;
      return (
        o.code.toLowerCase().includes(q) ||
        o.title.toLowerCase().includes(q) ||
        o.keyResults.some(
          (k) => k.code.toLowerCase().includes(q) || k.description.toLowerCase().includes(q)
        )
      );
    });
  }, [krFilterLevel, krSearch]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    onSave({
      ...form,
      updatedAt: new Date().toISOString()
    });
  };

  const onesqaOptions =
    form.planLevel === 'ปฐมวัย'
      ? ONESQA_STANDARDS_2567_2571.ปฐมวัย
      : ONESQA_STANDARDS_2567_2571.ขั้นพื้นฐาน;

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Top Action Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            กลับรายการโครงการ
          </button>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
              แบบเสนอโครงการ — {form.title || 'โครงการใหม่'}
            </h2>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2 mt-0.5 tabular-nums">
              <span>ปีการศึกษา {form.fiscalYear}</span>
              <span aria-hidden="true">·</span>
              <span>งบประมาณรายจ่าย {formatThb(totalExpense)} บาท</span>
              <span aria-hidden="true">·</span>
              <span>ค่าเฉลี่ยเป้าหมายความสำเร็จ {grandAvg.toFixed(2)}%</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onPreviewPrint(form)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            ดูตัวอย่าง / พิมพ์ A4
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            บันทึกแบบเสนอโครงการ
          </button>
        </div>
      </div>

      {/* Step Navigation Bar */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700/70">
        {(
          [
            { id: 'general', label: '1. ข้อมูลทั่วไป & ความสอดคล้องนโยบาย', icon: FileText },
            { id: 'objectives', label: '2. หลักการ วัตถุประสงค์ (O/KR) & ผลลัพธ์', icon: Layers },
            { id: 'pdca_budget', label: '3. ขั้นตอน PDCA & งบประมาณ (เชื่อมกองทุน)', icon: Coins },
            { id: 'support_exec', label: '4. ข้อมูลสนับสนุน ประโยชน์ & ผู้บริหาร 5 ท่าน', icon: ClipboardCheck }
          ] as Array<{ id: FormStep; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = step === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStep(tab.id)}
              className={`flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* STEP 1: GENERAL & POLICY ALIGNMENT */}
      {step === 'general' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-800 pb-2">
              ส่วนหัวโครงการ (ตามมาตรฐานแผนพัฒนาฯ โรงเรียนอิบนูอัฟฟานบูรณวิทย์ 2569–2571)
            </h3>

            {/* Quick Plan Selector */}
            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-4 space-y-2.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                เลือกโครงการจากแผนพัฒนาคุณภาพการศึกษา 2569–2571 (สร้างความสอดคล้องเชิงนโยบาย กิจกรรม ข้อ 1–4 และข้อ 6–7 อัตโนมัติแล้วแก้ไขได้)
              </label>
              <select
                value={form.catalogProjectId || ''}
                onChange={(e) => handleSelectPlanProject(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">-- พิมพ์ชื่อโครงการเอง หรือเลือกจากแผนพัฒนาฯ 2569–2571 --</option>
                <optgroup label="ระดับปฐมวัย (20 โครงการ)">
                  {SCHOOL_PLAN_PROJECTS_2569_2571.filter((p) => p.level === 'ปฐมวัย').map((p) => (
                    <option key={p.id} value={p.id}>
                      ลำดับ {p.orderNo}. {p.name} (เป้าหมายปี 69: {p.target2569}%)
                    </option>
                  ))}
                </optgroup>
                <optgroup label="ระดับขั้นพื้นฐาน (24 โครงการ)">
                  {SCHOOL_PLAN_PROJECTS_2569_2571.filter((p) => p.level === 'ขั้นพื้นฐาน').map((p) => (
                    <option key={p.id} value={p.id}>
                      ลำดับ {p.orderNo}. {p.name} (เป้าหมายปี 69: {p.target2569}%)
                    </option>
                  ))}
                </optgroup>
              </select>
              {autoFillNotice && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-800 dark:text-emerald-200 leading-relaxed">
                  <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{autoFillNotice}</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ปีการศึกษา
                </label>
                <input
                  type="text"
                  value={form.fiscalYear}
                  onChange={(e) => setForm({ ...form, fiscalYear: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
                  required
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ลำดับที่โครงการ
                </label>
                <input
                  type="text"
                  value={form.sequenceNo}
                  onChange={(e) => setForm({ ...form, sequenceNo: e.target.value })}
                  placeholder="เช่น 17 หรือ 21"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div className="md:col-span-7">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ชื่อโครงการ *
                </label>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="ระบุชื่อโครงการ"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  required
                />
              </div>

              <div className="md:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ชื่อผู้รับผิดชอบโครงการ *
                </label>
                <input
                  type="text"
                  value={form.responsibleName}
                  onChange={(e) => setForm({ ...form, responsibleName: e.target.value })}
                  placeholder="เช่น นางสาวอารีนา แยนา"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  required
                />
              </div>
              <div className="md:col-span-5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ตำแหน่ง / ฝ่ายงาน
                </label>
                <input
                  type="text"
                  value={form.responsiblePosition}
                  onChange={(e) => setForm({ ...form, responsiblePosition: e.target.value })}
                  placeholder="เช่น บรรณารักษ์ ฝ่ายบริการจัดการทั่วไป"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  สถานะโครงการ
                </label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as ProjectStatus })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
              <div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">แผนก</div>
                <div className="flex flex-wrap gap-2">
                  {DEPARTMENTS.map((dept) => (
                    <label
                      key={dept}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                        form.department === dept
                          ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-400 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200 font-semibold'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="department"
                        checked={form.department === dept}
                        onChange={() => setForm({ ...form, department: dept })}
                        className="accent-indigo-600"
                      />
                      {dept}
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  ระดับแผนพัฒนาฯ
                </div>
                <div className="flex flex-wrap gap-2">
                  {PLAN_LEVELS.map((lvl) => (
                    <label
                      key={lvl}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                        form.planLevel === lvl
                          ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-400 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200 font-semibold'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="planLevel"
                        checked={form.planLevel === lvl}
                        onChange={() => setForm({ ...form, planLevel: lvl })}
                        className="accent-indigo-600"
                      />
                      {lvl}
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  ลักษณะโครงการ
                </div>
                <div className="flex flex-wrap gap-2">
                  {NATURES.map((nat) => (
                    <label
                      key={nat}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                        form.nature === nat
                          ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-400 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200 font-semibold'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="nature"
                        checked={form.nature === nat}
                        onChange={() => setForm({ ...form, nature: nat })}
                        className="accent-indigo-600"
                      />
                      {nat}
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Policy Alignment Checkboxes */}
          <div className="space-y-5 pt-4 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              ความสอดคล้องเชิงนโยบายและมาตรฐานการศึกษา
            </h3>

            {/* 1. Missions */}
            <div>
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                พันธกิจระดับองค์กร โรงเรียนอิบนูอัฟฟานบูรณวิทย์ (ข้อที่ 1–8)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {SCHOOL_MISSIONS.map((m) => {
                  const checked = form.missionIds.includes(m.id);
                  return (
                    <label
                      key={m.id}
                      className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700 text-slate-900 dark:text-white'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleIdInArray('missionIds', m.id)}
                        className="mt-0.5 accent-indigo-600"
                      />
                      <span>
                        <strong className="text-slate-900 dark:text-white">{m.code}:</strong> {m.title}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* 2. Internal Standards summary */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                มาตรฐานการประกันคุณภาพภายในสถานศึกษา (สรุปยุทธศาสตร์/ข้อที่สอดคล้อง)
              </label>
              <input
                type="text"
                value={form.internalStandardsSummary}
                onChange={(e) => setForm({ ...form, internalStandardsSummary: e.target.value })}
                placeholder="เช่น มาตรฐาน/ยุทธศาสตร์ที่ 1 (O4), ยุทธศาสตร์ที่ 2 (O9, O15), ยุทธศาสตร์ที่ 3 (O14, O20)"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>

            {/* 3. IAB Character */}
            <div>
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                คุณลักษณะอันพึงประสงค์ของผู้เรียน ตาม IAB Character "GROW to be SMART"
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {IAB_CHARACTERS.map((ch) => {
                  const checked = form.iabCharacterIds.includes(ch.id);
                  return (
                    <label
                      key={ch.id}
                      className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700 text-slate-900 dark:text-white'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleIdInArray('iabCharacterIds', ch.id)}
                        className="mt-0.5 accent-emerald-600"
                      />
                      <span>
                        <strong className="text-slate-900 dark:text-white">
                          {ch.letter} — {ch.nameEn}
                        </strong>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          {ch.nameTh} ({ch.group})
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* 4. External Strategies & ONESQA */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  ยุทธศาสตร์ สช.จ.ปัตตานี (พ.ศ. 2566–2570)
                </div>
                {PATTANI_OPEC_STRATEGIES_2566_2570.map((s) => (
                  <label key={s.id} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.pattaniOpecStrategyIds.includes(s.id)}
                      onChange={() => toggleIdInArray('pattaniOpecStrategyIds', s.id)}
                      className="mt-0.5 accent-indigo-600"
                    />
                    <span>
                      <strong>{s.code}:</strong> {s.title}
                    </span>
                  </label>
                ))}
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  ยุทธศาสตร์สำนักงานคณะกรรมการส่งเสริมการศึกษาเอกชน สช. (พ.ศ. 2566–2570)
                </div>
                {OPEC_STRATEGIES_2566_2570.map((s) => (
                  <label key={s.id} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.opecStrategyIds.includes(s.id)}
                      onChange={() => toggleIdInArray('opecStrategyIds', s.id)}
                      className="mt-0.5 accent-indigo-600"
                    />
                    <span>
                      <strong>{s.code}:</strong> {s.title}
                    </span>
                  </label>
                ))}
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  ยุทธศาสตร์ ศธจ.ปัตตานี (พ.ศ. 2566–2570)
                </div>
                {PATTANI_MOE_STRATEGIES_2566_2570.map((s) => (
                  <label key={s.id} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.pattaniMoeStrategyIds.includes(s.id)}
                      onChange={() => toggleIdInArray('pattaniMoeStrategyIds', s.id)}
                      className="mt-0.5 accent-indigo-600"
                    />
                    <span>
                      <strong>{s.code}:</strong> {s.title}
                    </span>
                  </label>
                ))}
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  มาตรฐานการประกันคุณภาพภายนอก สมศ. (พ.ศ. 2567–2571)
                </div>
                {onesqaOptions.map((s) => (
                  <label key={s.id} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.onesqaStandardIds.includes(s.id)}
                      onChange={() => toggleIdInArray('onesqaStandardIds', s.id)}
                      className="mt-0.5 accent-indigo-600"
                    />
                    <span>
                      <strong>{s.code}:</strong> {s.title}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: RATIONALE, OBJECTIVES (O/KR) & SUCCESS TABLE */}
      {step === 'objectives' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              1. หลักการและเหตุผล
            </h3>
            <textarea
              rows={7}
              value={form.rationale}
              onChange={(e) => setForm({ ...form, rationale: e.target.value })}
              placeholder="ระบุหลักการและเหตุผลของโครงการ (แยกย่อหน้าด้วยการขึ้นบรรทัดใหม่)"
              className="w-full px-3.5 py-2.5 text-xs leading-relaxed rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  2. วัตถุประสงค์การดำเนินงาน (เชื่อมโยง O / KR) และ 3. ผลลัพธ์ความสำเร็จระดับกิจกรรม
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  ค่าเฉลี่ยความสำเร็จรวมทั้งโครงการ: <strong className="text-indigo-700 dark:text-indigo-300">{grandAvg.toFixed(2)}%</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={addActivity}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                เพิ่มกิจกรรม
              </button>
            </div>

            {form.activities.map((act) => {
              const actAvg = computeActivityAveragePercent(act);
              return (
                <div
                  key={act.id}
                  className="border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-4 bg-slate-50/40 dark:bg-slate-950/30"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 flex-1 min-w-[260px]">
                      <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 whitespace-nowrap">
                        กิจกรรมที่ {act.activityNo}
                      </span>
                      <input
                        type="text"
                        value={act.title}
                        onChange={(e) => updateActivity(act.id, { title: e.target.value })}
                        placeholder="ชื่อกิจกรรม..."
                        className="flex-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div className="flex items-center gap-3 text-xs tabular-nums">
                      <span className="text-slate-600 dark:text-slate-400">
                        ค่าเฉลี่ยกิจกรรม: <strong className="text-slate-900 dark:text-white">{actAvg.toFixed(2)}%</strong>
                      </span>
                      {form.activities.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeActivity(act.id)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg"
                          title="ลบกิจกรรม"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Objectives within activity */}
                  <div className="space-y-3">
                    {act.objectives.map((obj, oIdx) => {
                      const objPct = computeObjectiveTargetPercent(obj);
                      return (
                        <div
                          key={obj.id}
                          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-start gap-2">
                            <span className="text-xs font-bold text-slate-500 pt-2">
                              {oIdx + 1}.
                            </span>
                            <textarea
                              rows={2}
                              value={obj.text}
                              onChange={(e) =>
                                updateObjective(act.id, obj.id, { text: e.target.value })
                              }
                              placeholder="ระบุวัตถุประสงค์ของกิจกรรม..."
                              className="flex-1 min-w-[240px] px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                            />
                            <div className="w-28">
                              <label className="block text-[11px] text-slate-500 mb-0.5">
                                เป้าหมาย (%)
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min={0}
                                max={100}
                                value={obj.targetPercentOverride ?? objPct}
                                onChange={(e) =>
                                  updateObjective(act.id, obj.id, {
                                    targetPercentOverride:
                                      e.target.value === '' ? undefined : Number(e.target.value)
                                  })
                                }
                                className="w-full px-2.5 py-1.5 text-xs text-right tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => removeObjective(act.id, obj.id)}
                              className="p-1.5 mt-4 text-slate-400 hover:text-rose-600 rounded"
                              title="ลบวัตถุประสงค์"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {/* Linked O / KR list */}
                          <div className="pl-5 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                ความสอดคล้องวัตถุประสงค์ (O) และผลลัพธ์สำคัญ (KR) ตามแผนฯ 2569:
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setKrFilterLevel(form.planLevel === 'ปฐมวัย' ? 'ปฐมวัย' : 'ขั้นพื้นฐาน');
                                  setKrSearch('');
                                  setKrPickerTarget({ actId: act.id, objId: obj.id });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-indigo-200 dark:border-indigo-800 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 whitespace-nowrap"
                              >
                                <BookOpen className="w-3 h-3" />
                                เลือก O / KR จากแผนฯ 2569
                              </button>
                            </div>
                            {obj.krLinks.length === 0 ? (
                              <div className="text-[11px] text-slate-400">
                                ยังไม่ได้เลือก O / KR (คลิกปุ่มด้านขวาเพื่อดึงจากฐานข้อมูลแผนพัฒนาฯ)
                              </div>
                            ) : (
                              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                                {obj.krLinks.map((lnk) => (
                                  <div
                                    key={lnk.id}
                                    className="px-3 py-2 flex items-start justify-between gap-3 text-[11px]"
                                  >
                                    <div>
                                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                                        {lnk.objectiveCode} · {lnk.krCode} (เป้าหมาย:{' '}
                                        {lnk.unit === 'level5'
                                          ? `ระดับ ${lnk.rawTarget.toFixed(2)}`
                                          : `ร้อยละ ${lnk.targetPercent.toFixed(2)}`}
                                        )
                                      </div>
                                      <div className="text-slate-600 dark:text-slate-400">
                                        {lnk.krDescription}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => removeKrLinkFromObjective(act.id, obj.id, lnk.id)}
                                      className="text-slate-400 hover:text-rose-600 p-1 shrink-0"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => addObjectiveToActivity(act.id)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      เพิ่มวัตถุประสงค์ในกิจกรรมที่ {act.activityNo}
                    </button>
                  </div>

                  {/* Evaluation tools */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      เครื่องมือประเมินความสำเร็จ (สำหรับตารางข้อ 3)
                    </label>
                    <input
                      type="text"
                      value={act.evaluationTools}
                      onChange={(e) => updateActivity(act.id, { evaluationTools: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* STEP 3: PDCA & BUDGET LINKED TO ANNUAL FUNDS */}
      {step === 'pdca_budget' && (
        <div className="space-y-5">
          {/* Section 4: PDCA */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              4. ขั้นตอนการดำเนินงานตามวงจรคุณภาพ (PDCA)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {form.pdcaPhases.map((phase) => (
                <div
                  key={phase.id}
                  className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      {phase.phaseTitle}
                    </span>
                    <input
                      type="text"
                      value={phase.scheduleText}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          pdcaPhases: prev.pdcaPhases.map((p) =>
                            p.id === phase.id ? { ...p, scheduleText: e.target.value } : p
                          )
                        }))
                      }
                      placeholder="ระยะเวลาดำเนินการ..."
                      className="w-52 px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>
                  <textarea
                    rows={4}
                    value={phase.steps.join('\n')}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        pdcaPhases: prev.pdcaPhases.map((p) =>
                          p.id === phase.id ? { ...p, steps: e.target.value.split('\n') } : p
                        )
                      }))
                    }
                    placeholder="ระบุขั้นตอนย่อย (1 บรรทัดต่อ 1 ข้อ)"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Section 5: Budget + Annual Fund Link */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                5. ข้อมูลงบประมาณ และเชื่อมโยงวงเงินงบประมาณประจำปี
              </h3>
              <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                รายรับรวม: <strong className="text-emerald-700 dark:text-emerald-400">{formatThb(totalIncome)}</strong> บาท · รายจ่ายรวม:{' '}
                <strong className="text-indigo-700 dark:text-indigo-300">{formatThb(totalExpense)}</strong> บาท ({numberToThaiBahtText(totalExpense)})
              </div>
            </div>

            {/* Annual Budget Project Selector & Live Total Allocation Check */}
            <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  เชื่อมโยงรหัสกองทุน / วงเงินงบประมาณประจำปีของโครงการ (ดึงจากวงเงินจัดสรรรวมทั้งหมดของโครงการในเมนูควบคุมวงเงินงบประมาณประจำปี)
                </label>
                {selectedProjectBudget && (
                  <button
                    type="button"
                    onClick={() => applyProjectBudgetSync(selectedProjectBudget)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    ดึงหมวดงบและรายการสั่งซื้อซ้ำ
                  </button>
                )}
              </div>
              <select
                value={selectedProjectBudget?.key || ''}
                onChange={(e) => handleSelectProjectBudget(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              >
                <option value="">-- ไม่ผูกวงเงินงบประมาณ หรือเลือกโครงการจากทะเบียนคุมวงเงินงบประมาณประจำปี --</option>
                {projectBudgetGroups.map((g) => (
                  <option key={g.key} value={g.key}>
                    {g.projectName} (ปีงบประมาณ {g.fiscalYear} · {g.funds.length} หมวด) — วงเงินจัดสรรรวม {formatThb(g.totalAllocated)} บาท | เพดานงบ {formatThb(g.annualCap)} | คงเหลือ {formatThb(g.totalRemaining)} บาท
                  </option>
                ))}
              </select>

              {selectedProjectBudget && selectedProjectBudgetLimit !== null && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs tabular-nums ${
                    isOverFundBalance
                      ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                      : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {isOverFundBalance ? (
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {isOverFundBalance
                        ? `คำเตือน: งบเสนอขอโครงการ (${formatThb(totalExpense)} บาท) เกินวงเงินจัดสรรรวมของโครงการ (${formatThb(selectedProjectBudgetLimit)} บาท)`
                        : `ผ่านเกณฑ์วงเงิน: วงเงินจัดสรรรวมทั้งหมดของโครงการ "${selectedProjectBudget.projectName}" (${formatThb(selectedProjectBudgetLimit)} บาท) เพียงพอสำหรับโครงการนี้`}
                    </span>
                  </div>
                  <span className="font-semibold">
                    เพดานงบ {formatThb(selectedProjectBudget.annualCap)} · จัดสรรรวม {formatThb(selectedProjectBudget.totalAllocated)} · ใช้/ผูกพัน {formatThb(selectedProjectBudget.totalSpent + selectedProjectBudget.totalCommitted)} · คงเหลือ {formatThb(selectedProjectBudget.totalRemaining)}
                  </span>
                </div>
              )}

              {budgetSyncNotice && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-[11px] text-indigo-800 dark:text-indigo-200 leading-relaxed">
                  <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 text-indigo-600 dark:text-indigo-400" />
                  <span>{budgetSyncNotice}</span>
                </div>
              )}
            </div>

            {/* 5.1 Income */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">5.1 งบประมาณรายรับ</div>
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      incomeItems: [
                        ...prev.incomeItems,
                        { id: `inc_${Date.now()}`, sourceLabel: 'งบประมาณจากโรงเรียน', amount: 0 }
                      ]
                    }))
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" /> เพิ่มแหล่งรายรับ
                </button>
              </div>
              <div className="space-y-2">
                {form.incomeItems.map((inc, idx) => (
                  <div key={inc.id} className="flex items-center gap-2">
                    <span className="text-xs text-slate-500 w-6 text-right">{idx + 1}.</span>
                    <input
                      type="text"
                      value={inc.sourceLabel}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          incomeItems: prev.incomeItems.map((x) =>
                            x.id === inc.id ? { ...x, sourceLabel: e.target.value } : x
                          )
                        }))
                      }
                      placeholder="งบประมาณจากโรงเรียน / งบจากขอความอนุเคราะห์ / อื่นๆ"
                      className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                    <input
                      type="number"
                      step="0.01"
                      value={inc.amount}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          incomeItems: prev.incomeItems.map((x) =>
                            x.id === inc.id ? { ...x, amount: Number(e.target.value) || 0 } : x
                          )
                        }))
                      }
                      className="w-36 px-3 py-1.5 text-xs text-right tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          incomeItems: prev.incomeItems.filter((x) => x.id !== inc.id)
                        }))
                      }
                      className="p-1.5 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* 5.2 Expense Groups */}
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    5.2 งบประมาณรายจ่าย (จัดกลุ่มตามหมวดงบประมาณ / ประเภทค่าใช้จ่าย)
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    เลือกเพิ่มหมวดรายจ่ายได้ 2 แบบ: ดึงจากหมวดงบประมาณ/ประเภทค่าใช้จ่ายพร้อมรายการสั่งซื้ออัตโนมัติ (หมวดค่าจัดซื้อหนังสือและทรัพยากรจะแสดงยอดรวมค่าจัดซื้อหนังสือ) หรือเพิ่มรายการเอง
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleOpenAddExpensePanel}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" /> เพิ่มหมวดรายจ่าย
                </button>
              </div>

              {showAddExpensePanel && (
                <div className="bg-slate-50 dark:bg-slate-800/60 border border-indigo-200 dark:border-indigo-800/80 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      เพิ่มหมวดรายจ่าย (ข้อ 5.2.{form.expenseGroups.length + 1}) — เลือกรูปแบบการเพิ่ม
                    </span>
                    <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setAddExpenseMode('from_fund')}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                          addExpenseMode === 'from_fund'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        เลือกจากหมวดงบประมาณ / ประเภทค่าใช้จ่าย
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddExpenseMode('manual')}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                          addExpenseMode === 'manual'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        เพิ่มรายการเอง
                      </button>
                    </div>
                  </div>

                  {addExpenseMode === 'from_fund' ? (
                    <div className="space-y-2.5">
                      {availableFundsForExpensePicker.length === 0 ? (
                        <div className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
                          ยังไม่มีหมวดงบประมาณ/ประเภทค่าใช้จ่ายในระบบ กรุณาเพิ่มหมวดงบประมาณก่อน หรือสลับไปโหมด "เพิ่มรายการเอง"
                        </div>
                      ) : (
                        <>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                              เลือกหมวดงบประมาณ / ประเภทค่าใช้จ่าย *
                            </label>
                            <select
                              value={selectedPickerFund?.id || ''}
                              onChange={(e) => setPickerFundId(e.target.value)}
                              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                            >
                              {availableFundsForExpensePicker.map((f) => {
                                const alreadyAdded = form.expenseGroups.some((g) =>
                                  g.groupTitle.includes(f.name)
                                );
                                return (
                                  <option key={f.id} value={f.id}>
                                    [{f.code}] {f.name} (ปี {f.fiscalYear}) — วงเงินจัดสรร {formatThb(f.allocatedAmount)} บาท{alreadyAdded ? ' · เพิ่มแล้ว' : ''}
                                  </option>
                                );
                              })}
                            </select>
                          </div>

                          {selectedPickerFund && selectedPickerFundPreview && (
                            <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-300 tabular-nums">
                              <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                              <div>
                                {selectedPickerFundPreview.isBookSummary ? (
                                  <span>
                                    หมวด <strong>{selectedPickerFund.name}</strong>: จะแสดงยอดรวมค่าจัดซื้อหนังสือทั้งหมด{' '}
                                    <strong className="text-indigo-700 dark:text-indigo-300">
                                      {formatThb(selectedPickerFundPreview.summaryAmount)} บาท
                                    </strong>{' '}
                                    ({selectedPickerFundPreview.items[0]?.quantityText})
                                  </span>
                                ) : selectedPickerFundPreview.pulledCount > 0 ? (
                                  <span>
                                    จะดึงรายการทรัพยากรที่สั่งซื้อของหมวด <strong>{selectedPickerFund.name}</strong> มาใส่อัตโนมัติ{' '}
                                    <strong className="text-indigo-700 dark:text-indigo-300">
                                      {selectedPickerFundPreview.pulledCount} รายการ
                                    </strong>{' '}
                                    (รวม {formatThb(selectedPickerFundPreview.summaryAmount)} บาท)
                                  </span>
                                ) : (
                                  <span>
                                    หมวด <strong>{selectedPickerFund.name}</strong> ยังไม่มีรายการสั่งซื้อ ระบบจะสร้างชื่อหมวดพร้อมแถวว่างเพื่อให้กรอกรายละเอียดเพิ่มได้ทันที
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                        </>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowAddExpensePanel(false)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          ยกเลิก
                        </button>
                        <button
                          type="button"
                          disabled={!selectedPickerFund}
                          onClick={handleConfirmAddExpenseFromFund}
                          className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" /> เพิ่มหมวดจากงบประมาณนี้
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          ชื่อหมวดรายจ่าย (ระบบจะเติมลำดับ 5.2.{form.expenseGroups.length + 1} ให้อัตโนมัติ)
                        </label>
                        <input
                          type="text"
                          value={manualGroupTitle}
                          onChange={(e) => setManualGroupTitle(e.target.value)}
                          placeholder="เช่น ค่าวัสดุจัดกิจกรรมส่งเสริมการอ่าน หรือ ค่าตอบแทนวิทยากร"
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowAddExpensePanel(false)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          ยกเลิก
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmAddExpenseManual}
                          className="px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" /> เพิ่มหมวดรายจ่ายเอง
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {form.expenseGroups.map((grp) => {
                const subTotal = grp.items.reduce((s, r) => s + (Number(r.amount) || 0), 0);
                return (
                  <div
                    key={grp.id}
                    className="border border-slate-200 dark:border-slate-700 rounded-lg p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={grp.groupTitle}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            expenseGroups: prev.expenseGroups.map((g) =>
                              g.id === grp.id ? { ...g, groupTitle: e.target.value } : g
                            )
                          }))
                        }
                        className="flex-1 min-w-[220px] px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      />
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                        รวมหมวด: {formatThb(subTotal)} บาท
                      </span>
                      {form.expenseGroups.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              expenseGroups: prev.expenseGroups.filter((g) => g.id !== grp.id)
                            }))
                          }
                          className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="space-y-2">
                      {grp.items.map((item) => (
                        <div key={item.id} className="grid grid-cols-12 gap-2 items-center">
                          <input
                            type="text"
                            value={item.description}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                expenseGroups: prev.expenseGroups.map((g) =>
                                  g.id === grp.id
                                    ? {
                                        ...g,
                                        items: g.items.map((r) =>
                                          r.id === item.id ? { ...r, description: e.target.value } : r
                                        )
                                      }
                                    : g
                                )
                              }))
                            }
                            placeholder="รายละเอียดรายการรายจ่าย..."
                            className="col-span-7 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                          />
                          <input
                            type="text"
                            value={item.quantityText}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                expenseGroups: prev.expenseGroups.map((g) =>
                                  g.id === grp.id
                                    ? {
                                        ...g,
                                        items: g.items.map((r) =>
                                          r.id === item.id ? { ...r, quantityText: e.target.value } : r
                                        )
                                      }
                                    : g
                                )
                              }))
                            }
                            placeholder="จำนวน/หน่วย"
                            className="col-span-2 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                          />
                          <input
                            type="number"
                            step="0.01"
                            value={item.amount}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                expenseGroups: prev.expenseGroups.map((g) =>
                                  g.id === grp.id
                                    ? {
                                        ...g,
                                        items: g.items.map((r) =>
                                          r.id === item.id
                                            ? { ...r, amount: Number(e.target.value) || 0 }
                                            : r
                                        )
                                      }
                                    : g
                                )
                              }))
                            }
                            className="col-span-2 px-2.5 py-1.5 text-xs text-right tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                expenseGroups: prev.expenseGroups.map((g) =>
                                  g.id === grp.id
                                    ? { ...g, items: g.items.filter((r) => r.id !== item.id) }
                                    : g
                                )
                              }))
                            }
                            className="col-span-1 p-1.5 text-slate-400 hover:text-rose-600 justify-self-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          expenseGroups: prev.expenseGroups.map((g) =>
                            g.id === grp.id
                              ? {
                                  ...g,
                                  items: [
                                    ...g.items,
                                    {
                                      id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                                      description: '',
                                      quantityText: '',
                                      amount: 0
                                    }
                                  ]
                                }
                              : g
                          )
                        }))
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      <Plus className="w-3 h-3" /> เพิ่มรายการในหมวดนี้
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: SUPPORT INFO, BENEFITS & 5 EXECUTIVES */}
      {step === 'support_exec' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                6. ข้อมูลสนับสนุนการดำเนินงาน และ 7. ประโยชน์ที่คาดว่าจะได้รับ
              </h3>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    supportQuantitative: formatBudgetBaselineTargetText(prev.planLevel)
                  }))
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 whitespace-nowrap"
              >
                <Users className="w-3.5 h-3.5" />
                ดึงสถิตินักเรียนปีฐาน (844 คน / บุคลากร 82 คน)
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  กลุ่มเป้าหมาย (เชิงปริมาณ)
                </label>
                <textarea
                  rows={3}
                  value={form.supportQuantitative}
                  onChange={(e) => setForm({ ...form, supportQuantitative: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  กลุ่มเป้าหมาย (เชิงคุณภาพ)
                </label>
                <textarea
                  rows={3}
                  value={form.supportQualitative}
                  onChange={(e) => setForm({ ...form, supportQualitative: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  สถานที่ดำเนินการ
                </label>
                <input
                  type="text"
                  value={form.supportLocation}
                  onChange={(e) => setForm({ ...form, supportLocation: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ระยะเวลาดำเนินการ
                </label>
                <input
                  type="text"
                  value={form.supportDuration}
                  onChange={(e) => setForm({ ...form, supportDuration: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                7. ประโยชน์ที่คาดว่าจะได้รับ (1 บรรทัดต่อ 1 ข้อ)
              </label>
              <textarea
                rows={4}
                value={form.expectedBenefits.join('\n')}
                onChange={(e) =>
                  setForm({ ...form, expectedBenefits: e.target.value.split('\n') })
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>

            <div className="w-60">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                วันที่เสนอโครงการ (ผู้รับผิดชอบโครงการ)
              </label>
              <input
                type="date"
                value={form.proposerSignedDate}
                onChange={(e) => setForm({ ...form, proposerSignedDate: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          {/* Section 8: Executive Approvals (5 Executives — Editable Name, Position & Role) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  8. ความคิดเห็นคณะผู้บริหารลงนาม (สามารถแก้ไขบทบาท ชื่อ-สกุล และตำแหน่งผู้ลงนามได้)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  ชื่อและตำแหน่งที่แก้ไขจะถูกนำไปแสดงในหน้า 8. ความคิดเห็นคณะผู้บริหาร ของเอกสาร A4 โดยอัตโนมัติ
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const defaults = createDefaultExecutiveApprovals();
                  setForm((prev) => ({
                    ...prev,
                    executiveApprovals: defaults.map((def) => {
                      const existing = prev.executiveApprovals.find((a) => a.roleKey === def.roleKey);
                      return {
                        ...def,
                        decision: existing?.decision || 'pending',
                        reason: existing?.reason || '',
                        signedDate: existing?.signedDate || ''
                      };
                    })
                  }));
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                รีเซ็ตรายชื่อมาตรฐาน 5 ท่าน
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {form.executiveApprovals.map((exec, idx) => (
                <div
                  key={exec.roleKey}
                  className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2.5 bg-slate-50/40 dark:bg-slate-950/30"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                        บทบาทการลงนาม ({idx + 1}/5)
                      </label>
                      <input
                        type="text"
                        value={exec.roleLabel}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            executiveApprovals: prev.executiveApprovals.map((a) =>
                              a.roleKey === exec.roleKey ? { ...a, roleLabel: e.target.value } : a
                            )
                          }))
                        }
                        placeholder="เช่น ผู้ตรวจสอบโครงการ"
                        className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                        ชื่อ-สกุลผู้ลงนาม
                      </label>
                      <input
                        type="text"
                        value={exec.fullName}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            executiveApprovals: prev.executiveApprovals.map((a) =>
                              a.roleKey === exec.roleKey ? { ...a, fullName: e.target.value } : a
                            )
                          }))
                        }
                        placeholder="ระบุชื่อ-นามสกุล"
                        className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                      ตำแหน่ง
                    </label>
                    <input
                      type="text"
                      value={exec.position}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          executiveApprovals: prev.executiveApprovals.map((a) =>
                            a.roleKey === exec.roleKey ? { ...a, position: e.target.value } : a
                          )
                        }))
                      }
                      placeholder="ระบุตำแหน่งผู้ลงนาม"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={exec.decision}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          executiveApprovals: prev.executiveApprovals.map((a) =>
                            a.roleKey === exec.roleKey
                              ? { ...a, decision: e.target.value as 'pending' | 'approved' | 'rejected' }
                              : a
                          )
                        }))
                      }
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    >
                      <option value="pending">รอพิจารณา</option>
                      <option value="approved">เห็นควรอนุมัติ</option>
                      <option value="rejected">เห็นควรไม่อนุมัติ</option>
                    </select>
                    <input
                      type="date"
                      value={exec.signedDate}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          executiveApprovals: prev.executiveApprovals.map((a) =>
                            a.roleKey === exec.roleKey ? { ...a, signedDate: e.target.value } : a
                          )
                        }))
                      }
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>
                  <input
                    type="text"
                    value={exec.reason}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        executiveApprovals: prev.executiveApprovals.map((a) =>
                          a.roleKey === exec.roleKey ? { ...a, reason: e.target.value } : a
                        )
                      }))
                    }
                    placeholder="หมายเหตุ / เหตุผลประกอบ (ถ้ามี)"
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* O / KR Picker Modal */}
      {krPickerTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  เลือกวัตถุประสงค์ (O) และผลลัพธ์สำคัญ (KR) ปีการศึกษา 2569
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  คลิกเลือก KR เพื่อเชื่อมโยงและดึงค่าเป้าหมายปี 2569 เข้าสู่วัตถุประสงค์โดยอัตโนมัติ
                </p>
              </div>
              <button
                type="button"
                onClick={() => setKrPickerTarget(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                ปิดหน้าต่าง
              </button>
            </div>

            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {(['ปฐมวัย', 'ขั้นพื้นฐาน'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setKrFilterLevel(lvl)}
                    className={`px-3 py-1 text-xs font-semibold rounded-md ${
                      krFilterLevel === lvl
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    ระดับ{lvl} ({lvl === 'ปฐมวัย' ? 'O1–O17' : 'O1–O24'})
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={krSearch}
                onChange={(e) => setKrSearch(e.target.value)}
                placeholder="ค้นหารหัส O, KR หรือคำสำคัญ (เช่น ห้องสมุด, อ่าน, จิตอาสา)..."
                className="flex-1 min-w-[220px] px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {filteredObjectivesForPicker.map((o) => (
                <div
                  key={o.id}
                  className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2"
                >
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    {o.code} ({o.level}) — {o.title}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {o.strategyName} · เป้าหมายปี 2569:{' '}
                    {o.unit === 'level5' ? `ระดับ ${o.target2569.toFixed(2)}` : `ร้อยละ ${o.target2569.toFixed(2)}`}
                  </div>
                  <div className="space-y-1.5 pt-1">
                    {o.keyResults.map((kr) => (
                      <div
                        key={kr.code}
                        className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/30 transition-colors"
                      >
                        <div className="text-xs text-slate-700 dark:text-slate-200">
                          <span className="font-semibold text-indigo-700 dark:text-indigo-300 mr-1.5">
                            {kr.code}
                          </span>
                          {kr.description}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const convertedPct =
                              kr.unit === 'level5' ? Number(((kr.target2569 / 5) * 100).toFixed(2)) : kr.target2569;
                            addKrLinkToObjective(krPickerTarget.actId, krPickerTarget.objId, {
                              id: `lnk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                              objectiveCode: `${o.code} (${o.level})`,
                              objectiveTitle: o.title,
                              krCode: kr.code,
                              krDescription: kr.description,
                              targetPercent: convertedPct,
                              rawTarget: kr.target2569,
                              unit: kr.unit
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
                        >
                          <Check className="w-3 h-3" /> เลือก
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </form>
  );
};

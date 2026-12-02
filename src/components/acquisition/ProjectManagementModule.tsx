import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  ClipboardCheck,
  Copy,
  Database,
  Edit3,
  FileText,
  Plus,
  Printer,
  Search,
  Trash2,
  X
} from 'lucide-react';
import {
  EXECUTIVE_SIGNERS,
  IAB_CHARACTERS,
  SCHOOL_PLAN_PROJECTS_2569_2571,
  STUDENT_STATS_2568
} from '../../data/schoolPlanData';
import {
  DEFAULT_PROJECT_MANAGEMENT_STATE,
  ProjectDepartment,
  ProjectEvaluationReport,
  ProjectManagementState,
  ProjectProposal,
  ProjectStatus,
  SUPABASE_PROJECT_SCHEMA_SQL,
  computeEvaluationOutcomeOverall,
  computeProposalGrandAveragePercent,
  computeProposalTotalExpense,
  createDefaultExecutiveApprovals,
  createEvaluationFromProposal,
  loadProjectManagementData,
  saveProjectManagementData
} from '../../types/projectManagement';
import {
  FiscalFundBudget,
  PaymentVoucher,
  PurchaseOrder,
  formatThb
} from '../../types/acquisitionFinance';
import {
  buildEvaluationPrintHtml,
  buildProposalPrintHtml,
  printProjectHtmlDocument
} from '../../utils/projectPrintRenderer';
import { ProjectProposalForm } from './ProjectProposalForm';
import { ProjectEvaluationForm } from './ProjectEvaluationForm';

interface ProjectManagementModuleProps {
  funds: FiscalFundBudget[];
  purchaseOrders: PurchaseOrder[];
  paymentVouchers: PaymentVoucher[];
  annualBudgetCaps?: Record<string, number>;
  projectAnnualBudgetCaps?: Record<string, Record<string, number>>;
  activeFiscalYear: string;
  currentOperator: string;
  onNotify: (msg: string) => void;
}

const STATUS_META: Record<ProjectStatus, { label: string; textClass: string }> = {
  draft: { label: 'ร่างแบบเสนอ', textClass: 'text-slate-600 dark:text-slate-400' },
  pending_approval: { label: 'เสนอขออนุมัติ', textClass: 'text-amber-700 dark:text-amber-400' },
  approved: { label: 'อนุมัติโครงการแล้ว', textClass: 'text-indigo-700 dark:text-indigo-400' },
  completed: { label: 'สรุปผลแล้ว', textClass: 'text-emerald-700 dark:text-emerald-400' }
};

function createBlankProposal(fiscalYear: string, currentOperator: string): ProjectProposal {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: `proj_${Date.now()}`,
    fiscalYear: fiscalYear || '2569',
    sequenceNo: '',
    title: '',
    responsibleName: currentOperator || '',
    responsiblePosition: '',
    department: 'งานสนับสนุน',
    planLevel: 'ทั้งสองระดับ',
    nature: 'โครงการต่อเนื่อง',
    status: 'draft',
    linkedFundId: '',
    linkedFundCode: '',
    linkedFundName: '',
    missionIds: ['2', '8'],
    internalStandardsSummary: '',
    iabCharacterIds: ['O', 'A', 'R2'],
    pattaniOpecStrategyIds: ['1'],
    opecStrategyIds: ['1'],
    pattaniMoeStrategyIds: ['1'],
    onesqaStandardIds: ['1', '2'],
    rationale: '',
    activities: [
      {
        id: `act_${Date.now()}`,
        activityNo: 1,
        title: 'กิจกรรมหลักที่ 1',
        evaluationTools: 'แบบสังเกตพฤติกรรม และแบบประเมินความพึงพอใจ',
        objectives: [
          {
            id: `obj_${Date.now()}`,
            text: '',
            krLinks: []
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
          'P1. ศึกษาปัญหา ความต้องการ ความจำเป็นของกลุ่มเป้าหมาย และผลประเมินปีที่ผ่านมา',
          'P2. จัดทำและเสนอโครงการเพื่อขออนุมัติ แต่งตั้งคณะทำงาน และประชุมชี้แจง'
        ],
        scheduleText: 'เมษายน 2569'
      },
      {
        id: 'pdca_d',
        phase: 'D',
        phaseTitle: 'ขั้นดำเนินการ (D)',
        steps: [
          'D1. ดำเนินกิจกรรมตามแผนงานที่กำหนด',
          'D2. บันทึกข้อมูลและหลักฐานการดำเนินงาน เช่น ภาพกิจกรรม รายชื่อผู้เข้าร่วม'
        ],
        scheduleText: 'พฤษภาคม 2569 – กุมภาพันธ์ 2570'
      },
      {
        id: 'pdca_c',
        phase: 'C',
        phaseTitle: 'ขั้นการตรวจสอบและประเมินผล (C)',
        steps: [
          'C1. สำรวจความพึงพอใจ วิเคราะห์ข้อมูล และตรวจสอบคุณภาพการประเมินตามตัวชี้วัด'
        ],
        scheduleText: 'มีนาคม 2570'
      },
      {
        id: 'pdca_a',
        phase: 'A',
        phaseTitle: 'ขั้นการปรับปรุงและพัฒนา (A)',
        steps: [
          'A1. จัดทำรายงานผลการดำเนินโครงการ นำเสนอผู้บริหาร และวางแนวทางพัฒนาครั้งต่อไป'
        ],
        scheduleText: 'มีนาคม 2570'
      }
    ],
    incomeItems: [
      { id: `inc_${Date.now()}`, sourceLabel: 'งบประมาณจากโรงเรียน', amount: 0 }
    ],
    expenseGroups: [
      {
        id: `grp_${Date.now()}`,
        groupTitle: '5.2.1 งบประมาณรายจ่ายดำเนินโครงการ',
        subHeading: '',
        items: [{ id: `exp_${Date.now()}`, description: '', quantityText: '', amount: 0 }]
      }
    ],
    supportQuantitative: `นักเรียนโรงเรียนอิบนูอัฟฟานบูรณวิทย์ จำนวน ${STUDENT_STATS_2568.grandTotal} คน (ปฐมวัย ${STUDENT_STATS_2568.kindergartenTotal} คน, ประถมศึกษา ${STUDENT_STATS_2568.primaryTotal} คน) และบุคลากร ${STUDENT_STATS_2568.staff.total} คน`,
    supportQualitative: '',
    supportLocation: 'โรงเรียนอิบนูอัฟฟานบูรณวิทย์ อำเภอเมืองปัตตานี จังหวัดปัตตานี',
    supportDuration: `ตลอดปีการศึกษา ${fiscalYear || '2569'}`,
    expectedBenefits: [''],
    proposerSignedDate: today,
    executiveApprovals: createDefaultExecutiveApprovals(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

export const ProjectManagementModule: React.FC<ProjectManagementModuleProps> = ({
  funds,
  purchaseOrders,
  paymentVouchers,
  annualBudgetCaps,
  projectAnnualBudgetCaps,
  activeFiscalYear,
  currentOperator,
  onNotify
}) => {
  const [state, setState] = useState<ProjectManagementState>(DEFAULT_PROJECT_MANAGEMENT_STATE);
  const [loading, setLoading] = useState(true);

  const [viewMode, setViewMode] = useState<'list' | 'proposal_form' | 'evaluation_form'>('list');
  const [editingProposal, setEditingProposal] = useState<ProjectProposal | null>(null);
  const [editingEvaluation, setEditingEvaluation] = useState<{
    proposal: ProjectProposal;
    evaluation: ProjectEvaluationReport;
  } | null>(null);

  const [searchText, setSearchText] = useState('');
  const [filterYear, setFilterYear] = useState<string>('ALL');
  const [filterDept, setFilterDept] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');

  const [printPreview, setPrintPreview] = useState<{ title: string; html: string } | null>(null);
  const [showSqlModal, setShowSqlModal] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [showPlanRefModal, setShowPlanRefModal] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    loadProjectManagementData()
      .then((loaded) => {
        if (!mounted) return;
        setState(loaded);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const persistState = (next: ProjectManagementState, msg?: string) => {
    setState(next);
    saveProjectManagementData(next);
    if (msg) onNotify(msg);
  };

  const evalByProposalId = useMemo(() => {
    const map = new Map<string, ProjectEvaluationReport>();
    for (const ev of state.evaluations) {
      map.set(ev.proposalId, ev);
    }
    return map;
  }, [state.evaluations]);

  const fiscalYears = useMemo(() => {
    const set = new Set<string>(['2569', '2570', '2571', activeFiscalYear].filter(Boolean));
    for (const p of state.proposals) {
      if (p.fiscalYear) set.add(p.fiscalYear);
    }
    return Array.from(set).sort();
  }, [state.proposals, activeFiscalYear]);

  const filteredProposals = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return state.proposals.filter((p) => {
      if (filterYear !== 'ALL' && p.fiscalYear !== filterYear) return false;
      if (filterDept !== 'ALL' && p.department !== filterDept) return false;
      if (filterStatus !== 'ALL' && p.status !== filterStatus) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.responsibleName.toLowerCase().includes(q) ||
        (p.sequenceNo || '').toLowerCase().includes(q) ||
        (p.linkedFundCode || '').toLowerCase().includes(q)
      );
    });
  }, [state.proposals, searchText, filterYear, filterDept, filterStatus]);

  const summaryStats = useMemo(() => {
    const totalCount = state.proposals.length;
    const totalPlannedBudget = state.proposals.reduce(
      (s, p) => s + computeProposalTotalExpense(p),
      0
    );
    const approvedOrDone = state.proposals.filter(
      (p) => p.status === 'approved' || p.status === 'completed'
    ).length;
    const evalAvgs = state.evaluations
      .map((e) => computeEvaluationOutcomeOverall(e).actualAvg)
      .filter((v) => v > 0);
    const avgQuality =
      evalAvgs.length > 0
        ? Number((evalAvgs.reduce((a, b) => a + b, 0) / evalAvgs.length).toFixed(2))
        : 0;
    return { totalCount, totalPlannedBudget, approvedOrDone, avgQuality };
  }, [state]);

  const handleSaveProposal = (saved: ProjectProposal) => {
    const exists = state.proposals.some((p) => p.id === saved.id);
    const nextProposals = exists
      ? state.proposals.map((p) => (p.id === saved.id ? saved : p))
      : [saved, ...state.proposals];
    persistState(
      { ...state, proposals: nextProposals },
      exists
        ? `อัปเดตแบบเสนอโครงการ "${saved.title}" เรียบร้อยแล้ว`
        : `บันทึกแบบเสนอโครงการใหม่ "${saved.title}" เรียบร้อยแล้ว`
    );
    setViewMode('list');
    setEditingProposal(null);
  };

  const handleOpenEvaluationForProposal = (proposal: ProjectProposal) => {
    const existing = evalByProposalId.get(proposal.id);
    const evaluation = existing || createEvaluationFromProposal(proposal);
    setEditingEvaluation({ proposal, evaluation });
    setViewMode('evaluation_form');
  };

  const handleSaveEvaluation = (savedEval: ProjectEvaluationReport) => {
    const exists = state.evaluations.some((e) => e.id === savedEval.id);
    const nextEvals = exists
      ? state.evaluations.map((e) => (e.id === savedEval.id ? savedEval : e))
      : [savedEval, ...state.evaluations];
    const nextProposals = state.proposals.map((p) =>
      p.id === savedEval.proposalId ? { ...p, status: 'completed' as ProjectStatus } : p
    );
    persistState(
      { proposals: nextProposals, evaluations: nextEvals },
      `บันทึกรายงานผลการดำเนินโครงการ "${savedEval.projectTitle}" เรียบร้อยแล้ว`
    );
    setViewMode('list');
    setEditingEvaluation(null);
  };

  const handleDeleteProposal = (proposalId: string) => {
    const target = state.proposals.find((p) => p.id === proposalId);
    const nextState: ProjectManagementState = {
      proposals: state.proposals.filter((p) => p.id !== proposalId),
      evaluations: state.evaluations.filter((e) => e.proposalId !== proposalId)
    };
    persistState(nextState, `ลบโครงการ "${target?.title || ''}" แล้ว`);
    setConfirmDeleteId(null);
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_PROJECT_SCHEMA_SQL);
      setCopiedSql(true);
      onNotify('คัดลอกคำสั่ง SQL สร้างตาราง Supabase เรียบร้อยแล้ว');
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      onNotify('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาเลือกข้อความ SQL เพื่อคัดลอก');
    }
  };

  if (viewMode === 'proposal_form' && editingProposal) {
    return (
      <>
        <ProjectProposalForm
          initialProposal={editingProposal}
          funds={funds}
          purchaseOrders={purchaseOrders}
          annualBudgetCaps={annualBudgetCaps}
          projectAnnualBudgetCaps={projectAnnualBudgetCaps}
          onSave={handleSaveProposal}
          onCancel={() => {
            setViewMode('list');
            setEditingProposal(null);
          }}
          onPreviewPrint={(prop) =>
            setPrintPreview({
              title: `แบบเสนอ${prop.title || 'โครงการ'} (A4)`,
              html: buildProposalPrintHtml(prop)
            })
          }
        />
        {printPreview && (
          <A4PreviewModal
            title={printPreview.title}
            html={printPreview.html}
            onClose={() => setPrintPreview(null)}
          />
        )}
      </>
    );
  }

  if (viewMode === 'evaluation_form' && editingEvaluation) {
    return (
      <>
        <ProjectEvaluationForm
          proposal={editingEvaluation.proposal}
          initialEvaluation={editingEvaluation.evaluation}
          purchaseOrders={purchaseOrders}
          paymentVouchers={paymentVouchers}
          onSave={handleSaveEvaluation}
          onCancel={() => {
            setViewMode('list');
            setEditingEvaluation(null);
          }}
          onPreviewPrint={(prop, ev) =>
            setPrintPreview({
              title: `รายงานผลการดำเนินโครงการ — ${ev.projectTitle} (A4)`,
              html: buildEvaluationPrintHtml(prop, ev)
            })
          }
        />
        {printPreview && (
          <A4PreviewModal
            title={printPreview.title}
            html={printPreview.html}
            onClose={() => setPrintPreview(null)}
          />
        )}
      </>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-6 py-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
            บริหารโครงการและรายงานผลการดำเนินงาน
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            มาตรฐานแผนพัฒนาคุณภาพการศึกษา พ.ศ. 2569–2571 · โรงเรียนอิบนูอัฟฟานบูรณวิทย์ · เชื่อมโยงระบบงบประมาณประจำปี
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowPlanRefModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5" />
            ข้อมูลอ้างอิงแผนฯ 69–71
          </button>
          <button
            type="button"
            onClick={() => setShowSqlModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Database className="w-3.5 h-3.5" />
            สคริปต์ SQL (Supabase)
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingProposal(createBlankProposal(activeFiscalYear, currentOperator));
              setViewMode('proposal_form');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            สร้างแบบเสนอโครงการใหม่
          </button>
        </div>
      </div>

      {/* KPI Summary Strip (Flat single-elevation grid with hairline dividers) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            โครงการทั้งหมดในระบบ
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {summaryStats.totalCount} โครงการ
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            แผนพัฒนาฯ 69–71: ปฐมวัย 20 · ขั้นพื้นฐาน 24
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            วงเงินงบประมาณเสนอขอรวม
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {formatThb(summaryStats.totalPlannedBudget)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            บาท (เชื่อมโยงกองทุนประจำปี {funds.length} หมวด)
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            อนุมัติ / สรุปผลแล้ว
          </div>
          <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
            {summaryStats.approvedOrDone} / {summaryStats.totalCount}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            มีรายงานประเมินผล {state.evaluations.length} ฉบับ
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            ค่าเฉลี่ยผลสำเร็จ (เกณฑ์ สช.)
          </div>
          <div className="text-2xl font-bold text-indigo-700 dark:text-indigo-300 mt-1 tabular-nums">
            {summaryStats.avgQuality > 0 ? `${summaryStats.avgQuality.toFixed(2)}%` : '—'}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ปีฐานนักเรียน 844 คน · บุคลากร 82 คน
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="ค้นหาชื่อโครงการ, ผู้รับผิดชอบ, ลำดับโครงการ หรือรหัสกองทุน..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
          />
        </div>

        <select
          value={filterYear}
          onChange={(e) => setFilterYear(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
        >
          <option value="ALL">ทุกปีการศึกษา</option>
          {fiscalYears.map((fy) => (
            <option key={fy} value={fy}>
              ปีการศึกษา {fy}
            </option>
          ))}
        </select>

        <select
          value={filterDept}
          onChange={(e) => setFilterDept(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
        >
          <option value="ALL">ทุกแผนก</option>
          {(['เตรียมอนุบาล', 'อนุบาล', 'ประถมศึกษา', 'งานสนับสนุน'] as ProjectDepartment[]).map(
            (d) => (
              <option key={d} value={d}>
                {d}
              </option>
            )
          )}
        </select>

        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
        >
          <option value="ALL">ทุกสถานะ</option>
          <option value="draft">ร่างแบบเสนอ</option>
          <option value="pending_approval">เสนอขออนุมัติ</option>
          <option value="approved">อนุมัติโครงการแล้ว</option>
          <option value="completed">สรุปผลแล้ว</option>
        </select>
      </div>

      {/* Main Projects Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">
            <div className="h-10 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-10 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
          </div>
        ) : filteredProposals.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              ไม่พบรายการโครงการตามเงื่อนไขที่เลือก
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              เริ่มต้นเขียนแบบเสนอโครงการตามแผนพัฒนาคุณภาพการศึกษา พ.ศ. 2569–2571 ได้ทันที
            </p>
            <button
              type="button"
              onClick={() => {
                setEditingProposal(createBlankProposal(activeFiscalYear, currentOperator));
                setViewMode('proposal_form');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              สร้างแบบเสนอโครงการแรก
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">โครงการ / ข้อมูลแผนพัฒนาฯ</th>
                  <th className="px-4 py-3 text-left font-semibold">ผู้รับผิดชอบ / แผนก</th>
                  <th className="px-4 py-3 text-right font-semibold">งบประมาณ (บาท)</th>
                  <th className="px-4 py-3 text-right font-semibold">เป้าหมาย / ผลจริง</th>
                  <th className="px-4 py-3 text-left font-semibold">สถานะ</th>
                  <th className="px-4 py-3 text-right font-semibold">จัดการเอกสาร (A4)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredProposals.map((p) => {
                  const plannedBudget = computeProposalTotalExpense(p);
                  const targetAvg = computeProposalGrandAveragePercent(p);
                  const evaluation = evalByProposalId.get(p.id);
                  const evalSummary = evaluation ? computeEvaluationOutcomeOverall(evaluation) : null;
                  const actualExp = evaluation
                    ? (evaluation.expenseRows || []).reduce(
                        (s, r) => s + (Number(r.actualAmount) || 0),
                        0
                      )
                    : null;
                  const st = STATUS_META[p.status] || STATUS_META.draft;

                  return (
                    <tr
                      key={p.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-3.5 align-top">
                        <div className="font-bold text-slate-900 dark:text-white text-[13px]">
                          {p.title}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span>ปี {p.fiscalYear}</span>
                          {p.sequenceNo && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>ลำดับ {p.sequenceNo}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{p.planLevel}</span>
                          <span aria-hidden="true">·</span>
                          <span>{p.nature}</span>
                          {p.linkedFundCode && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-indigo-700 dark:text-indigo-300 font-medium">
                                กองทุน {p.linkedFundCode}
                              </span>
                            </>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {p.responsibleName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {p.department}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top text-right tabular-nums">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {formatThb(plannedBudget)}
                        </div>
                        {actualExp !== null && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            ใช้จริง {formatThb(actualExp)}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top text-right tabular-nums">
                        <div className="text-slate-700 dark:text-slate-300">
                          เป้า {targetAvg.toFixed(2)}%
                        </div>
                        {evalSummary ? (
                          <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                            ผลจริง {evalSummary.actualAvg.toFixed(2)}% ({evalSummary.opecQuality.label})
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-400 mt-0.5">ยังไม่สรุปผล</div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className={`font-semibold ${st.textClass}`}>{st.label}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          ลงนาม {p.executiveApprovals.filter((a) => a.decision === 'approved').length}/5 ท่าน
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProposal(p);
                              setViewMode('proposal_form');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold whitespace-nowrap"
                          >
                            <Edit3 className="w-3 h-3" />
                            แก้ไขแบบเสนอ
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setPrintPreview({
                                title: `แบบเสนอ${p.title} (A4)`,
                                html: buildProposalPrintHtml(p)
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold whitespace-nowrap"
                          >
                            <Printer className="w-3 h-3" />
                            พิมพ์เสนอ A4
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenEvaluationForProposal(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold whitespace-nowrap"
                          >
                            <ClipboardCheck className="w-3 h-3" />
                            {evaluation ? 'แก้ไขสรุปผล' : 'สรุปผลโครงการ'}
                          </button>

                          {evaluation && (
                            <button
                              type="button"
                              onClick={() =>
                                setPrintPreview({
                                  title: `รายงานผลการดำเนินโครงการ — ${evaluation.projectTitle} (A4)`,
                                  html: buildEvaluationPrintHtml(p, evaluation)
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 font-semibold whitespace-nowrap"
                            >
                              <Printer className="w-3 h-3" />
                              พิมพ์ผล A4
                            </button>
                          )}

                          {confirmDeleteId === p.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteProposal(p.id)}
                                className="px-2 py-1.5 rounded bg-rose-600 text-white text-[11px] font-semibold"
                              >
                                ยืนยันลบ
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-[11px]"
                              >
                                ยกเลิก
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(p.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                              title="ลบโครงการ"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Live A4 Print Preview Modal */}
      {printPreview && (
        <A4PreviewModal
          title={printPreview.title}
          html={printPreview.html}
          onClose={() => setPrintPreview(null)}
        />
      )}

      {/* Supabase SQL Schema Modal */}
      {showSqlModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  โครงสร้างฐานข้อมูล Supabase (SQL Schema) — ระบบบริหารโครงการและรายงานผล
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  นำคำสั่ง SQL ด้านล่างไปวางรันใน Supabase SQL Editor เพื่อสร้างตารางจัดเก็บถาวร (ระบบจะซิงก์ข้อมูลให้อัตโนมัติทันที)
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                >
                  {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedSql ? 'คัดลอกแล้ว' : 'คัดลอกคำสั่ง SQL'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowSqlModal(false)}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-5 bg-slate-950 text-slate-100">
              <pre className="text-xs font-mono leading-relaxed whitespace-pre-wrap">
                {SUPABASE_PROJECT_SCHEMA_SQL}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Master Plan 2569-2571 & Student Stats Reference Modal */}
      {showPlanRefModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                ฐานข้อมูลอ้างอิงกลาง: แผนพัฒนาฯ 2569–2571 · สถิตินักเรียนปีฐาน · คณะผู้บริหารลงนาม
              </h3>
              <button
                type="button"
                onClick={() => setShowPlanRefModal(false)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-6 text-xs">
              {/* Baseline Students */}
              <div className="space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">
                  1. สถิตินักเรียนและบุคลากรปีฐาน (ณ {STUDENT_STATS_2568.asOfDate})
                </div>
                <div className="text-slate-600 dark:text-slate-300 tabular-nums">
                  นักเรียนรวมทั้งสิ้น <strong>{STUDENT_STATS_2568.grandTotal} คน</strong> (ปฐมวัย{' '}
                  {STUDENT_STATS_2568.kindergartenTotal} คน · ประถมศึกษา {STUDENT_STATS_2568.primaryTotal} คน ·{' '}
                  {STUDENT_STATS_2568.totalRooms} ห้องเรียน) | บุคลากรรวม{' '}
                  <strong>{STUDENT_STATS_2568.staff.total} คน</strong> (ผู้บริหาร {STUDENT_STATS_2568.staff.executives}, ครู{' '}
                  {STUDENT_STATS_2568.staff.teachers}, เจ้าหน้าที่ {STUDENT_STATS_2568.staff.officers}, ลูกจ้าง{' '}
                  {STUDENT_STATS_2568.staff.workers})
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-9 gap-2 tabular-nums">
                  {STUDENT_STATS_2568.grades.map((g) => (
                    <div
                      key={g.gradeCode}
                      className="border border-slate-200 dark:border-slate-800 rounded-lg p-2 text-center"
                    >
                      <div className="font-bold text-slate-900 dark:text-white">{g.gradeCode}</div>
                      <div className="text-indigo-700 dark:text-indigo-300 font-semibold">
                        {g.total} คน
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Executive Signers */}
              <div className="space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">
                  2. คณะผู้บริหารลงนามตามโครงสร้างโรงเรียนอิบนูอัฟฟานบูรณวิทย์ (5 ท่าน)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {EXECUTIVE_SIGNERS.map((ex) => (
                    <div
                      key={ex.id}
                      className="border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2"
                    >
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {ex.roleLabel}: {ex.fullName}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">{ex.position}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* IAB Character */}
              <div className="space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">
                  3. อัตลักษณ์ผู้เรียน IAB Character (GROW to be SMART)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {IAB_CHARACTERS.map((ch) => (
                    <div
                      key={ch.id}
                      className="border border-slate-200 dark:border-slate-800 rounded-lg p-2.5"
                    >
                      <div className="font-bold text-slate-900 dark:text-white">
                        {ch.letter} — {ch.nameEn} ({ch.nameTh})
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {ch.description}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Catalog Projects count */}
              <div className="space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">
                  4. โครงการในแผนพัฒนาคุณภาพการศึกษา พ.ศ. 2569–2571 (รวม {SCHOOL_PLAN_PROJECTS_2569_2571.length} รายการ)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {(['ปฐมวัย', 'ขั้นพื้นฐาน'] as const).map((lvl) => (
                    <div
                      key={lvl}
                      className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1 max-h-56 overflow-y-auto"
                    >
                      <div className="font-bold text-indigo-700 dark:text-indigo-300 mb-1">
                        ระดับ{lvl}
                      </div>
                      {SCHOOL_PLAN_PROJECTS_2569_2571.filter((p) => p.level === lvl).map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 text-[11px] py-0.5 border-b border-slate-100 dark:border-slate-800/60 last:border-0"
                        >
                          <span className="truncate">
                            {p.orderNo}. {p.name}
                          </span>
                          <span className="tabular-nums text-slate-500 shrink-0">
                            69: {p.target2569}%
                          </span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface A4PreviewModalProps {
  title: string;
  html: string;
  onClose: () => void;
}

const A4PreviewModal: React.FC<A4PreviewModalProps> = ({ title, html, onClose }) => {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex flex-col p-3 sm:p-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex-1 flex flex-col overflow-hidden max-w-6xl w-full mx-auto">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{title}</h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              กระดาษ A4 แนวตั้ง · ฟอนต์ TH SarabunIT๙ 16 pt · ขอบกระดาษ บน 1.5 ซม. ล่าง 1.5 ซม. ซ้าย 2.5 ซม. ขวา 2 ซม. · หัว/ท้ายกระดาษ 2 ซม.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => printProjectHtmlDocument(html)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              พิมพ์ / บันทึกเป็น PDF (A4)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 bg-slate-300 dark:bg-slate-950 overflow-hidden">
          <iframe
            title={title}
            srcDoc={html}
            className="w-full h-full border-0 bg-slate-300"
          />
        </div>
      </div>
    </div>
  );
};

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  GraduationCap,
  Info,
  Layers,
  Loader2,
  Play,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Settings2,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type {
  AIConfig,
  AIDiagnosisResult,
  AIStagePlan,
  AITechniqueLesson,
  CoachTagRecommendation,
  DiagnosisScope,
  PlanSubTab,
  SessionRecord,
  TagId,
  ThinkingMode,
} from '../types/numa';
import {
  computeDiagnosisEligibility,
  type TodayProgress,
} from '../engine/analytics';
import {
  describeThinkingBehavior,
  estimateDiagnosisPromptTokens,
  getProviderMeta,
  getThinkingOptionsForModel,
  resolveEffectiveThinkingMode,
  type ConnectionTestResult,
} from '../engine/aiService';
import { TAG_CATALOG } from '../engine/tagCatalog';
import { CoachPanel } from './CoachPanel';
import { ListPager, useAutoPageSize, usePagination } from './ListPager';
import { PagedViewport } from './PagedViewport';
import { SegmentedPager } from './SegmentedPager';

interface PlanViewProps {
  currentPlan: AIStagePlan;
  diagnoses: AIDiagnosisResult[];
  sessions: SessionRecord[];
  aiConfig: AIConfig;
  todayProgress: TodayProgress;
  diagnosisScope: DiagnosisScope;
  onChangeDiagnosisScope: (scope: DiagnosisScope) => void;
  diagnosisLoading: boolean;
  diagnosisError: string | null;
  diagnosisNotice: string | null;
  verifyingModel: boolean;
  activeSubTab: PlanSubTab;
  onChangeSubTab: (tab: PlanSubTab) => void;
  coachSelectedTag: TagId;
  onSelectCoachTag: (tag: TagId) => void;
  coachRecommendationsInfo: {
    source: 'ai_coach' | 'ai_diagnosis' | 'algorithm';
    summary?: string;
    items: CoachTagRecommendation[];
  };
  coachRecLoading: boolean;
  onRefreshCoachRecommendations: () => void;
  lessons: AITechniqueLesson[];
  coachLoading: boolean;
  coachReplying: boolean;
  coachError: string | null;
  onGenerateLesson: (tag: TagId, customQuestion?: string) => void;
  onSendCoachFollowUp: (lessonId: string, question: string) => Promise<void>;
  onStartTagDrill: (tag: TagId, count: number) => void;
  onStartPlacement: () => void;
  onStartPlanDrill: () => void;
  onRunDiagnosis: (scope: DiagnosisScope, overwriteLatest?: boolean) => void;
  onVerifyCurrentModel: () => Promise<ConnectionTestResult>;
  onDismissNotice: () => void;
  onChangeThinkingMode: (mode: ThinkingMode) => void;
  onOpenSettings: () => void;
}

const PLAN_PAGES: PlanSubTab[] = ['stage', 'diagnosis', 'coach'];

export function PlanView({
  currentPlan,
  diagnoses,
  sessions,
  aiConfig,
  todayProgress,
  diagnosisScope,
  onChangeDiagnosisScope,
  diagnosisLoading,
  diagnosisError,
  diagnosisNotice,
  verifyingModel,
  activeSubTab,
  onChangeSubTab,
  coachSelectedTag,
  onSelectCoachTag,
  coachRecommendationsInfo,
  coachRecLoading,
  onRefreshCoachRecommendations,
  lessons,
  coachLoading,
  coachReplying,
  coachError,
  onGenerateLesson,
  onSendCoachFollowUp,
  onStartTagDrill,
  onStartPlacement,
  onStartPlanDrill,
  onRunDiagnosis,
  onVerifyCurrentModel,
  onDismissNotice,
  onChangeThinkingMode,
  onOpenSettings,
}: PlanViewProps) {
  const [diagReportTab, setDiagReportTab] = useState<'latest' | 'archive'>('latest');
  const [reportSection, setReportSection] = useState<'core' | 'habit'>('core');
  const [expandedArchiveId, setExpandedArchiveId] = useState<string | null>(null);
  const [diagDrawerOpen, setDiagDrawerOpen] = useState(false);
  const [diagInfoOpen, setDiagInfoOpen] = useState(false);
  const [tipIndex, setTipIndex] = useState(0);

  const archiveListRef = useRef<HTMLDivElement | null>(null);
  const archivePageSize = useAutoPageSize(archiveListRef, 56, {
    reservedHeight: 34,
    min: 2,
    max: 7,
    fallback: 3,
  });

  const activePreset = getProviderMeta(aiConfig.activeProvider);
  const activeProviderCfg = aiConfig.providers[aiConfig.activeProvider];
  const hasApiKey = activeProviderCfg.apiKey.trim().length > 0;
  const activeModel =
    activeProviderCfg.model.trim() || activePreset.defaultModel;

  const thinkingOptions = useMemo(
    () =>
      getThinkingOptionsForModel(
        aiConfig.activeProvider,
        activeProviderCfg.model,
        activeProviderCfg.baseUrl
      ),
    [aiConfig.activeProvider, activeProviderCfg.model, activeProviderCfg.baseUrl]
  );

  const effectiveThinkingMode = useMemo(
    () =>
      resolveEffectiveThinkingMode(
        aiConfig.activeProvider,
        activeProviderCfg.model,
        activeProviderCfg.thinkingMode,
        activeProviderCfg.baseUrl
      ),
    [
      aiConfig.activeProvider,
      activeProviderCfg.model,
      activeProviderCfg.thinkingMode,
      activeProviderCfg.baseUrl,
    ]
  );

  const thinkingInfo = describeThinkingBehavior(
    aiConfig.activeProvider,
    activeProviderCfg.model,
    effectiveThinkingMode,
    activeProviderCfg.baseUrl
  );

  const currentThinkingLabel = useMemo(() => {
    const found = thinkingOptions.find((opt) => opt.value === effectiveThinkingMode);
    return found?.shortLabel ?? found?.label ?? '默认';
  }, [thinkingOptions, effectiveThinkingMode]);

  const latestDiagnosis = diagnoses[0] ?? null;
  const archivedDiagnoses = useMemo(() => diagnoses.slice(1), [diagnoses]);
  const archivePager = usePagination(archivedDiagnoses, archivePageSize);

  const tips = latestDiagnosis?.tips ?? [];
  const safeTipIdx = tips.length > 0 ? Math.min(tipIndex, tips.length - 1) : 0;

  useEffect(() => {
    setTipIndex(0);
  }, [latestDiagnosis?.id]);

  const eligibility = useMemo(
    () => computeDiagnosisEligibility(sessions, diagnoses, diagnosisScope),
    [sessions, diagnoses, diagnosisScope]
  );

  const tokenEstimate = useMemo(
    () =>
      estimateDiagnosisPromptTokens(
        sessions,
        currentPlan,
        diagnosisScope,
        diagnoses
      ),
    [sessions, currentPlan, diagnosisScope, diagnoses]
  );

  const lastVerified = activeProviderCfg.lastVerified;
  const verificationMatchesModel =
    Boolean(lastVerified) && lastVerified?.model === activeModel;

  const statusDotClass =
    verificationMatchesModel && lastVerified?.ok
      ? 'bg-emerald-500'
      : verificationMatchesModel && lastVerified && !lastVerified.ok
        ? 'bg-rose-500'
        : hasApiKey
          ? 'bg-[#2563EB] dark:bg-[#60A5FA]'
          : 'bg-[#A1A1AA]';

  const dailyPct = Math.min(
    100,
    Math.round(
      (todayProgress.completedQuestions /
        Math.max(1, todayProgress.dailyTarget)) *
        100
    )
  );

  const hasHabitInsights = Boolean(
    latestDiagnosis?.habit_analysis || latestDiagnosis?.multi_session_review
  );

  const scopeChipText =
    diagnosisScope === 'single'
      ? `累计分析(${eligibility.newSessionsCount > 0 ? eligibility.newSessionsCount : tokenEstimate.sessionsAnalyzed}组)`
      : `全部复盘(${tokenEstimate.sessionsAnalyzed}组)`;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Merged Single-Row Header: Segmented Pager + Context Action */}
      <header className="shrink-0 numa-px pt-safe pb-2 flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <SegmentedPager
            size="sm"
            ariaLabel="计划与教练分页切换"
            value={activeSubTab}
            onChange={onChangeSubTab}
            items={[
              {
                id: 'stage',
                label: '阶段计划',
                icon: Compass,
                dot: todayProgress.isStageGoalMet ? 'emerald' : undefined,
              },
              {
                id: 'diagnosis',
                label: 'AI 诊断',
                icon: Sparkles,
                dot: diagnosisLoading ? 'blue' : undefined,
                badge:
                  eligibility.scope === 'single' && eligibility.newSessionsCount > 0
                    ? eligibility.newSessionsCount
                    : undefined,
              },
              {
                id: 'coach',
                label: '技巧课堂',
                icon: GraduationCap,
              },
            ]}
          />
        </div>

        {activeSubTab === 'coach' ? (
          <button
            type="button"
            disabled={coachRecLoading}
            onClick={onRefreshCoachRecommendations}
            className="numa-surface inline-flex items-center justify-center gap-1 px-2 h-8 rounded-[11px] text-[11px] font-medium text-[#3F3F46] dark:text-[#D4D4D8] shrink-0 disabled:opacity-50 numa-press"
            title="让 AI 模型基于近期做题速度与错题分布实时刷新推荐"
            aria-label="AI 推荐"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 shrink-0 ${
                coachRecLoading
                  ? 'animate-spin text-[#2563EB] dark:text-[#60A5FA]'
                  : 'text-[#2563EB] dark:text-[#60A5FA]'
              }`}
            />
            <span className="max-[390px]:hidden whitespace-nowrap">
              {coachRecLoading ? '分析' : '推荐'}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenSettings}
            className="numa-surface inline-flex items-center justify-center gap-1 px-2 h-8 rounded-[11px] text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] max-w-[92px] shrink-0 numa-press"
            title="前往设置调整模型或 Key"
            aria-label="AI 模型设置"
          >
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass}`} />
            <span className="truncate font-num max-[390px]:hidden">
              {activePreset.shortName}
            </span>
            <Settings2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
          </button>
        )}
      </header>

      {/* Paginated Viewport */}
      <PagedViewport
        activeIndex={PLAN_PAGES.indexOf(activeSubTab)}
        pageCount={PLAN_PAGES.length}
        pageKey={activeSubTab}
        onChangeIndex={(idx) => onChangeSubTab(PLAN_PAGES[idx])}
        contentClassName="numa-vp-content"
        pages={[
          {
            key: 'stage',
            render: () => (
              <>
                {todayProgress.isStageGoalMet && (
                  <div className="shrink-0 numa-surface rounded-2xl px-3.5 py-2.5 border-emerald-500/30 bg-emerald-50/75 dark:bg-emerald-950/30 flex items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300 numa-pop-in">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span className="font-medium truncate">
                        今日题量、正确率与速度均已达标
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onChangeSubTab('diagnosis')}
                      className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg bg-emerald-600 text-white text-[11px] font-medium shrink-0 numa-press"
                    >
                      <span>去诊断</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                )}

                <section className="shrink-0 numa-surface-hero rounded-2xl numa-card-pad space-y-3.5">
                  <div>
                    <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                      当前执行阶段
                    </div>
                    <h2 className="mt-0.5 text-base font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
                      {currentPlan.stage_name}
                    </h2>
                  </div>

                  {/* 3 Targets Row */}
                  <div className="grid grid-cols-3 gap-2 py-2.5 border-y border-[#EAEAEA]/80 dark:border-white/[0.06]">
                    <div>
                      <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                        今日进度
                      </div>
                      <div className="mt-0.5 text-base font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                        {todayProgress.completedQuestions}/{currentPlan.daily_questions}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                        目标正确率
                      </div>
                      <div className="mt-0.5 text-base font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                        {Math.round(currentPlan.target_accuracy * 100)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                        目标单题耗时
                      </div>
                      <div className="mt-0.5 text-base font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                        {(currentPlan.target_avg_ms / 1000).toFixed(1)}s
                      </div>
                    </div>
                  </div>

                  <div className="w-full h-1.5 rounded-full bg-[#EFEFF2] dark:bg-[#1A1A20] overflow-hidden">
                    <div
                      className="numa-progress-fill h-full rounded-full bg-[#2563EB] dark:bg-[#3B82F6]"
                      style={{ width: `${dailyPct}%` }}
                    />
                  </div>

                  {/* Tag Weights Distribution */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                      <span>本地出题器权重配比</span>
                      <span className="font-num tabular-nums">总计 100%</span>
                    </div>
                    <div className="space-y-1.5">
                      {currentPlan.weights.map((w) => {
                        const info = TAG_CATALOG[w.tag];
                        const pct = Math.round(w.weight * 100);
                        return (
                          <div key={w.tag} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-[#09090B] dark:text-[#FAFAFA] truncate pr-2">
                                <span className="font-num text-[#71717A] dark:text-[#A1A1AA] mr-1.5">
                                  {info?.level}
                                </span>
                                {info?.label ?? w.tag}
                              </span>
                              <span className="font-num tabular-nums text-[#52525B] dark:text-[#A1A1AA] shrink-0">
                                {pct}%
                              </span>
                            </div>
                            <div className="w-full h-1 rounded-full bg-[#EFEFF2] dark:bg-[#1A1A20] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#18181B] dark:bg-[#E4E4E7] transition-[width] duration-300 ease-out"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onStartPlanDrill}
                    className="numa-btn-primary numa-btn-h w-full rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>开始今日计划训练</span>
                  </button>
                </section>
              </>
            ),
          },
          {
            key: 'diagnosis',
            render: () => (
              <>
                {/* Compact Action Bar (~96-108px) */}
                <section className="shrink-0 numa-surface rounded-2xl numa-card-pad-sm space-y-2">
                  {/* Row 1: Parameter summary chip (opens bottom drawer) */}
                  <button
                    type="button"
                    onClick={() => setDiagDrawerOpen(true)}
                    className="w-full h-8 px-2.5 rounded-xl bg-[#F4F5F8] dark:bg-white/[0.05] border border-[#E4E4E7]/80 dark:border-white/[0.07] flex items-center justify-between gap-2 text-[11px] hover:border-[#D4D4D8] dark:hover:border-white/[0.14] transition-colors numa-press"
                    aria-label="调整 AI 诊断参数"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass}`} />
                      <span className="font-semibold text-[#09090B] dark:text-[#FAFAFA] shrink-0 font-num">
                        {activePreset.shortName}
                      </span>
                      <span className="text-[#A1A1AA]">·</span>
                      <span className="text-[#52525B] dark:text-[#A1A1AA] truncate">
                        思考:{currentThinkingLabel}
                      </span>
                      <span className="text-[#A1A1AA]">·</span>
                      <span className="text-[#2563EB] dark:text-[#60A5FA] font-medium truncate font-num tabular-nums">
                        {scopeChipText}
                      </span>
                    </div>
                    <ChevronDown className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                  </button>

                  {/* Row 2: Primary CTA + Info toggle */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={diagnosisLoading || !eligibility.canGenerateNew}
                      onClick={() => onRunDiagnosis(diagnosisScope, false)}
                      className="numa-btn-primary numa-btn-h-sm flex-1 min-w-0 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium flex items-center justify-center gap-1.5 px-3 disabled:opacity-40"
                    >
                      {diagnosisLoading ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          <span className="truncate">
                            {diagnosisScope === 'single'
                              ? `分析累计 ${tokenEstimate.sessionsAnalyzed} 组...`
                              : '压缩全周期复盘...'}
                          </span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            {eligibility.reason === 'no_sessions'
                              ? '请先完成至少 1 组练习'
                              : eligibility.reason === 'no_new_practice'
                                ? '完成新练习后可再次分析'
                                : diagnosisScope === 'single'
                                  ? `分析 ${eligibility.newSessionsCount} 组训练（${eligibility.newQuestionsCount} 题）`
                                  : '生成全周期压缩总结复盘'}
                          </span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setDiagInfoOpen((v) => !v)}
                      aria-expanded={diagInfoOpen}
                      aria-label="查看分析模式说明"
                      className={`w-9 numa-btn-h-sm rounded-xl border flex items-center justify-center shrink-0 transition-colors numa-press ${
                        diagInfoOpen
                          ? 'border-[#2563EB]/50 bg-[#EFF6FF] dark:bg-[#1E3A8A]/25 text-[#2563EB] dark:text-[#60A5FA]'
                          : 'border-[#E4E4E7] dark:border-white/[0.08] bg-white/70 dark:bg-white/[0.03] text-[#71717A] dark:text-[#A1A1AA]'
                      }`}
                    >
                      <Info className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* On-demand inline explanation */}
                  {diagInfoOpen && (
                    <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] px-2.5 py-2 text-[11px] leading-relaxed text-[#52525B] dark:text-[#A1A1AA] space-y-1 numa-pop-in">
                      <p>
                        {diagnosisScope === 'single'
                          ? '增量累计模式：每组训练结束后自动积累，主动点击分析时再统一压缩诊断。'
                          : '压缩全周期复盘：将全部历史分阶段浓缩为早 / 中 / 近期关键指标，严控上下文。'}
                      </p>
                      <p className="text-[#71717A] dark:text-[#71717A]">
                        {eligibility.hint}（预计输入 ~{tokenEstimate.estimatedInputTokens} tok）
                      </p>
                      {eligibility.canOverwrite && (
                        <button
                          type="button"
                          disabled={diagnosisLoading}
                          onClick={() => onRunDiagnosis(diagnosisScope, true)}
                          className="inline-flex items-center gap-1 pt-0.5 font-medium text-[#2563EB] dark:text-[#60A5FA] hover:opacity-80 disabled:opacity-40"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>
                            覆盖重算最近{diagnosisScope === 'single' ? '累计分析' : '全部复盘'}（不重复归档）
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  {diagnosisNotice && !diagnosisError && (
                    <div
                      role="status"
                      className="rounded-xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 px-2.5 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2 numa-pop-in"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{diagnosisNotice}</span>
                      </div>
                      <button
                        type="button"
                        onClick={onDismissNotice}
                        aria-label="关闭提示"
                        className="shrink-0 opacity-70 hover:opacity-100"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {diagnosisError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-2.5 py-2 text-[11px] text-rose-700 dark:text-rose-300 flex items-start gap-2 numa-pop-in"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <p className="leading-snug break-words">{diagnosisError}</p>
                        <div className="flex items-center gap-2.5 flex-wrap">
                          {sessions.length > 0 && hasApiKey && (
                            <button
                              type="button"
                              disabled={diagnosisLoading}
                              onClick={() =>
                                onRunDiagnosis(
                                  diagnosisScope,
                                  !eligibility.canGenerateNew && eligibility.canOverwrite
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 h-6 rounded-md bg-rose-600 text-white font-medium text-[11px] disabled:opacity-50"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>重试</span>
                            </button>
                          )}
                          {!hasApiKey && (
                            <button
                              type="button"
                              onClick={onOpenSettings}
                              className="underline font-medium"
                            >
                              配置 API Key
                            </button>
                          )}
                          {sessions.length === 0 && (
                            <button
                              type="button"
                              onClick={onStartPlacement}
                              className="underline font-medium"
                            >
                              先去做摸底
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </section>

                {/* Report & Archive Card (flex-1 fills remaining viewport height) */}
                <section className="flex-1 min-h-0 flex flex-col numa-surface rounded-2xl numa-card-pad-sm space-y-2.5">
                  {latestDiagnosis ? (
                    <>
                      {archivedDiagnoses.length > 0 && (
                        <div className="shrink-0">
                          <SegmentedPager
                            size="sm"
                            ariaLabel="诊断报告与历史档案切换"
                            value={diagReportTab}
                            onChange={setDiagReportTab}
                            items={[
                              { id: 'latest', label: '最新报告', icon: Sparkles },
                              {
                                id: 'archive',
                                label: '历史档案',
                                icon: BookOpen,
                                badge: archivedDiagnoses.length,
                              },
                            ]}
                          />
                        </div>
                      )}

                      {diagReportTab === 'latest' || archivedDiagnoses.length === 0 ? (
                        <div className="flex-1 min-h-0 flex flex-col space-y-2.5 numa-view-in">
                          {/* Compact Report Heading */}
                          <div className="shrink-0 space-y-0.5">
                            <div className="flex items-center justify-between gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-semibold text-[#09090B] dark:text-[#FAFAFA] shrink-0">
                                  最新诊断报告
                                </span>
                                <span className="px-1.5 py-0.5 rounded-md bg-[#EEF4FF] dark:bg-[#1E3A8A]/40 text-[#2563EB] dark:text-[#93C5FD] text-[10px] font-medium shrink-0">
                                  {(latestDiagnosis.scope ?? 'summary') === 'single'
                                    ? '累计分析'
                                    : '全部复盘'}
                                </span>
                              </div>
                              <span className="text-[11px] font-num tabular-nums truncate">
                                {new Date(latestDiagnosis.createdAt).toLocaleDateString('zh-CN')}
                                {typeof latestDiagnosis.sourceSessionCount === 'number'
                                  ? ` · ${latestDiagnosis.sourceSessionCount} 组`
                                  : ''}
                              </span>
                            </div>
                            <div className="numa-hide-short flex items-center flex-wrap gap-x-2 text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                              <span>
                                {latestDiagnosis.resolvedModel
                                  ? `模型: ${latestDiagnosis.resolvedModel}`
                                  : latestDiagnosis.model}
                              </span>
                              {typeof latestDiagnosis.latencyMs === 'number' && (
                                <span>· {latestDiagnosis.latencyMs}ms</span>
                              )}
                              {typeof latestDiagnosis.promptTokens === 'number' &&
                              typeof latestDiagnosis.completionTokens === 'number' ? (
                                <span>
                                  · {latestDiagnosis.promptTokens}+{latestDiagnosis.completionTokens} tok
                                </span>
                              ) : typeof latestDiagnosis.totalTokens === 'number' &&
                                latestDiagnosis.totalTokens > 0 ? (
                                <span>· {latestDiagnosis.totalTokens} tok</span>
                              ) : null}
                            </div>
                          </div>

                          {latestDiagnosis.fallbackNote && (
                            <div className="shrink-0 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-500/30 text-[11px] text-amber-700 dark:text-amber-300">
                              {latestDiagnosis.fallbackNote}
                            </div>
                          )}

                          {hasHabitInsights && (
                            <div className="shrink-0">
                              <SegmentedPager
                                size="sm"
                                ariaLabel="最新诊断细节切换"
                                value={reportSection}
                                onChange={setReportSection}
                                items={[
                                  { id: 'core', label: '核心与口诀' },
                                  { id: 'habit', label: '习惯与复盘' },
                                ]}
                              />
                            </div>
                          )}

                          {/* Scrollable inner report body so outer page never scrolls */}
                          <div className="flex-1 min-h-0 overflow-y-auto numa-scroll pr-0.5 space-y-2.5">
                            {reportSection === 'core' || !hasHabitInsights ? (
                              <div className="space-y-2.5 numa-view-in">
                                <p className="text-xs leading-relaxed text-[#09090B] dark:text-[#FAFAFA]">
                                  {latestDiagnosis.diagnosis_summary}
                                </p>

                                {latestDiagnosis.recommended_focus_tags &&
                                  latestDiagnosis.recommended_focus_tags.length > 0 && (
                                    <div className="pt-2 border-t border-[#EAEAEA] dark:border-white/[0.06] space-y-1.5">
                                      <div className="text-[10.5px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                                        AI 推荐优先攻克（点击去课堂）
                                      </div>
                                      <div className="flex flex-nowrap overflow-x-auto no-scrollbar gap-1.5 pb-0.5">
                                        {latestDiagnosis.recommended_focus_tags.map((item) => (
                                          <button
                                            key={item.tag}
                                            type="button"
                                            onClick={() => {
                                              onSelectCoachTag(item.tag);
                                              onChangeSubTab('coach');
                                            }}
                                            className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg border border-[#EAEAEA] dark:border-white/[0.08] bg-[#FAFAFA] dark:bg-white/[0.04] hover:bg-[#F4F4F5] dark:hover:bg-white/[0.08] text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] shrink-0 whitespace-nowrap numa-press"
                                          >
                                            <span className="font-num text-[#2563EB] dark:text-[#60A5FA]">
                                              {TAG_CATALOG[item.tag]?.level}
                                            </span>
                                            <span>
                                              {TAG_CATALOG[item.tag]?.shortLabel ??
                                                TAG_CATALOG[item.tag]?.label ??
                                                item.tag}
                                            </span>
                                            <ArrowRight className="w-3 h-3 text-[#71717A]" />
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  )}

                                {/* Single-item tip carousel (1/N ‹ ›) */}
                                {tips.length > 0 && (
                                  <div className="pt-2 border-t border-[#EAEAEA] dark:border-white/[0.06] space-y-1.5">
                                    <div className="flex items-center justify-between gap-2">
                                      <h3 className="text-[10.5px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                                        针对性速算口诀
                                      </h3>
                                      {tips.length > 1 && (
                                        <div className="flex items-center gap-1 shrink-0">
                                          <span className="text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] mr-0.5">
                                            {safeTipIdx + 1}/{tips.length}
                                          </span>
                                          <button
                                            type="button"
                                            disabled={safeTipIdx <= 0}
                                            onClick={() => setTipIndex((i) => Math.max(0, i - 1))}
                                            aria-label="上一条口诀"
                                            className="w-6 h-6 rounded-md border border-[#E4E4E7] dark:border-white/[0.08] flex items-center justify-center text-[#52525B] dark:text-[#D4D4D8] disabled:opacity-35 numa-press"
                                          >
                                            <ChevronLeft className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            disabled={safeTipIdx >= tips.length - 1}
                                            onClick={() =>
                                              setTipIndex((i) => Math.min(tips.length - 1, i + 1))
                                            }
                                            aria-label="下一条口诀"
                                            className="w-6 h-6 rounded-md border border-[#E4E4E7] dark:border-white/[0.08] flex items-center justify-center text-[#52525B] dark:text-[#D4D4D8] disabled:opacity-35 numa-press"
                                          >
                                            <ChevronRight className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                    <div
                                      key={safeTipIdx}
                                      className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] px-3 py-2 text-xs leading-relaxed text-[#3F3F46] dark:text-[#D4D4D8] flex gap-2 numa-pop-in"
                                    >
                                      <span className="font-num tabular-nums font-semibold text-[#2563EB] dark:text-[#60A5FA] shrink-0">
                                        0{safeTipIdx + 1}.
                                      </span>
                                      <span>{tips[safeTipIdx]}</span>
                                    </div>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-2.5 numa-view-in">
                                {latestDiagnosis.habit_analysis && (
                                  <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] p-2.5 space-y-1">
                                    <div className="text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA]">
                                      输入习惯深度归因
                                    </div>
                                    <p className="text-xs leading-relaxed text-[#3F3F46] dark:text-[#D4D4D8]">
                                      {latestDiagnosis.habit_analysis}
                                    </p>
                                  </div>
                                )}
                                {latestDiagnosis.multi_session_review && (
                                  <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] p-2.5 space-y-1">
                                    <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                                      跨轮次复盘结论
                                    </div>
                                    <p className="text-xs leading-relaxed text-[#3F3F46] dark:text-[#D4D4D8]">
                                      {latestDiagnosis.multi_session_review}
                                    </p>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div
                          ref={archiveListRef}
                          className="flex-1 min-h-0 flex flex-col justify-between numa-view-in"
                        >
                          <div className="flex-1 min-h-0 overflow-y-auto numa-scroll divide-y divide-[#EAEAEA] dark:divide-white/[0.06]">
                            {archivePager.pageItems.map((d) => {
                              const isOpen = expandedArchiveId === d.id;
                              return (
                                <div key={d.id} className="py-2 first:pt-0.5 last:pb-0.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedArchiveId(isOpen ? null : d.id)
                                    }
                                    aria-expanded={isOpen}
                                    className="w-full flex items-center justify-between gap-2 text-left"
                                  >
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="px-1.5 py-0.5 rounded bg-[#F4F4F5] dark:bg-white/[0.06] text-[10px] font-medium text-[#52525B] dark:text-[#A1A1AA] shrink-0">
                                          {(d.scope ?? 'summary') === 'single'
                                            ? '累计'
                                            : '复盘'}
                                        </span>
                                        <span className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                                          {d.next_stage.stage_name}
                                        </span>
                                      </div>
                                      <div className="text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] mt-0.5 truncate">
                                        {new Date(d.createdAt).toLocaleString('zh-CN', {
                                          month: '2-digit',
                                          day: '2-digit',
                                          hour: '2-digit',
                                          minute: '2-digit',
                                        })}{' '}
                                        · {d.resolvedModel ?? d.model}
                                        {' · '}目标{' '}
                                        {Math.round(d.next_stage.target_accuracy * 100)}%/
                                        {(d.next_stage.target_avg_ms / 1000).toFixed(1)}s
                                      </div>
                                    </div>
                                    <ChevronDown
                                      className={`w-4 h-4 text-[#A1A1AA] shrink-0 transition-transform duration-200 ease-out ${
                                        isOpen ? 'rotate-180' : ''
                                      }`}
                                    />
                                  </button>

                                  <div className="numa-collapse" data-open={isOpen}>
                                    <div className="numa-collapse-inner">
                                      <div className="pt-2 mt-2 space-y-1.5 border-t border-[#EAEAEA] dark:border-white/[0.06]">
                                        <p className="text-xs text-[#52525B] dark:text-[#D4D4D8] leading-relaxed">
                                          {d.diagnosis_summary}
                                        </p>
                                        {d.habit_analysis && (
                                          <p className="text-xs text-[#2563EB] dark:text-[#60A5FA] leading-relaxed">
                                            习惯归因：{d.habit_analysis}
                                          </p>
                                        )}
                                        {d.multi_session_review && (
                                          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] leading-relaxed">
                                            多轮复盘：{d.multi_session_review}
                                          </p>
                                        )}
                                        <ol className="space-y-1">
                                          {d.tips.map((tip, tipIdx) => (
                                            <li
                                              key={tipIdx}
                                              className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA] flex gap-2"
                                            >
                                              <span className="font-num tabular-nums shrink-0">
                                                0{tipIdx + 1}.
                                              </span>
                                              <span>{tip}</span>
                                            </li>
                                          ))}
                                        </ol>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <ListPager
                            compact
                            page={archivePager.page}
                            totalPages={archivePager.totalPages}
                            onChange={archivePager.setPage}
                          />
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center py-4 text-center space-y-2.5">
                      <div className="w-9 h-9 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#F4F5F8] dark:bg-white/[0.04] flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA]">
                        <Compass className="w-4 h-4" />
                      </div>
                      <div className="space-y-1">
                        <h3 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                          {sessions.length === 0
                            ? '完成首次摸底，开启专属诊断'
                            : '你的第一份 AI 诊断已准备就绪'}
                        </h3>
                        <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] leading-relaxed">
                          {sessions.length === 0
                            ? '完成 20 题阶梯摸底，即可汇总毫秒级数据生成专属口诀。'
                            : '点击上方按钮即可生成个性化速算技巧与下一阶段计划。'}
                        </p>
                      </div>
                      {sessions.length === 0 && (
                        <button
                          type="button"
                          onClick={onStartPlacement}
                          className="inline-flex items-center justify-center gap-1.5 px-4 h-9 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#FAFAFA] dark:hover:bg-white/[0.04] numa-press"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>去完成首次摸底测试</span>
                        </button>
                      )}
                    </div>
                  )}
                </section>
              </>
            ),
          },
          {
            key: 'coach',
            render: () => (
              <CoachPanel
                selectedTag={coachSelectedTag}
                onSelectTag={onSelectCoachTag}
                recommendations={coachRecommendationsInfo.items}
                recommendationSource={coachRecommendationsInfo.source}
                recommendationSummary={coachRecommendationsInfo.summary}
                recommending={coachRecLoading}
                onRefreshRecommendations={onRefreshCoachRecommendations}
                sessions={sessions}
                lessons={lessons}
                aiConfig={aiConfig}
                loading={coachLoading}
                replying={coachReplying}
                error={coachError}
                onGenerateLesson={onGenerateLesson}
                onSendFollowUp={onSendCoachFollowUp}
                onStartTagDrill={onStartTagDrill}
                onOpenSettings={onOpenSettings}
              />
            ),
          },
        ]}
      />

      {/* Diagnosis Parameters Bottom Drawer */}
      {diagDrawerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px] numa-view-in"
          onClick={() => setDiagDrawerOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="AI 诊断参数设置"
            className="w-full max-w-md rounded-t-3xl bg-white dark:bg-[#111115] border-t border-x border-[#E4E4E7] dark:border-white/[0.1] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3.5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                诊断参数设置
              </div>
              <button
                type="button"
                onClick={() => setDiagDrawerOpen(false)}
                aria-label="关闭抽屉"
                className="w-7 h-7 rounded-lg bg-[#F4F5F8] dark:bg-white/[0.06] flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] numa-press"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Connection Status Row */}
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06]">
              <div className="flex items-center gap-2 min-w-0 text-[11px]">
                <span className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass}`} />
                <span className="text-[#3F3F46] dark:text-[#D4D4D8] truncate font-num">
                  {verificationMatchesModel && lastVerified?.ok
                    ? `已实测 · ${lastVerified.resolvedModel ?? lastVerified.model}${typeof lastVerified.latencyMs === 'number' ? ` · ${lastVerified.latencyMs}ms` : ''}`
                    : verificationMatchesModel && lastVerified && !lastVerified.ok
                      ? `未通过：${lastVerified.error ?? '请检查配置'}`
                      : hasApiKey
                        ? `${activeModel} · 未验证连通`
                        : '未配置 API Key'}
                </span>
              </div>
              <button
                type="button"
                disabled={verifyingModel || !hasApiKey}
                onClick={() => void onVerifyCurrentModel()}
                className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg border border-[#E4E4E7] dark:border-white/[0.09] bg-white dark:bg-[#18181D] text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] shrink-0 disabled:opacity-40 numa-press"
              >
                {verifyingModel ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <PlugZap className="w-3 h-3" />
                )}
                <span>{verifyingModel ? '验证中' : '测连通'}</span>
              </button>
            </div>

            {/* Thinking Depth */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-[#52525B] dark:text-[#A1A1AA]">
                  思考深度
                </span>
                <span className="font-num text-[#71717A] dark:text-[#A1A1AA] truncate">
                  {thinkingInfo.badge}
                </span>
              </div>
              <SegmentedPager
                size="sm"
                ariaLabel="AI 思考深度调节"
                value={effectiveThinkingMode}
                onChange={onChangeThinkingMode}
                items={thinkingOptions.map((opt) => ({
                  id: opt.value,
                  label: thinkingOptions.length >= 6 ? opt.shortLabel : opt.label,
                }))}
              />
            </div>

            {/* Analysis Mode */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-[#52525B] dark:text-[#A1A1AA]">
                  分析模式
                </span>
                <span className="font-num tabular-nums text-[#2563EB] dark:text-[#60A5FA] truncate">
                  预计 ~{tokenEstimate.estimatedInputTokens} tok · {tokenEstimate.sessionsAnalyzed} 组
                </span>
              </div>
              <SegmentedPager
                size="sm"
                ariaLabel="AI 分析模式切换"
                value={diagnosisScope}
                onChange={onChangeDiagnosisScope}
                items={[
                  {
                    id: 'single',
                    label: '累计分析',
                    icon: Zap,
                    badge:
                      diagnosisScope === 'single' && eligibility.newSessionsCount > 0
                        ? eligibility.newSessionsCount
                        : undefined,
                  },
                  { id: 'summary', label: '全部复盘', icon: Layers },
                ]}
              />
              <p className="text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                {diagnosisScope === 'single'
                  ? '增量累计模式：每组训练结束后自动继续积累，等你主动点击分析时再统一压缩诊断。'
                  : '压缩全周期复盘：将全部历史分阶段浓缩为早 / 中 / 近期关键指标，严控上下文。'}
              </p>
            </div>

            {eligibility.canOverwrite && (
              <button
                type="button"
                disabled={diagnosisLoading}
                onClick={() => {
                  setDiagDrawerOpen(false);
                  onRunDiagnosis(diagnosisScope, true);
                }}
                className="w-full h-9 rounded-xl border border-[#E4E4E7] dark:border-white/[0.08] text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8] flex items-center justify-center gap-1.5 disabled:opacity-40 numa-press"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>
                  覆盖重算最近{diagnosisScope === 'single' ? '累计分析' : '全部复盘'}（不重复归档）
                </span>
              </button>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setDiagDrawerOpen(false);
                  onOpenSettings();
                }}
                className="px-3 h-10 rounded-xl border border-[#E4E4E7] dark:border-white/[0.08] text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] inline-flex items-center gap-1.5 shrink-0 numa-press"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>模型设置</span>
              </button>
              <button
                type="button"
                onClick={() => setDiagDrawerOpen(false)}
                className="flex-1 h-10 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium numa-press"
              >
                完成
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Compass,
  GraduationCap,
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
import { ListPager, usePagination } from './ListPager';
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

  const latestDiagnosis = diagnoses[0] ?? null;
  const archivedDiagnoses = useMemo(() => diagnoses.slice(1), [diagnoses]);
  const archivePager = usePagination(archivedDiagnoses, 3);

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

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Fixed Header */}
      <header className="shrink-0 px-5 pt-safe pb-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
            训练计划与教练
          </h1>
          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5 truncate">
            本地权重抽题 · AI 诊断 · 技巧课堂
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          className="numa-surface inline-flex items-center gap-1.5 px-2.5 h-8 rounded-xl text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] max-w-[140px] shrink-0 numa-press"
          title="前往设置调整模型或 Key"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              verificationMatchesModel && lastVerified?.ok
                ? 'bg-emerald-500'
                : verificationMatchesModel && lastVerified && !lastVerified.ok
                  ? 'bg-rose-500'
                  : hasApiKey
                    ? 'bg-[#2563EB] dark:bg-[#60A5FA]'
                    : 'bg-[#A1A1AA]'
            }`}
          />
          <span className="truncate font-num">{activePreset.shortName}</span>
          <Settings2 className="w-3 h-3 shrink-0 opacity-75" />
        </button>
      </header>

      {/* Top Segmented Pager */}
      <div className="shrink-0 px-5 pb-3">
        <SegmentedPager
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
                  : diagnoses.length > 0
                    ? diagnoses.length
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

      {/* Paginated Viewport */}
      <PagedViewport
        activeIndex={PLAN_PAGES.indexOf(activeSubTab)}
        pageCount={PLAN_PAGES.length}
        pageKey={activeSubTab}
        onChangeIndex={(idx) => onChangeSubTab(PLAN_PAGES[idx])}
        contentClassName="px-5 pb-4 space-y-3.5"
        pages={[
          {
            key: 'stage',
            render: () => (
              <>
                {todayProgress.isStageGoalMet && (
                  <div className="numa-surface rounded-2xl px-4 py-3 border-emerald-500/30 bg-emerald-50/75 dark:bg-emerald-950/30 flex items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300 numa-pop-in">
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

                <section className="numa-surface-hero rounded-2xl p-5 space-y-4">
              <div>
                <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  当前执行阶段
                </div>
                <h2 className="mt-1 text-lg font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
                  {currentPlan.stage_name}
                </h2>
              </div>

              {/* 3 Targets Row */}
              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#EAEAEA]/80 dark:border-white/[0.06]">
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
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-xs text-[#71717A] dark:text-[#A1A1AA]">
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
                className="numa-btn-primary w-full h-12 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2"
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
                {/* Compact AI Control Card */}
                <section className="numa-surface rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06]">
                <div className="flex items-center gap-2 min-w-0 text-[11px]">
                  {verificationMatchesModel && lastVerified?.ok ? (
                    <>
                      <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                      <span className="text-emerald-700 dark:text-emerald-300 font-num truncate">
                        已实测可用 · {lastVerified.resolvedModel ?? lastVerified.model}
                        {typeof lastVerified.latencyMs === 'number'
                          ? ` · ${lastVerified.latencyMs}ms`
                          : ''}
                      </span>
                    </>
                  ) : verificationMatchesModel && lastVerified && !lastVerified.ok ? (
                    <>
                      <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                      <span className="text-rose-600 dark:text-rose-400 truncate">
                        实测未通过：{lastVerified.error ?? '请检查配置'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="w-2 h-2 rounded-full bg-[#A1A1AA] shrink-0" />
                      <span className="text-[#71717A] dark:text-[#A1A1AA] truncate">
                        {hasApiKey
                          ? `${activeModel} · 尚未验证连通性`
                          : '未配置 API Key，点击右上角去配置'}
                      </span>
                    </>
                  )}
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

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#71717A] dark:text-[#A1A1AA]">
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

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#71717A] dark:text-[#A1A1AA]">
                    分析模式
                  </span>
                  <span className="font-num tabular-nums text-[#2563EB] dark:text-[#60A5FA] truncate">
                    预计输入 ~{tokenEstimate.estimatedInputTokens} tok
                    {sessions.length > 0
                      ? diagnosisScope === 'single'
                        ? ` · 累计 ${tokenEstimate.sessionsAnalyzed} 组 / ${tokenEstimate.totalQuestions} 题`
                        : ` · ${tokenEstimate.sessionsAnalyzed} 组压缩`
                      : ''}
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

              {diagnosisNotice && !diagnosisError && (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2 numa-pop-in"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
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
                  className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5 numa-pop-in"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-2 flex-1 min-w-0">
                    <p className="leading-relaxed break-words">{diagnosisError}</p>
                    <div className="flex items-center gap-3 flex-wrap">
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
                          className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg bg-rose-600 text-white font-medium text-xs transition-opacity hover:opacity-90 disabled:opacity-50"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>一键重试</span>
                        </button>
                      )}
                      {!hasApiKey && (
                        <button
                          type="button"
                          onClick={onOpenSettings}
                          className="underline font-medium"
                        >
                          前往「设置」配置 API Key
                        </button>
                      )}
                      {sessions.length === 0 && (
                        <button
                          type="button"
                          onClick={onStartPlacement}
                          className="underline font-medium"
                        >
                          先去做首次摸底测试
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <p className="text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {eligibility.hint}
                </p>

                <button
                  type="button"
                  disabled={diagnosisLoading || !eligibility.canGenerateNew}
                  onClick={() => onRunDiagnosis(diagnosisScope, false)}
                  className="numa-btn-primary w-full h-11 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium flex items-center justify-center gap-2 disabled:opacity-40"
                >
                  {diagnosisLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>
                        {diagnosisScope === 'single'
                          ? `正在按所选思考深度分析累计 ${tokenEstimate.sessionsAnalyzed} 组...`
                          : '正在按所选思考深度压缩全周期复盘...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>
                        {eligibility.reason === 'no_sessions'
                          ? '请先完成至少 1 组练习'
                          : eligibility.reason === 'no_new_practice'
                            ? '完成新练习后将继续累计待分析批次'
                            : diagnosisScope === 'single'
                              ? `分析已累计 ${eligibility.newSessionsCount} 组训练（${eligibility.newQuestionsCount} 题）`
                              : '生成全周期压缩总结复盘'}
                      </span>
                    </>
                  )}
                </button>

                {eligibility.canOverwrite && (
                  <button
                    type="button"
                    disabled={diagnosisLoading}
                    onClick={() => onRunDiagnosis(diagnosisScope, true)}
                    className="w-full h-9 rounded-xl border border-[#E4E4E7] dark:border-white/[0.08] text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] flex items-center justify-center gap-1.5 disabled:opacity-40 numa-press"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>
                      覆盖重算最近
                      {diagnosisScope === 'single' ? '累计分析' : '全部复盘'}
                      （不重复归档）
                    </span>
                  </button>
                )}
              </div>
            </section>

            {/* Report & Archive Paginated Card */}
            <section className="numa-surface rounded-2xl p-4 space-y-3">
              {latestDiagnosis ? (
                <>
                  {archivedDiagnoses.length > 0 && (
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
                  )}

                  {diagReportTab === 'latest' || archivedDiagnoses.length === 0 ? (
                    <div className="space-y-3 numa-view-in">
                      <div className="space-y-1">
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
                          <span className="font-num tabular-nums truncate">
                            {new Date(latestDiagnosis.createdAt).toLocaleDateString('zh-CN')}
                            {typeof latestDiagnosis.sourceSessionCount === 'number'
                              ? ` · ${latestDiagnosis.sourceSessionCount} 组练习`
                              : ''}
                          </span>
                        </div>
                        <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                          <span>
                            {latestDiagnosis.resolvedModel
                              ? `实际模型: ${latestDiagnosis.resolvedModel}`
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
                          {latestDiagnosis.thoughtTokens ? (
                            <span>· 思考 {latestDiagnosis.thoughtTokens} tok</span>
                          ) : null}
                        </div>
                      </div>

                      {latestDiagnosis.fallbackNote && (
                        <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-500/30 text-[11px] text-amber-700 dark:text-amber-300">
                          {latestDiagnosis.fallbackNote}
                        </div>
                      )}

                      {hasHabitInsights && (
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
                      )}

                      {reportSection === 'core' || !hasHabitInsights ? (
                        <div className="space-y-3 numa-view-in">
                          <p className="text-xs leading-relaxed text-[#09090B] dark:text-[#FAFAFA]">
                            {latestDiagnosis.diagnosis_summary}
                          </p>

                          {latestDiagnosis.recommended_focus_tags &&
                            latestDiagnosis.recommended_focus_tags.length > 0 && (
                              <div className="pt-2 border-t border-[#EAEAEA] dark:border-white/[0.06] space-y-1.5">
                                <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                                  AI 推荐优先攻克（点击去技巧课堂）
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {latestDiagnosis.recommended_focus_tags.map((item) => (
                                    <button
                                      key={item.tag}
                                      type="button"
                                      onClick={() => {
                                        onSelectCoachTag(item.tag);
                                        onChangeSubTab('coach');
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg border border-[#EAEAEA] dark:border-white/[0.08] bg-[#FAFAFA] dark:bg-white/[0.04] hover:bg-[#F4F4F5] dark:hover:bg-white/[0.08] text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] numa-press"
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

                          <div className="pt-2.5 border-t border-[#EAEAEA] dark:border-white/[0.06] space-y-2">
                            <h3 className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                              针对性速算口诀与技巧
                            </h3>
                            <ol className="space-y-1.5">
                              {latestDiagnosis.tips.map((tip, idx) => (
                                <li
                                  key={idx}
                                  className="text-xs leading-relaxed text-[#3F3F46] dark:text-[#D4D4D8] flex gap-2"
                                >
                                  <span className="font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] shrink-0">
                                    0{idx + 1}.
                                  </span>
                                  <span>{tip}</span>
                                </li>
                              ))}
                            </ol>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2.5 numa-view-in">
                          {latestDiagnosis.habit_analysis && (
                            <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] p-3 space-y-1">
                              <div className="text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA]">
                                输入习惯深度归因
                              </div>
                              <p className="text-xs leading-relaxed text-[#3F3F46] dark:text-[#D4D4D8]">
                                {latestDiagnosis.habit_analysis}
                              </p>
                            </div>
                          )}
                          {latestDiagnosis.multi_session_review && (
                            <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] p-3 space-y-1">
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
                  ) : (
                    <div className="space-y-1 numa-view-in">
                      <div className="divide-y divide-[#EAEAEA] dark:divide-white/[0.06]">
                        {archivePager.pageItems.map((d) => {
                          const isOpen = expandedArchiveId === d.id;
                          return (
                            <div key={d.id} className="py-2.5 first:pt-0.5 last:pb-0.5">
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
                                  <div className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] mt-0.5 truncate">
                                    {new Date(d.createdAt).toLocaleString('zh-CN', {
                                      month: '2-digit',
                                      day: '2-digit',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}{' '}
                                    · {d.resolvedModel ?? d.model}
                                    {typeof d.latencyMs === 'number'
                                      ? ` · ${d.latencyMs}ms`
                                      : ''}
                                    {typeof d.totalTokens === 'number' &&
                                    d.totalTokens > 0
                                      ? ` · ${d.totalTokens} tok`
                                      : ''}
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
                                  <div className="pt-2.5 mt-2 space-y-2 border-t border-[#EAEAEA] dark:border-white/[0.06]">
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
                        page={archivePager.page}
                        totalPages={archivePager.totalPages}
                        onChange={archivePager.setPage}
                      />
                    </div>
                  )}
                </>
              ) : (
                <div className="py-3 text-center space-y-2.5">
                  <div className="w-9 h-9 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#F4F5F8] dark:bg-white/[0.04] flex items-center justify-center mx-auto text-[#52525B] dark:text-[#A1A1AA]">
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
                        ? '只需 2 分钟完成 20 题阶梯摸底，即可汇总毫秒级数据生成专属速算口诀。'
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
    </div>
  );
}

import { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Compass,
  Loader2,
  Play,
  RotateCcw,
  Settings2,
  Sparkles,
} from 'lucide-react';
import type {
  AIConfig,
  AIDiagnosisResult,
  AIStagePlan,
  SessionRecord,
  ThinkingMode,
} from '../types/numa';
import type { TodayProgress } from '../engine/analytics';
import {
  describeThinkingBehavior,
  getProviderMeta,
  requestAIDiagnosis,
  THINKING_MODE_OPTIONS,
} from '../engine/aiService';
import { TAG_CATALOG } from '../engine/tagCatalog';

interface PlanViewProps {
  currentPlan: AIStagePlan;
  diagnoses: AIDiagnosisResult[];
  sessions: SessionRecord[];
  aiConfig: AIConfig;
  todayProgress: TodayProgress;
  onStartPlacement: () => void;
  onStartPlanDrill: () => void;
  onApplyDiagnosis: (result: AIDiagnosisResult) => void;
  onChangeThinkingMode: (mode: ThinkingMode) => void;
  onOpenSettings: () => void;
}

export function PlanView({
  currentPlan,
  diagnoses,
  sessions,
  aiConfig,
  todayProgress,
  onStartPlacement,
  onStartPlanDrill,
  onApplyDiagnosis,
  onChangeThinkingMode,
  onOpenSettings,
}: PlanViewProps) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [expandedArchiveId, setExpandedArchiveId] = useState<string | null>(
    null
  );

  const activePreset = getProviderMeta(aiConfig.activeProvider);
  const activeProviderCfg = aiConfig.providers[aiConfig.activeProvider];
  const hasApiKey = activeProviderCfg.apiKey.trim().length > 0;
  const thinkingMode: ThinkingMode = activeProviderCfg.thinkingMode ?? 'auto';
  const thinkingInfo = describeThinkingBehavior(
    aiConfig.activeProvider,
    activeProviderCfg.model,
    thinkingMode,
    activeProviderCfg.baseUrl
  );

  const latestDiagnosis = diagnoses[0] ?? null;
  const archivedDiagnoses = diagnoses.slice(1);

  const dailyPct = Math.min(
    100,
    Math.round(
      (todayProgress.completedQuestions /
        Math.max(1, todayProgress.dailyTarget)) *
        100
    )
  );

  const handleRunDiagnosis = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const result = await requestAIDiagnosis(aiConfig, sessions, currentPlan);
      onApplyDiagnosis(result);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'AI 诊断请求失败，请检查网络或配置'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="px-5 pt-safe pb-28 space-y-5 numa-view-in">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
          训练计划
        </h1>
        <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
          本地权重抽题 · AI 诊断自适应进阶
        </p>
      </header>

      {/* Card 1: Current Stage Plan (with integrated goal-met strip) */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] overflow-hidden">
        {todayProgress.isStageGoalMet && (
          <div className="px-5 py-3 border-b border-emerald-500/25 bg-emerald-50/70 dark:bg-emerald-950/30 flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="font-medium">
              本阶段今日题量、正确率与速度均已达标，可发起 AI 进阶诊断
            </span>
          </div>
        )}

        <div className="p-5 space-y-4">
          <div>
            <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              当前执行阶段
            </div>
            <h2 className="mt-1 text-lg font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
              {currentPlan.stage_name}
            </h2>
          </div>

          {/* 3 Targets Row */}
          <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[#EAEAEA] dark:border-[#27272A]">
            <div className="pt-3">
              <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                今日进度
              </div>
              <div className="mt-1 text-base font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                {todayProgress.completedQuestions}/{currentPlan.daily_questions}
              </div>
            </div>
            <div className="pt-3">
              <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                目标正确率
              </div>
              <div className="mt-1 text-base font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                {Math.round(currentPlan.target_accuracy * 100)}%
              </div>
            </div>
            <div className="pt-3">
              <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                目标单题耗时
              </div>
              <div className="mt-1 text-base font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                {(currentPlan.target_avg_ms / 1000).toFixed(1)}s
              </div>
            </div>
          </div>

          <div className="w-full h-1.5 rounded-full bg-[#F4F4F5] dark:bg-[#1C1C20] overflow-hidden">
            <div
              className="h-full bg-[#2563EB] dark:bg-[#3B82F6] transition-[width] duration-300 ease-out"
              style={{ width: `${dailyPct}%` }}
            />
          </div>

          {/* Tag Weights Distribution */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between text-xs text-[#71717A] dark:text-[#A1A1AA]">
              <span>本地出题器权重配比</span>
              <span className="font-num tabular-nums">总计 100%</span>
            </div>
            <div className="space-y-2">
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
                    <div className="w-full h-1 rounded-full bg-[#F4F4F5] dark:bg-[#1C1C20] overflow-hidden">
                      <div
                        className="h-full bg-[#18181B] dark:bg-[#E4E4E7] transition-[width] duration-300 ease-out"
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
            className="w-full h-12 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2 numa-press"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>开始今日计划训练</span>
          </button>
        </div>
      </section>

      {/* Card 2: Unified AI Coach Diagnosis, Thinking Depth & Archive */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] overflow-hidden">
        {/* Control Header & Trigger */}
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
              AI 深度诊断
            </h2>
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-lg bg-[#F4F4F5] dark:bg-[#141417] text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] max-w-[200px] transition-colors"
              title="前往设置调整模型或 Key"
            >
              <Settings2 className="w-3 h-3 shrink-0" />
              <span className="truncate font-num">
                {activePreset.shortName} ·{' '}
                {activeProviderCfg.model || (hasApiKey ? '未选模型' : '未配 Key')}
              </span>
            </button>
          </div>

          {/* Inline Thinking Depth Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[#71717A] dark:text-[#A1A1AA]">
                思考深度
              </span>
              <span className="font-num text-[#71717A] dark:text-[#A1A1AA] truncate">
                {thinkingInfo.badge}
              </span>
            </div>
            <div
              className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-[#F4F4F5] dark:bg-[#141417]"
              role="radiogroup"
              aria-label="AI 思考深度调节"
            >
              {THINKING_MODE_OPTIONS.map((opt) => {
                const selected = thinkingMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => onChangeThinkingMode(opt.value)}
                    className={`h-7 rounded-lg text-xs font-medium transition-[background-color,color] duration-150 ${
                      selected
                        ? 'bg-white dark:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA]'
                        : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 p-3.5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5 numa-pop-in"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-2.5 flex-1 min-w-0">
                <p className="leading-relaxed break-words">{errorMsg}</p>
                <div className="flex items-center gap-3 flex-wrap">
                  {sessions.length > 0 && hasApiKey && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleRunDiagnosis}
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

          <button
            type="button"
            disabled={loading}
            onClick={handleRunDiagnosis}
            className="w-full h-11 rounded-xl border border-[#18181B] dark:border-[#FAFAFA] bg-transparent text-[#09090B] dark:text-[#FAFAFA] text-sm font-medium flex items-center justify-center gap-2 hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] disabled:opacity-50 numa-press"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>正在分析本地答题数据...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>生成 AI 深度诊断与新计划</span>
              </>
            )}
          </button>
        </div>

        {/* Embedded Latest Diagnosis OR Warm Empty State */}
        <div className="border-t border-[#EAEAEA] dark:border-[#27272A] p-5">
          {latestDiagnosis ? (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                  最新诊断报告
                </span>
                <span className="font-num tabular-nums truncate">
                  {new Date(latestDiagnosis.createdAt).toLocaleDateString('zh-CN')}{' '}
                  · {latestDiagnosis.model}
                  {latestDiagnosis.thoughtTokens
                    ? ` · 思考 ${latestDiagnosis.thoughtTokens} tok`
                    : ''}
                </span>
              </div>

              <p className="text-sm leading-relaxed text-[#09090B] dark:text-[#FAFAFA]">
                {latestDiagnosis.diagnosis_summary}
              </p>

              <div className="pt-3 border-t border-[#EAEAEA] dark:border-[#27272A] space-y-2">
                <h3 className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                  针对性速算口诀与技巧
                </h3>
                <ol className="space-y-2">
                  {latestDiagnosis.tips.map((tip, idx) => (
                    <li
                      key={idx}
                      className="text-xs leading-relaxed text-[#3F3F46] dark:text-[#D4D4D8] flex gap-2.5"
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
            <div className="py-2 text-center space-y-2.5">
              <div className="w-9 h-9 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141417] flex items-center justify-center mx-auto text-[#52525B] dark:text-[#A1A1AA]">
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
                  className="inline-flex items-center justify-center gap-1.5 px-4 h-9 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#FAFAFA] dark:hover:bg-[#141417] numa-press"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>去完成首次摸底测试</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Embedded Archive Footer (only past diagnoses beyond latest) */}
        {archivedDiagnoses.length > 0 && (
          <div className="border-t border-[#EAEAEA] dark:border-[#27272A]">
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              aria-expanded={showHistory}
              className="w-full px-5 h-11 flex items-center justify-between text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] hover:bg-[#FAFAFA] dark:hover:bg-[#141417] transition-colors"
            >
              <span className="flex items-center gap-2">
                <BookOpen className="w-3.5 h-3.5" />
                <span>历史诊断档案 ({archivedDiagnoses.length})</span>
              </span>
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-200 ease-out ${
                  showHistory ? 'rotate-180' : ''
                }`}
              />
            </button>

            <div className="numa-collapse" data-open={showHistory}>
              <div className="numa-collapse-inner">
                <div className="divide-y divide-[#EAEAEA] dark:divide-[#27272A] border-t border-[#EAEAEA] dark:border-[#27272A]">
                  {archivedDiagnoses.map((d) => {
                    const isOpen = expandedArchiveId === d.id;
                    return (
                      <div key={d.id} className="px-5 py-3.5">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedArchiveId(isOpen ? null : d.id)
                          }
                          aria-expanded={isOpen}
                          className="w-full flex items-center justify-between gap-2 text-left"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                              {d.next_stage.stage_name}
                            </div>
                            <div className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                              {new Date(d.createdAt).toLocaleString('zh-CN', {
                                month: '2-digit',
                                day: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}{' '}
                              · {d.model} · 目标{' '}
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
                            <div className="pt-2.5 mt-2.5 space-y-2 border-t border-[#EAEAEA] dark:border-[#27272A]">
                              <p className="text-xs text-[#52525B] dark:text-[#D4D4D8] leading-relaxed">
                                {d.diagnosis_summary}
                              </p>
                              <ol className="space-y-1.5">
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
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Play,
  Settings2,
  Sparkles,
} from 'lucide-react';
import type {
  AIConfig,
  AIDiagnosisResult,
  AIStagePlan,
  SessionRecord,
} from '../types/numa';
import type { TodayProgress } from '../engine/analytics';
import { getProviderMeta, requestAIDiagnosis } from '../engine/aiService';
import { TAG_CATALOG } from '../engine/tagCatalog';

interface PlanViewProps {
  currentPlan: AIStagePlan;
  diagnoses: AIDiagnosisResult[];
  sessions: SessionRecord[];
  aiConfig: AIConfig;
  todayProgress: TodayProgress;
  onStartPlanDrill: () => void;
  onApplyDiagnosis: (result: AIDiagnosisResult) => void;
  onOpenSettings: () => void;
}

export function PlanView({
  currentPlan,
  diagnoses,
  sessions,
  aiConfig,
  todayProgress,
  onStartPlanDrill,
  onApplyDiagnosis,
  onOpenSettings,
}: PlanViewProps) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const activePreset = getProviderMeta(aiConfig.activeProvider);
  const activeProviderCfg = aiConfig.providers[aiConfig.activeProvider];
  const hasApiKey = activeProviderCfg.apiKey.trim().length > 0;
  const latestDiagnosis = diagnoses[0] ?? null;

  const dailyPct = Math.min(
    100,
    Math.round(
      (todayProgress.completedQuestions / Math.max(1, todayProgress.dailyTarget)) *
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
    <div className="px-5 pt-4 pb-28 space-y-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
          训练计划
        </h1>
        <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
          本地权重抽题 · AI 诊断自适应进阶
        </p>
      </header>

      {/* Stage Goal Reached Banner */}
      {todayProgress.isStageGoalMet && (
        <section className="rounded-2xl border border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-2">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 text-sm font-semibold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>本阶段今日目标已全部达标</span>
          </div>
          <p className="text-xs leading-relaxed text-emerald-800/80 dark:text-emerald-200/80">
            你已完成今日题量，且正确率与单题速度均达到目标阈值，建议发起新一轮 AI 深度诊断进入下一进阶阶段。
          </p>
        </section>
      )}

      {/* Active Stage Card */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-5 space-y-4">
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
            className="h-full bg-[#2563EB] dark:bg-[#3B82F6] transition-[width] duration-300"
            style={{ width: `${dailyPct}%` }}
          />
        </div>

        {/* Tag Weights Distribution */}
        <div className="space-y-2.5 pt-2">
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
                      className="h-full bg-[#18181B] dark:bg-[#E4E4E7]"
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
          className="w-full h-12 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
        >
          <Play className="w-4 h-4 fill-current" />
          <span>开始今日计划训练</span>
        </button>
      </section>

      {/* AI Diagnosis Trigger Section */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
              AI 深度诊断与规划
            </h2>
            <p className="mt-1 text-xs text-[#71717A] dark:text-[#A1A1AA] leading-relaxed">
              汇总本地错题标签与毫秒耗时，由大模型分析薄弱环节、传授速算技巧并下发下一阶段权重。
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-[#71717A] dark:text-[#A1A1AA] py-2 border-y border-[#EAEAEA] dark:border-[#27272A]">
          <span className="truncate pr-2">
            当前模型：{activePreset.shortName} ·{' '}
            <span className="font-num">
              {activeProviderCfg.model || '未填模型'}
            </span>
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex items-center gap-1 text-[#2563EB] dark:text-[#60A5FA] whitespace-nowrap shrink-0"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>{hasApiKey ? '切换配置' : '去配置 Key'}</span>
          </button>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 p-3.5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-2 flex-1 min-w-0">
              <p className="leading-relaxed break-words">{errorMsg}</p>
              {!hasApiKey && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="underline font-medium"
                >
                  立即前往「设置」填入 API Key
                </button>
              )}
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={loading}
          onClick={handleRunDiagnosis}
          className="w-full h-11 rounded-xl border border-[#18181B] dark:border-[#FAFAFA] bg-transparent text-[#09090B] dark:text-[#FAFAFA] text-sm font-medium flex items-center justify-center gap-2 transition-colors hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] disabled:opacity-50"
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
      </section>

      {/* Latest Diagnosis & Speed-Math Tips */}
      {latestDiagnosis ? (
        <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-5 space-y-4">
          <div className="flex items-center justify-between text-xs text-[#71717A] dark:text-[#A1A1AA]">
            <span>最新诊断报告</span>
            <span className="font-num tabular-nums">
              {new Date(latestDiagnosis.createdAt).toLocaleDateString('zh-CN')} ·{' '}
              {latestDiagnosis.model}
            </span>
          </div>

          <p className="text-sm leading-relaxed text-[#09090B] dark:text-[#FAFAFA]">
            {latestDiagnosis.diagnosis_summary}
          </p>

          <div className="pt-3 border-t border-[#EAEAEA] dark:border-[#27272A] space-y-2.5">
            <h3 className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
              针对性速算技巧
            </h3>
            <ol className="space-y-2.5">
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
        </section>
      ) : (
        <section className="rounded-2xl border border-dashed border-[#D4D4D8] dark:border-[#27272A] p-5 text-center space-y-1.5">
          <p className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
            尚无 AI 诊断记录
          </p>
          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] leading-relaxed">
            完成 1~2 组练习后，在「设置」中填入任意厂商 API Key 即可解锁专属速算技巧与动态出题权重。
          </p>
        </section>
      )}

      {/* Past Diagnoses History */}
      {diagnoses.length > 1 && (
        <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            aria-expanded={showHistory}
            className="w-full px-4 h-12 flex items-center justify-between text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
          >
            <span>历史诊断记录 ({diagnoses.length - 1})</span>
            {showHistory ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>

          {showHistory && (
            <div className="divide-y divide-[#EAEAEA] dark:divide-[#27272A] border-t border-[#EAEAEA] dark:border-[#27272A]">
              {diagnoses.slice(1).map((d) => (
                <div key={d.id} className="p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                      {d.next_stage.stage_name}
                    </span>
                    <span className="font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                      {new Date(d.createdAt).toLocaleDateString('zh-CN')}
                    </span>
                  </div>
                  <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] leading-relaxed">
                    {d.diagnosis_summary}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

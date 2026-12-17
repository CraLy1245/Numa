import {
  CheckCircle2,
  ChevronRight,
  Flame,
  Moon,
  Play,
  Sun,
} from 'lucide-react';
import type { AIStagePlan, LevelId, ReviewItem } from '../types/numa';
import { LEVEL_CATALOG } from '../engine/tagCatalog';
import type { TodayProgress } from '../engine/analytics';

interface TrainViewProps {
  theme: 'light' | 'dark';
  defaultQuestionCount: number;
  placementCompleted: boolean;
  estimatedLevel: LevelId;
  currentPlan: AIStagePlan;
  todayProgress: TodayProgress;
  reviewQueue: ReviewItem[];
  hasAnyHistory: boolean;
  onToggleTheme: () => void;
  onSetQuestionCount: (count: number) => void;
  onStartPlacement: () => void;
  onStartPlanDrill: () => void;
  onStartReviewDrill: () => void;
  onStartLevelDrill: (level: LevelId) => void;
}

const QUESTION_COUNTS = [10, 15, 20];

export function TrainView({
  theme,
  defaultQuestionCount,
  placementCompleted,
  estimatedLevel,
  currentPlan,
  todayProgress,
  reviewQueue,
  hasAnyHistory,
  onToggleTheme,
  onSetQuestionCount,
  onStartPlacement,
  onStartPlanDrill,
  onStartReviewDrill,
  onStartLevelDrill,
}: TrainViewProps) {
  const dailyPct = Math.min(
    100,
    Math.round(
      (todayProgress.completedQuestions /
        Math.max(1, todayProgress.dailyTarget)) *
        100
    )
  );

  const wrongCount = reviewQueue.filter(
    (item) => item.reason === 'wrong' || item.reason === 'both'
  ).length;
  const slowCount = reviewQueue.filter((item) => item.reason === 'slow').length;

  return (
    <div className="px-5 pt-safe pb-28 space-y-5 numa-view-in">
      {/* Minimal Header with Ghost Theme Switch */}
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
            Numa
          </h1>
          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5 font-num tabular-nums">
            {placementCompleted
              ? `当前 ${estimatedLevel} · 今日 ${todayProgress.completedQuestions}/${todayProgress.dailyTarget} 题`
              : '极简口算速成 · 本地毫秒引擎'}
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="w-10 h-10 rounded-xl text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] hover:bg-[#EAEAEA]/60 dark:hover:bg-[#18181B] flex items-center justify-center numa-press"
          aria-label={theme === 'dark' ? '切换至浅色模式' : '切换至纯黑深色模式'}
        >
          {theme === 'dark' ? (
            <Sun className="w-[18px] h-[18px]" />
          ) : (
            <Moon className="w-[18px] h-[18px]" />
          )}
        </button>
      </header>

      {/* Unified Hero Focus Card (Placement / Plan + Aggregated Review Queue) */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] overflow-hidden">
        {!placementCompleted ? (
          <div className="p-5 space-y-4">
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA]">
                推荐起步 · 20 题阶梯难度 (L1–L6)
              </div>
              <h2 className="text-lg font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
                首次摸底测试
              </h2>
              <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                约 2 分钟覆盖整数进退位、乘除与小数运算，自动定位当前口算短板并生成专属训练计划。
              </p>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={onStartPlacement}
                className="w-full h-12 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2 numa-press"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>开始首次摸底测试</span>
              </button>
              <button
                type="button"
                onClick={onStartPlanDrill}
                className="w-full h-8 text-xs font-medium text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] transition-colors"
              >
                跳过摸底，按默认计划直接开练
              </button>
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  今日专项计划
                </div>
                <h2 className="mt-1 text-base font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                  {currentPlan.stage_name}
                </h2>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                  {todayProgress.completedQuestions}/{todayProgress.dailyTarget}{' '}
                  题
                </div>
                <div className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                  目标 {Math.round(currentPlan.target_accuracy * 100)}% ·{' '}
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

            <button
              type="button"
              onClick={onStartPlanDrill}
              className="w-full h-12 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2 numa-press"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>开始今日计划训练</span>
            </button>
          </div>
        )}

        {/* Integrated Card Footer: Review Queue + Re-test */}
        {(placementCompleted || hasAnyHistory) && (
          <div className="px-5 py-3 border-t border-[#EAEAEA] dark:border-[#27272A] bg-[#FAFAFA]/60 dark:bg-[#111113]/60 flex items-center justify-between gap-3">
            {hasAnyHistory ? (
              reviewQueue.length > 0 ? (
                <button
                  type="button"
                  onClick={onStartReviewDrill}
                  className="flex items-center gap-2 min-w-0 text-left group"
                >
                  <Flame className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                    错题与卡顿 ·{' '}
                    <span className="font-num tabular-nums">
                      {reviewQueue.length}
                    </span>{' '}
                    题待消灭
                    <span className="text-[#71717A] dark:text-[#A1A1AA] font-normal ml-1 hidden sm:inline">
                      ({wrongCount}错/{slowCount}慢)
                    </span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-[#71717A] group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              ) : (
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="text-xs text-[#71717A] dark:text-[#A1A1AA] truncate">
                    错题与卡顿已全部清零
                  </span>
                </div>
              )
            ) : (
              <span className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                已定位 {estimatedLevel}，按计划稳步提速
              </span>
            )}

            {placementCompleted && (
              <button
                type="button"
                onClick={onStartPlacement}
                className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] whitespace-nowrap shrink-0 transition-colors"
                title="重新进行 20 题阶梯摸底"
              >
                再测摸底
              </button>
            )}
          </div>
        )}
      </section>

      {/* Aggregated L1-L6 Free Practice 2x3 Grid with Inline Question Count Picker */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
            阶梯自由练 (L1–L6)
          </h2>

          <div
            className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#EAEAEA]/70 dark:bg-[#18181B]"
            role="group"
            aria-label="自由练每组题量"
          >
            {QUESTION_COUNTS.map((cnt) => {
              const active = defaultQuestionCount === cnt;
              return (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => onSetQuestionCount(cnt)}
                  className={`px-2.5 h-7 rounded-md text-[11px] font-medium font-num tabular-nums transition-[background-color,color] duration-150 ${
                    active
                      ? 'bg-white dark:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA]'
                      : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA]'
                  }`}
                >
                  {cnt}题
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {LEVEL_CATALOG.map((lvl) => {
            const isCurrentLevel =
              placementCompleted && lvl.id === estimatedLevel;
            return (
              <button
                key={lvl.id}
                type="button"
                onClick={() => onStartLevelDrill(lvl.id)}
                className={`rounded-2xl border p-3.5 text-left numa-press hover:bg-[#FAFAFA] dark:hover:bg-[#141417] ${
                  isCurrentLevel
                    ? 'border-[#2563EB]/45 dark:border-[#3B82F6]/45 bg-white dark:bg-[#0B0B0D]'
                    : 'border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-2 h-6 rounded-lg inline-flex items-center justify-center text-xs font-semibold font-num ${
                        isCurrentLevel
                          ? 'bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#3B82F6]/15 dark:text-[#60A5FA]'
                          : 'bg-[#F4F4F5] dark:bg-[#141417] text-[#09090B] dark:text-[#FAFAFA]'
                      }`}
                    >
                      {lvl.id}
                    </span>
                    {isCurrentLevel && (
                      <span className="text-[10px] font-medium text-[#2563EB] dark:text-[#60A5FA]">
                        当前
                      </span>
                    )}
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-[#A1A1AA] shrink-0" />
                </div>

                <div className="mt-2.5 text-[13px] font-semibold leading-snug text-[#09090B] dark:text-[#FAFAFA] truncate">
                  {lvl.title}
                </div>
                <div className="mt-0.5 text-[11px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                  {lvl.subtitle}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

import {
  CheckCircle2,
  ChevronRight,
  Flame,
  Moon,
  Play,
  Sun,
  Target,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AIStagePlan, LevelId, ReviewItem } from '../types/numa';
import { LEVEL_CATALOG } from '../engine/tagCatalog';
import type { TodayProgress } from '../engine/analytics';

interface TrainViewProps {
  theme: 'light' | 'dark';
  autoJudge: boolean;
  soundFeedback: boolean;
  defaultQuestionCount: number;
  placementCompleted: boolean;
  estimatedLevel: LevelId;
  currentPlan: AIStagePlan;
  todayProgress: TodayProgress;
  reviewQueue: ReviewItem[];
  hasAnyHistory: boolean;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onSetAutoJudge: (auto: boolean) => void;
  onSetQuestionCount: (count: number) => void;
  onStartPlacement: () => void;
  onStartPlanDrill: () => void;
  onStartReviewDrill: () => void;
  onStartLevelDrill: (level: LevelId) => void;
}

const QUESTION_COUNTS = [10, 15, 20];

export function TrainView({
  theme,
  autoJudge,
  soundFeedback,
  defaultQuestionCount,
  placementCompleted,
  estimatedLevel,
  currentPlan,
  todayProgress,
  reviewQueue,
  hasAnyHistory,
  onToggleTheme,
  onToggleSound,
  onSetAutoJudge,
  onSetQuestionCount,
  onStartPlacement,
  onStartPlanDrill,
  onStartReviewDrill,
  onStartLevelDrill,
}: TrainViewProps) {
  const dailyPct = Math.min(
    100,
    Math.round(
      (todayProgress.completedQuestions / Math.max(1, todayProgress.dailyTarget)) *
        100
    )
  );

  const wrongCount = reviewQueue.filter(
    (item) => item.reason === 'wrong' || item.reason === 'both'
  ).length;
  const slowCount = reviewQueue.filter((item) => item.reason === 'slow').length;

  return (
    <div className="px-5 pt-safe pb-28 space-y-5">
      {/* Minimal Header */}
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
            Numa
          </h1>
          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
            {placementCompleted
              ? `当前评估 ${estimatedLevel} · 本地精确出题`
              : '极简口算速成 · 本地毫秒引擎'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleSound}
            className="w-11 h-11 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] transition-colors"
            aria-label={soundFeedback ? '关闭按键音效' : '开启按键音效'}
            title={soundFeedback ? '音效已开启' : '音效已静音'}
          >
            {soundFeedback ? (
              <Volume2 className="w-[18px] h-[18px]" />
            ) : (
              <VolumeX className="w-[18px] h-[18px]" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="w-11 h-11 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] transition-colors"
            aria-label={theme === 'dark' ? '切换至浅色模式' : '切换至纯黑深色模式'}
          >
            {theme === 'dark' ? (
              <Sun className="w-[18px] h-[18px]" />
            ) : (
              <Moon className="w-[18px] h-[18px]" />
            )}
          </button>
        </div>
      </header>

      {/* Primary Focal Card: Placement Test (if first time) OR Today's Plan */}
      {!placementCompleted ? (
        <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-5 space-y-4">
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

          <button
            type="button"
            onClick={onStartPlacement}
            className="w-full h-12 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>开始首次摸底测试</span>
          </button>
        </section>
      ) : (
        <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-5 space-y-4">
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
                {todayProgress.completedQuestions}/{todayProgress.dailyTarget} 题
              </div>
              <div className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                目标 {Math.round(currentPlan.target_accuracy * 100)}% ·{' '}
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

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onStartPlanDrill}
              className="flex-1 h-12 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>开始今日计划训练</span>
            </button>
            <button
              type="button"
              onClick={onStartPlacement}
              className="h-12 px-3.5 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] whitespace-nowrap transition-colors"
              title="重新进行 20 题阶梯摸底"
            >
              再测摸底
            </button>
          </div>
        </section>
      )}

      {/* Mistakes & Slow-Question Elimination Card */}
      {hasAnyHistory && (
        <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-4">
          {reviewQueue.length > 0 ? (
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141417] flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                  <Flame className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                    错题与卡顿专项复刷
                  </h2>
                  <p className="text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA] mt-0.5 truncate">
                    待消灭 {reviewQueue.length} 题 · {wrongCount}错 / {slowCount}卡顿
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onStartReviewDrill}
                className="h-10 px-3.5 rounded-xl border border-[#18181B] dark:border-[#FAFAFA] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] whitespace-nowrap shrink-0 transition-colors"
              >
                去消灭
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141417] flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  错题与卡顿已全部清零
                </h2>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                  继续保持节奏，新产生的错题或超时 1.5 倍卡顿题会自动归集于此
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Judge Mode & Count Controls */}
      <section className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-3">
          <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mb-2">
            判定方式
          </div>
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#F4F4F5] dark:bg-[#18181B]">
            <button
              type="button"
              onClick={() => onSetAutoJudge(true)}
              className={`h-8 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                autoJudge
                  ? 'bg-white dark:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA]'
                  : 'text-[#71717A] dark:text-[#A1A1AA]'
              }`}
            >
              自动判定
            </button>
            <button
              type="button"
              onClick={() => onSetAutoJudge(false)}
              className={`h-8 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                !autoJudge
                  ? 'bg-white dark:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA]'
                  : 'text-[#71717A] dark:text-[#A1A1AA]'
              }`}
            >
              手动确认
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-3">
          <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mb-2">
            自由练题量
          </div>
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#F4F4F5] dark:bg-[#18181B]">
            {QUESTION_COUNTS.map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => onSetQuestionCount(cnt)}
                className={`h-8 rounded-md text-xs font-medium font-num tabular-nums transition-colors ${
                  defaultQuestionCount === cnt
                    ? 'bg-white dark:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA]'
                    : 'text-[#71717A] dark:text-[#A1A1AA]'
                }`}
              >
                {cnt}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* L1-L6 Free Practice Directory */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
            阶梯专项自由练 (L1 – L6)
          </h2>
          {!placementCompleted && (
            <button
              type="button"
              onClick={onStartPlanDrill}
              className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] flex items-center gap-1"
            >
              <Target className="w-3.5 h-3.5" />
              <span>按当前计划练</span>
            </button>
          )}
        </div>

        <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] divide-y divide-[#EAEAEA] dark:divide-[#27272A]">
          {LEVEL_CATALOG.map((lvl) => (
            <button
              key={lvl.id}
              type="button"
              onClick={() => onStartLevelDrill(lvl.id)}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[#FAFAFA] dark:hover:bg-[#141417] active:bg-[#F4F4F5] dark:active:bg-[#18181B] first:rounded-t-2xl last:rounded-b-2xl"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="w-9 h-9 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141417] flex items-center justify-center text-xs font-semibold font-num text-[#09090B] dark:text-[#FAFAFA] shrink-0">
                  {lvl.id}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                    {lvl.title}
                  </div>
                  <div className="text-xs text-[#71717A] dark:text-[#A1A1AA] truncate mt-0.5">
                    {lvl.subtitle}
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#A1A1AA] shrink-0" />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

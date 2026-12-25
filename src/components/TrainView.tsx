import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Flame,
  Layers,
  Moon,
  Play,
  RotateCcw,
  Sun,
  SunMoon,
  X,
  Zap,
} from 'lucide-react';
import type {
  AdaptivePace,
  AdaptivePreferences,
  AdaptiveProfile,
  AdaptiveScope,
  AdaptiveSessionLength,
  AIStagePlan,
  LevelId,
  ResolvedTheme,
  ReviewItem,
  TagId,
  ThemePreference,
} from '../types/numa';
import {
  ADAPTIVE_PACE_CONFIG,
  ADAPTIVE_SCOPE_META,
  difficultyToEquivalentLevel,
} from '../engine/adaptiveEngine';
import { LEVEL_CATALOG, TAG_CATALOG } from '../engine/tagCatalog';
import type { TagPerformance, TodayProgress } from '../engine/analytics';
import { ListPager, useAutoPageSize, usePagination } from './ListPager';
import { PagedViewport } from './PagedViewport';
import { SegmentedPager } from './SegmentedPager';

interface TrainViewProps {
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  defaultQuestionCount: number;
  placementCompleted: boolean;
  estimatedLevel: LevelId;
  currentPlan: AIStagePlan;
  todayProgress: TodayProgress;
  checkinStreak: number;
  checkedInToday: boolean;
  reviewQueue: ReviewItem[];
  tagStats: TagPerformance[];
  hasAnyHistory: boolean;
  adaptiveProfile: AdaptiveProfile;
  adaptivePreferences: AdaptivePreferences;
  onToggleTheme: () => void;
  onSetQuestionCount: (count: number) => void;
  onUpdateAdaptivePreferences: (patch: Partial<AdaptivePreferences>) => void;
  onStartPlacement: () => void;
  onStartPlanDrill: () => void;
  onStartAdaptiveDrill: () => void;
  onStartReviewDrill: () => void;
  onStartLevelDrill: (level: LevelId) => void;
  onStartTagDrill: (tag: TagId, count: number) => void;
  onStartWeakTagsDrill: (tags: TagId[]) => void;
}

type TrainSubTab = 'focus' | 'levels';
const TRAIN_PAGES: TrainSubTab[] = ['focus', 'levels'];
const COUNT_ITEMS = [
  { id: '10', label: '10题' },
  { id: '15', label: '15题' },
  { id: '20', label: '20题' },
];
const ADAPTIVE_SCOPE_ITEMS: { id: AdaptiveScope; label: string }[] = [
  { id: 'all', label: '全范围' },
  { id: 'integer', label: '仅整数' },
  { id: 'decimal_plus', label: '含小数' },
];
const ADAPTIVE_PACE_ITEMS: { id: AdaptivePace; label: string }[] = [
  { id: 'gentle', label: '温和护心' },
  { id: 'balanced', label: '标准心流' },
  { id: 'ambitious', label: '积极冲高' },
];
const ADAPTIVE_LENGTH_ITEMS: { id: string; label: string }[] = [
  { id: 'endless', label: '无尽心流' },
  { id: '15', label: '15题' },
  { id: '20', label: '20题' },
];

const LEVEL_PREVIEW_TAGS: Record<LevelId, [TagId, TagId]> = {
  L1: ['add_20_carry', 'sub_20_borrow'],
  L2: ['add_100_carry', 'sub_100_borrow'],
  L3: ['mul_table', 'div_tens'],
  L4: ['mul_2x1', 'mul_2x2'],
  L5: ['dec_add_sub_1dp', 'dec_div_exact'],
  L6: ['mixed_int_dec_add_sub', 'mixed_two_step'],
};

interface LevelAggregateStat {
  total: number;
  correct: number;
  accuracyPct: number | null;
  avgMs: number;
}

export function TrainView({
  themePreference,
  resolvedTheme,
  defaultQuestionCount,
  placementCompleted,
  estimatedLevel,
  currentPlan,
  todayProgress,
  checkinStreak,
  checkedInToday,
  reviewQueue,
  tagStats,
  hasAnyHistory,
  adaptiveProfile,
  adaptivePreferences,
  onToggleTheme,
  onSetQuestionCount,
  onUpdateAdaptivePreferences,
  onStartPlacement,
  onStartPlanDrill,
  onStartAdaptiveDrill,
  onStartReviewDrill,
  onStartLevelDrill,
  onStartTagDrill,
  onStartWeakTagsDrill,
}: TrainViewProps) {
  const [subTab, setSubTab] = useState<TrainSubTab>('focus');
  const [adaptiveDrawerOpen, setAdaptiveDrawerOpen] = useState(false);

  const themeTitle =
    themePreference === 'system'
      ? `外观：跟随系统（当前${resolvedTheme === 'dark' ? '纯黑' : '浅色'}）`
      : themePreference === 'light'
        ? '外观：浅色模式'
        : '外观：纯黑模式';

  const themeAriaLabel =
    themePreference === 'system'
      ? `当前外观为跟随系统（${resolvedTheme === 'dark' ? '纯黑' : '浅色'}），点击切换至浅色模式`
      : themePreference === 'light'
        ? '当前外观为浅色模式，点击切换至纯黑深色模式'
        : '当前外观为纯黑深色模式，点击切换至跟随系统';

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

  const tagStatMap = useMemo(
    () => new Map(tagStats.map((t) => [t.tag, t])),
    [tagStats]
  );

  const levelStatsMap = useMemo(() => {
    const agg: Record<
      LevelId,
      { total: number; correct: number; sumWeightedMs: number }
    > = {
      L1: { total: 0, correct: 0, sumWeightedMs: 0 },
      L2: { total: 0, correct: 0, sumWeightedMs: 0 },
      L3: { total: 0, correct: 0, sumWeightedMs: 0 },
      L4: { total: 0, correct: 0, sumWeightedMs: 0 },
      L5: { total: 0, correct: 0, sumWeightedMs: 0 },
      L6: { total: 0, correct: 0, sumWeightedMs: 0 },
    };
    for (const stat of tagStats) {
      const bucket = agg[stat.level];
      bucket.total += stat.total;
      bucket.correct += stat.correct;
      bucket.sumWeightedMs += stat.avgMs * stat.total;
    }
    const result = {} as Record<LevelId, LevelAggregateStat>;
    for (const lvl of LEVEL_CATALOG) {
      const b = agg[lvl.id];
      result[lvl.id] = {
        total: b.total,
        correct: b.correct,
        accuracyPct: b.total > 0 ? Math.round((b.correct / b.total) * 100) : null,
        avgMs: b.total > 0 ? Math.round(b.sumWeightedMs / b.total) : 0,
      };
    }
    return result;
  }, [tagStats]);

  const sortedPlanWeights = useMemo(
    () => [...currentPlan.weights].sort((a, b) => b.weight - a.weight),
    [currentPlan.weights]
  );

  const focusListRef = useRef<HTMLDivElement | null>(null);
  const focusPageSize = useAutoPageSize(focusListRef, 44, {
    reservedHeight: 32,
    min: 1,
    max: 6,
    fallback: 4,
  });
  const focusPager = usePagination(
    sortedPlanWeights,
    focusPageSize,
    currentPlan.stage_name
  );

  const topWeakTags = useMemo(() => tagStats.slice(0, 3), [tagStats]);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Fixed Header */}
      <header className="shrink-0 numa-px pt-safe pb-2 flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
              Numa
            </h1>
            <span
              aria-hidden="true"
              className="w-1.5 h-1.5 rounded-full bg-[#2563EB] dark:bg-[#60A5FA]"
            />
          </div>
          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5 font-num tabular-nums">
            {placementCompleted
              ? `当前 ${estimatedLevel} · 今日 ${todayProgress.completedQuestions}/${todayProgress.dailyTarget} 题`
              : '极简口算速成 · 本地毫秒引擎'}
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          title={themeTitle}
          className="numa-surface w-9 h-9 rounded-xl text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] flex items-center justify-center numa-press shrink-0"
          aria-label={themeAriaLabel}
        >
          {themePreference === 'system' ? (
            <SunMoon className="w-[17px] h-[17px] text-[#2563EB] dark:text-[#60A5FA]" />
          ) : themePreference === 'light' ? (
            <Sun className="w-[17px] h-[17px]" />
          ) : (
            <Moon className="w-[17px] h-[17px]" />
          )}
        </button>
      </header>

      {/* Top Feature Pager */}
      <div className="shrink-0 numa-px pb-2">
        <SegmentedPager
          ariaLabel="训练功能分页切换"
          value={subTab}
          onChange={setSubTab}
          items={[
            { id: 'focus', label: '今日专注', icon: Zap },
            { id: 'levels', label: '自由练', icon: Layers },
          ]}
        />
      </div>

      {/* Paginated Viewport */}
      <PagedViewport
        activeIndex={TRAIN_PAGES.indexOf(subTab)}
        pageCount={TRAIN_PAGES.length}
        pageKey={subTab}
        onChangeIndex={(idx) => setSubTab(TRAIN_PAGES[idx])}
        contentClassName="numa-vp-content"
        pages={[
          {
            key: 'focus',
            render: () =>
              placementCompleted ? (
                <>
                  {/* 1x4 Compact Today KPI Strip */}
                  <section className="shrink-0 numa-surface rounded-2xl overflow-hidden grid grid-cols-4 divide-x divide-[#EAEAEA]/80 dark:divide-white/[0.06]">
                    <div className="px-2 py-1.5 text-center">
                      <div className="text-[10px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                        今日题数
                      </div>
                      <div
                        className={`mt-0.5 text-sm font-semibold font-num tabular-nums ${
                          todayProgress.volumeMet
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-[#09090B] dark:text-[#FAFAFA]'
                        }`}
                      >
                        {todayProgress.completedQuestions}/{todayProgress.dailyTarget}
                      </div>
                    </div>

                    <div className="px-2 py-1.5 text-center">
                      <div className="text-[10px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                        今日正确率
                      </div>
                      <div
                        className={`mt-0.5 text-sm font-semibold font-num tabular-nums ${
                          todayProgress.accuracyMet
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-[#09090B] dark:text-[#FAFAFA]'
                        }`}
                      >
                        {todayProgress.completedQuestions > 0
                          ? `${Math.round(todayProgress.accuracy * 100)}%`
                          : '—'}
                      </div>
                    </div>

                    <div className="px-2 py-1.5 text-center">
                      <div className="text-[10px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                        今日均耗
                      </div>
                      <div
                        className={`mt-0.5 text-sm font-semibold font-num tabular-nums ${
                          todayProgress.speedMet
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-[#09090B] dark:text-[#FAFAFA]'
                        }`}
                      >
                        {todayProgress.completedQuestions > 0
                          ? `${(todayProgress.avgMs / 1000).toFixed(1)}s`
                          : '—'}
                      </div>
                    </div>

                    <div className="px-2 py-1.5 text-center">
                      <div className="text-[10px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                        连续打卡
                      </div>
                      <div
                        className={`mt-0.5 text-sm font-semibold font-num tabular-nums ${
                          checkedInToday
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-[#09090B] dark:text-[#FAFAFA]'
                        }`}
                      >
                        {checkinStreak}天
                      </div>
                    </div>
                  </section>

                  {/* Hero Plan Card */}
                  <section className="shrink-0 numa-surface-hero rounded-2xl numa-card-pad-sm space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                          今日专项计划
                        </div>
                        <h2 className="mt-0.5 text-base font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA] truncate">
                          {currentPlan.stage_name}
                        </h2>
                      </div>
                      <div className="flex flex-col items-end gap-0.5 shrink-0">
                        <span className="px-2 py-0.5 rounded-md bg-[#2563EB]/10 dark:bg-[#3B82F6]/20 text-[11px] font-semibold font-num text-[#2563EB] dark:text-[#60A5FA]">
                          {estimatedLevel}
                        </span>
                        <span className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                          {dailyPct}% 完成
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 py-1.5 border-y border-[#EAEAEA]/80 dark:border-white/[0.06]">
                      <div>
                        <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                          每日目标
                        </div>
                        <div className="mt-0.5 text-sm font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                          {currentPlan.daily_questions} 题
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                          目标正确率
                        </div>
                        <div className="mt-0.5 text-sm font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                          {Math.round(currentPlan.target_accuracy * 100)}%
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                          目标单题耗时
                        </div>
                        <div className="mt-0.5 text-sm font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                          {(currentPlan.target_avg_ms / 1000).toFixed(1)}s
                        </div>
                      </div>
                    </div>

                    <div className="w-full h-1.5 rounded-full bg-[#EFEFF2] dark:bg-[#1A1A20] overflow-hidden">
                      <div
                        className={`numa-progress-fill h-full rounded-full ${
                          todayProgress.isStageGoalMet
                            ? 'bg-emerald-500'
                            : 'bg-[#2563EB] dark:bg-[#3B82F6]'
                        }`}
                        style={{ width: `${dailyPct}%` }}
                      />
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

                  {/* Expanded Review & Current Stage Focus Tags Card */}
                  <section className="flex-1 min-h-[168px] flex flex-col numa-surface rounded-2xl numa-card-pad-sm space-y-2">
                    {/* Review Queue Strip */}
                    {reviewQueue.length > 0 ? (
                      <button
                        type="button"
                        onClick={onStartReviewDrill}
                        className="shrink-0 w-full rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200/85 dark:border-rose-500/25 px-3 py-1.5 flex items-center justify-between gap-2.5 text-left group numa-press"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                            <Flame className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                              错题与卡顿 ·{' '}
                              <span className="font-num tabular-nums">
                                {reviewQueue.length}
                              </span>{' '}
                              题待消灭
                            </div>
                            <div className="text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] truncate">
                              {wrongCount} 错题 · {slowCount} 卡顿待巩固
                            </div>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-rose-600 dark:text-rose-400 shrink-0">
                          <span>去消灭</span>
                          <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                        </span>
                      </button>
                    ) : (
                      <div className="shrink-0 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/85 dark:border-emerald-500/25 px-3 py-1.5 flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-500/18 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                            错题与卡顿已全部清零
                          </div>
                          <div className="text-[10.5px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                            已定位 {estimatedLevel}，保持节奏稳步提速
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Current Stage Focus Tags */}
                    <div className="flex-1 min-h-0 flex flex-col space-y-1.5">
                      <div className="shrink-0 flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                          本阶段重点题型
                        </span>
                        <span className="text-[#71717A] dark:text-[#A1A1AA]">
                          点选单点特训 10 题
                        </span>
                      </div>

                      <div
                        ref={focusListRef}
                        className="flex-1 min-h-0 flex flex-col justify-between"
                      >
                        <div className="flex-1 min-h-0 overflow-y-auto numa-scroll pr-0.5 divide-y divide-[#EAEAEA]/80 dark:divide-white/[0.06]">
                          {focusPager.pageItems.map((w) => {
                            const info = TAG_CATALOG[w.tag];
                            const stat = tagStatMap.get(w.tag);
                            const pct = Math.round(w.weight * 100);
                            return (
                              <button
                                key={w.tag}
                                type="button"
                                onClick={() => onStartTagDrill(w.tag, 10)}
                                className="w-full py-1.5 first:pt-0.5 last:pb-0.5 text-left group space-y-1.5 hover:bg-[#F4F5F8]/60 dark:hover:bg-white/[0.025] rounded-lg transition-colors"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="px-1.5 py-0.5 rounded bg-[#F4F4F6] dark:bg-white/[0.06] text-[10px] font-semibold font-num text-[#2563EB] dark:text-[#60A5FA] shrink-0">
                                      {info?.level}
                                    </span>
                                    <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                                      {info?.label ?? w.tag}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0 font-num tabular-nums">
                                    <span className="text-[10px] text-[#71717A] dark:text-[#A1A1AA]">
                                      {stat
                                        ? `${Math.round(stat.accuracy * 100)}% · ${(stat.avgMs / 1000).toFixed(1)}s`
                                        : (info?.example ?? '')}
                                    </span>
                                    <span className="text-[11px] font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                                      {pct}%
                                    </span>
                                    <ChevronRight className="w-3.5 h-3.5 text-[#A1A1AA] group-hover:translate-x-0.5 transition-transform" />
                                  </div>
                                </div>
                                <div className="w-full h-1 rounded-full bg-[#EFEFF2] dark:bg-[#1A1A20] overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-[#2563EB] dark:bg-[#3B82F6] transition-[width] duration-300 ease-out"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        <ListPager
                          compact
                          page={focusPager.page}
                          totalPages={focusPager.totalPages}
                          onChange={focusPager.setPage}
                        />
                      </div>
                    </div>

                    {/* Footer Quick Actions */}
                    <div className="shrink-0 pt-1.5 border-t border-[#EAEAEA]/80 dark:border-white/[0.06] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSubTab('levels')}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:opacity-80 transition-opacity"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>切换 L1–L6 自由练</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={onStartPlacement}
                        className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] transition-colors"
                        title="重新进行 20 题阶梯摸底"
                      >
                        再测摸底
                      </button>
                    </div>
                  </section>
                </>
              ) : (
                <>
                  {/* Placement Onboarding Hero Card */}
                  <section className="shrink-0 numa-surface-hero rounded-2xl numa-card-pad-sm space-y-3">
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

                    <div className="space-y-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={onStartPlacement}
                        className="numa-btn-primary numa-btn-h w-full rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        <span>开始首次摸底测试</span>
                      </button>
                      <button
                        type="button"
                        onClick={onStartPlanDrill}
                        className="w-full h-7 text-xs font-medium text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] transition-colors"
                      >
                        跳过摸底，按默认计划直接开练
                      </button>
                    </div>
                  </section>

                  {/* L1-L6 Preview & Quick Entry Card */}
                  <section className="flex-1 min-h-[168px] flex flex-col numa-surface rounded-2xl numa-card-pad-sm space-y-2.5">
                    {hasAnyHistory && reviewQueue.length > 0 && (
                      <button
                        type="button"
                        onClick={onStartReviewDrill}
                        className="shrink-0 w-full rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200/85 dark:border-rose-500/25 px-3 py-1.5 flex items-center justify-between gap-2.5 text-left group numa-press"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                            <Flame className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                              错题与卡顿 ·{' '}
                              <span className="font-num tabular-nums">
                                {reviewQueue.length}
                              </span>{' '}
                              题待消灭
                            </div>
                            <div className="text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] truncate">
                              {wrongCount} 错题 · {slowCount} 卡顿待巩固
                            </div>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-rose-600 dark:text-rose-400 shrink-0">
                          <span>去消灭</span>
                          <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                        </span>
                      </button>
                    )}

                    <div className="shrink-0 flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                        摸底覆盖阶梯 · L1–L6
                      </span>
                      <span className="text-[#71717A] dark:text-[#A1A1AA]">
                        点击可直接体验
                      </span>
                    </div>

                    <div className="flex-1 min-h-0 grid grid-cols-2 grid-rows-3 gap-2">
                      {LEVEL_CATALOG.map((lvl) => (
                        <button
                          key={lvl.id}
                          type="button"
                          onClick={() => onStartLevelDrill(lvl.id)}
                          className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] px-2.5 py-2 flex flex-col justify-between text-left numa-press min-h-0 hover:border-[#2563EB]/35 dark:hover:border-[#60A5FA]/35 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-1.5 min-w-0">
                            <span className="text-[11px] font-semibold font-num text-[#2563EB] dark:text-[#60A5FA] shrink-0">
                              {lvl.id}
                            </span>
                            <span className="text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] truncate">
                              {TAG_CATALOG[LEVEL_PREVIEW_TAGS[lvl.id][0]].example}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                              {lvl.title}
                            </div>
                            <div className="mt-0.5 text-[10px] text-[#71717A] dark:text-[#A1A1AA] truncate numa-hide-short">
                              {lvl.subtitle}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>

                    <div className="shrink-0 pt-1.5 border-t border-[#EAEAEA]/80 dark:border-white/[0.06] flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() => setSubTab('levels')}
                        className="inline-flex items-center gap-1.5 font-medium text-[#2563EB] dark:text-[#60A5FA] hover:opacity-80 transition-opacity"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>切换 L1–L6 自由练</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                        共 23 类口算题型
                      </span>
                    </div>
                  </section>
                </>
              ),
          },
          {
            key: 'levels',
            render: () => {
              const eqLevel = difficultyToEquivalentLevel(adaptiveProfile.skillRating);
              const paceCfg = ADAPTIVE_PACE_CONFIG[adaptivePreferences.pace];
              const scopeMeta = ADAPTIVE_SCOPE_META[adaptivePreferences.scope];
              const lengthChip =
                adaptivePreferences.sessionLength === 'endless'
                  ? '无尽'
                  : `${adaptivePreferences.sessionLength}题`;
              const startBtnLabel =
                adaptivePreferences.sessionLength === 'endless'
                  ? '开始无尽练'
                  : `开始 ${adaptivePreferences.sessionLength} 题`;
              return (
              <>
                {/* Smart Adaptive Flow Hero Card */}
                <section className="shrink-0 numa-surface-hero rounded-2xl px-3.5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Activity className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                      <span className="text-[13px] font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                        智能心流自由练
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 font-num tabular-nums">
                      <span className="px-2 py-0.5 rounded-md bg-[#2563EB]/10 dark:bg-[#3B82F6]/20 text-[10.5px] font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                        D{Math.round(adaptiveProfile.skillRating)} · {eqLevel}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-[#F4F5F8] dark:bg-white/[0.06] text-[10.5px] font-medium text-[#52525B] dark:text-[#A1A1AA]">
                        {adaptiveProfile.totalQuestions > 0
                          ? `新高 D${Math.round(adaptiveProfile.peakRating)}`
                          : '自动定锚'}
                      </span>
                    </div>
                  </div>

                  <p className="mt-1 text-[11px] leading-snug text-[#71717A] dark:text-[#A1A1AA] numa-hide-short">
                    波浪式动态调难，简单上强度、吃力减难度
                  </p>

                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAdaptiveDrawerOpen(true)}
                      data-no-swipe="true"
                      className="flex-1 min-w-0 h-9 rounded-xl border border-[#E4E4E7] dark:border-white/[0.1] bg-[#F4F5F8]/80 dark:bg-white/[0.04] px-2.5 flex items-center justify-between gap-1 text-[11px] font-medium text-[#3F3F46] dark:text-[#D4D4D8] numa-press"
                      aria-label="调整智能心流自由练参数"
                    >
                      <span className="truncate">
                        {scopeMeta.shortLabel} · {paceCfg.label} · {lengthChip}
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={onStartAdaptiveDrill}
                      className="shrink-0 numa-btn-primary h-9 px-3.5 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium inline-flex items-center justify-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>{startBtnLabel}</span>
                    </button>
                  </div>
                </section>

                {/* Manual Level Selection Header Bar */}
                <section className="shrink-0 px-0.5 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-1.5">
                    <span className="text-[11.5px] font-semibold text-[#52525B] dark:text-[#D4D4D8] whitespace-nowrap">
                      L1–L6 手动选阶
                    </span>
                    <span className="text-[10.5px] text-[#71717A] dark:text-[#71717A] whitespace-nowrap numa-hide-short">
                      · 弱项加权
                    </span>
                  </div>

                  <div className="w-[138px] shrink-0" data-no-swipe="true">
                    <SegmentedPager
                      size="sm"
                      ariaLabel="自由练每组题量"
                      items={COUNT_ITEMS}
                      value={String(defaultQuestionCount)}
                      onChange={(val) => onSetQuestionCount(Number(val))}
                    />
                  </div>
                </section>

                {/* Full-Viewport 2x3 Level Grid */}
                <section className="flex-1 min-h-[352px] grid grid-cols-2 grid-rows-3 gap-2">
                  {LEVEL_CATALOG.map((lvl) => {
                    const isCurrentLevel =
                      placementCompleted && lvl.id === estimatedLevel;
                    const levelStat = levelStatsMap[lvl.id];
                    const accPct = levelStat.accuracyPct ?? 0;

                    return (
                      <button
                        key={lvl.id}
                        type="button"
                        onClick={() => onStartLevelDrill(lvl.id)}
                        className={`numa-surface rounded-2xl px-2.5 sm:px-3 py-2.5 text-left numa-press group flex flex-col justify-between min-h-[112px] ${
                          isCurrentLevel
                            ? '!border-[#2563EB]/50 dark:!border-[#60A5FA]/45 ring-1 ring-[#2563EB]/10 dark:ring-[#60A5FA]/15'
                            : ''
                        }`}
                      >
                        {/* Top Zone */}
                        <div className="min-w-0">
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`px-1.5 h-[19px] rounded-md inline-flex items-center justify-center text-[10.5px] font-semibold font-num shrink-0 ${
                                  isCurrentLevel
                                    ? 'bg-[#2563EB]/12 text-[#2563EB] dark:bg-[#3B82F6]/20 dark:text-[#60A5FA]'
                                    : 'bg-[#F4F4F6] dark:bg-white/[0.06] text-[#09090B] dark:text-[#FAFAFA]'
                                }`}
                              >
                                {lvl.id}
                              </span>
                              {isCurrentLevel && (
                                <span className="text-[10px] font-medium text-[#2563EB] dark:text-[#60A5FA] shrink-0">
                                  当前
                                </span>
                              )}
                            </div>
                            <ChevronRight className="w-3.5 h-3.5 text-[#A1A1AA] group-hover:translate-x-0.5 transition-transform shrink-0" />
                          </div>

                          <div className="mt-1.5 text-[12px] font-semibold leading-tight text-[#09090B] dark:text-[#FAFAFA] truncate">
                            {lvl.title}
                          </div>
                          <div className="mt-0.5 text-[10px] leading-tight text-[#71717A] dark:text-[#A1A1AA] truncate">
                            {lvl.subtitle}
                          </div>

                          <div className="mt-1.5 flex items-center gap-1 overflow-hidden">
                            {LEVEL_PREVIEW_TAGS[lvl.id].map((tagId) => (
                              <span
                                key={tagId}
                                className="px-1.5 py-0.5 rounded bg-[#F4F5F8] dark:bg-white/[0.06] text-[10px] leading-tight font-num tabular-nums text-[#52525B] dark:text-[#B4B4BC] whitespace-nowrap shrink-0"
                              >
                                {TAG_CATALOG[tagId].example}
                              </span>
                            ))}
                          </div>
                        </div>

                        {/* Bottom Zone */}
                        <div className="shrink-0 mt-1.5 pt-1.5 border-t border-[#EAEAEA]/70 dark:border-white/[0.06]">
                          {levelStat.total > 0 ? (
                            <>
                              <div className="flex items-center justify-between gap-1 text-[10px] leading-tight font-num tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                                <span>正确率 {accPct}%</span>
                                <span>{(levelStat.avgMs / 1000).toFixed(1)}s</span>
                              </div>
                              <div className="mt-1 w-full h-1 rounded-full bg-[#EFEFF2] dark:bg-[#1A1A20] overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-[width] duration-300 ease-out ${
                                    accPct >= 90
                                      ? 'bg-emerald-500'
                                      : accPct >= 75
                                        ? 'bg-[#2563EB] dark:bg-[#3B82F6]'
                                        : 'bg-rose-500'
                                  }`}
                                  style={{ width: `${accPct}%` }}
                                />
                              </div>
                            </>
                          ) : (
                            <div className="flex items-center justify-between gap-1 text-[10px] leading-tight text-[#71717A] dark:text-[#A1A1AA]">
                              <span>含 {lvl.tags.length} 类题型</span>
                              <span className="group-hover:text-[#2563EB] dark:group-hover:text-[#60A5FA] transition-colors">
                                点击开练
                              </span>
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </section>

                {/* Bottom Shortcut Action Bar */}
                {topWeakTags.length > 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      onStartWeakTagsDrill(topWeakTags.map((t) => t.tag))
                    }
                    className="shrink-0 numa-surface w-full rounded-xl px-3.5 py-2 flex items-center justify-between gap-2 text-xs numa-press"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <RotateCcw className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                      <span className="font-medium text-[#09090B] dark:text-[#FAFAFA] shrink-0">
                        强化弱项
                      </span>
                      <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                        {topWeakTags
                          .slice(0, 2)
                          .map((t) => TAG_CATALOG[t.tag]?.shortLabel ?? t.label)
                          .join(' · ')}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#2563EB] dark:text-[#60A5FA] font-medium shrink-0">
                      <span>去特训</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onStartPlacement}
                    className="shrink-0 numa-surface w-full rounded-xl px-3.5 py-2 flex items-center justify-between gap-2 text-xs numa-press"
                  >
                    <span className="text-[#71717A] dark:text-[#A1A1AA]">
                      不确定从哪一阶开始？
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#2563EB] dark:text-[#60A5FA] font-medium shrink-0">
                      <span>20 题摸底定级</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </button>
                )}
              </>
              );
            },
          },
        ]}
      />

      {/* Adaptive Flow Drill Parameters Bottom Drawer */}
      {adaptiveDrawerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px] numa-view-in"
            onClick={() => setAdaptiveDrawerOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="心流自由练设置"
              className="w-full max-w-md rounded-t-3xl bg-white dark:bg-[#111115] border-t border-x border-[#E4E4E7] dark:border-white/[0.1] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3.5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  心流自由练设置
                </div>
                <button
                  type="button"
                  onClick={() => setAdaptiveDrawerOpen(false)}
                  aria-label="关闭抽屉"
                  className="w-7 h-7 rounded-lg bg-[#F4F5F8] dark:bg-white/[0.06] flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] numa-press"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Scope */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-[#52525B] dark:text-[#A1A1AA]">
                    题型范围
                  </span>
                  <span className="font-num text-[#71717A] dark:text-[#A1A1AA]">
                    {ADAPTIVE_SCOPE_META[adaptivePreferences.scope].rangeText}
                  </span>
                </div>
                <SegmentedPager
                  size="sm"
                  ariaLabel="智能自由练题型范围"
                  items={ADAPTIVE_SCOPE_ITEMS}
                  value={adaptivePreferences.scope}
                  onChange={(scope) => onUpdateAdaptivePreferences({ scope })}
                />
              </div>

              {/* Pace */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-[#52525B] dark:text-[#A1A1AA]">
                    节奏档位
                  </span>
                  <span className="text-[#2563EB] dark:text-[#60A5FA] font-medium">
                    {ADAPTIVE_PACE_CONFIG[adaptivePreferences.pace].label}
                  </span>
                </div>
                <SegmentedPager
                  size="sm"
                  ariaLabel="智能自由练节奏档位"
                  items={ADAPTIVE_PACE_ITEMS}
                  value={adaptivePreferences.pace}
                  onChange={(pace) => onUpdateAdaptivePreferences({ pace })}
                />
                <p className="text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {ADAPTIVE_PACE_CONFIG[adaptivePreferences.pace].shortDesc}
                </p>
              </div>

              {/* Session Length */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-[#52525B] dark:text-[#A1A1AA]">
                    训练局制
                  </span>
                  <span className="text-[#71717A] dark:text-[#A1A1AA]">
                    {adaptivePreferences.sessionLength === 'endless'
                      ? '随时点击左上角结算'
                      : '含自信收尾'}
                  </span>
                </div>
                <SegmentedPager
                  size="sm"
                  ariaLabel="智能自由练局制"
                  items={ADAPTIVE_LENGTH_ITEMS}
                  value={String(adaptivePreferences.sessionLength)}
                  onChange={(val) => {
                    const sessionLength: AdaptiveSessionLength =
                      val === 'endless' ? 'endless' : val === '15' ? 15 : 20;
                    onUpdateAdaptivePreferences({ sessionLength });
                  }}
                />
              </div>

              {/* Profile Snapshot */}
              <div className="pt-2 border-t border-[#EAEAEA]/80 dark:border-white/[0.06] flex items-center justify-between text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                <span>
                  稳态 D{Math.round(adaptiveProfile.skillRating)}（
                  {difficultyToEquivalentLevel(adaptiveProfile.skillRating)}）
                </span>
                <span>
                  新高 D{Math.round(adaptiveProfile.peakRating)} · 已练{' '}
                  {adaptiveProfile.totalQuestions} 题
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setAdaptiveDrawerOpen(false);
                  onStartAdaptiveDrill();
                }}
                className="numa-btn-primary numa-btn-h w-full rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>
                  {adaptivePreferences.sessionLength === 'endless'
                    ? '立即开始无尽心流'
                    : `立即开始 ${adaptivePreferences.sessionLength} 题心流`}
                </span>
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

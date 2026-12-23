import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Flame,
  Layers,
  Moon,
  Play,
  Sun,
  SunMoon,
  Zap,
} from 'lucide-react';
import type {
  AIStagePlan,
  LevelId,
  ResolvedTheme,
  ReviewItem,
  ThemePreference,
} from '../types/numa';
import { LEVEL_CATALOG } from '../engine/tagCatalog';
import type { TodayProgress } from '../engine/analytics';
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
  reviewQueue: ReviewItem[];
  hasAnyHistory: boolean;
  onToggleTheme: () => void;
  onSetQuestionCount: (count: number) => void;
  onStartPlacement: () => void;
  onStartPlanDrill: () => void;
  onStartReviewDrill: () => void;
  onStartLevelDrill: (level: LevelId) => void;
}

type TrainSubTab = 'focus' | 'levels';
const TRAIN_PAGES: TrainSubTab[] = ['focus', 'levels'];
const COUNT_ITEMS = [
  { id: '10', label: '10题' },
  { id: '15', label: '15题' },
  { id: '20', label: '20题' },
];

export function TrainView({
  themePreference,
  resolvedTheme,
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
  const [subTab, setSubTab] = useState<TrainSubTab>('focus');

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

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Fixed Header */}
      <header className="shrink-0 numa-px pt-safe pb-2.5 flex items-center justify-between gap-3">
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
            { id: 'levels', label: '阶梯自由练', icon: Layers },
          ]}
        />
      </div>

      {/* Paginated Viewport */}
      <PagedViewport
        activeIndex={TRAIN_PAGES.indexOf(subTab)}
        pageCount={TRAIN_PAGES.length}
        pageKey={subTab}
        onChangeIndex={(idx) => setSubTab(TRAIN_PAGES[idx])}
        contentClassName="numa-px"
        pages={[
          {
            key: 'focus',
            render: () => (
              <>
                <div className="flex-[0.85] min-h-2 shrink-0" aria-hidden="true" />
                <div className="shrink-0 w-full space-y-4">
                {/* Crisp Hero Card */}
                <section className="numa-surface-hero rounded-2xl p-5 space-y-4">
              {!placementCompleted ? (
                <>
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

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {['整数加减', '多位数乘除', '小数混算'].map((tag) => (
                      <span
                        key={tag}
                        className="px-2.5 py-1 rounded-lg bg-[#F4F4F6] dark:bg-white/[0.06] text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>

                  <div className="space-y-2 pt-0.5">
                    <button
                      type="button"
                      onClick={onStartPlacement}
                      className="numa-btn-primary w-full h-12 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2"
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
                </>
              ) : (
                <>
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
                        {dailyPct}% 完成
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 py-3 border-y border-[#EAEAEA]/80 dark:border-white/[0.06]">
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
                    <div>
                      <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                        当前定级
                      </div>
                      <div className="mt-0.5 text-sm font-semibold font-num tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
                        {estimatedLevel}
                      </div>
                    </div>
                  </div>

                  <div className="w-full h-1.5 rounded-full bg-[#EFEFF2] dark:bg-[#1A1A20] overflow-hidden">
                    <div
                      className="numa-progress-fill h-full rounded-full bg-[#2563EB] dark:bg-[#3B82F6]"
                      style={{ width: `${dailyPct}%` }}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={onStartPlanDrill}
                    className="numa-btn-primary w-full h-12 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>开始今日计划训练</span>
                  </button>
                </>
              )}
            </section>

            {/* Review Queue Card */}
            {hasAnyHistory && (
              <section className="numa-surface rounded-2xl">
                {reviewQueue.length > 0 ? (
                  <button
                    type="button"
                    onClick={onStartReviewDrill}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left group numa-press"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-xl bg-rose-500/10 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                        <Flame className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                          错题与卡顿 ·{' '}
                          <span className="font-num tabular-nums">
                            {reviewQueue.length}
                          </span>{' '}
                          题待消灭
                        </div>
                        <div className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                          {wrongCount} 道错题 · {slowCount} 道卡顿待巩固
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#A1A1AA] group-hover:translate-x-0.5 transition-transform shrink-0" />
                  </button>
                ) : (
                  <div className="px-4 py-3.5 flex items-center gap-3">
                    <span className="w-8 h-8 rounded-xl bg-emerald-500/10 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
                        错题与卡顿已全部清零
                      </div>
                      <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                        已定位 {estimatedLevel}，保持节奏稳步提速
                      </div>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Quick Cross-Page Actions */}
            <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
              <button
                type="button"
                onClick={() => setSubTab('levels')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:opacity-80 transition-opacity"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>切换 L1–L6 自由练</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              {placementCompleted && (
                <button
                  type="button"
                  onClick={onStartPlacement}
                  className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] transition-colors"
                  title="重新进行 20 题阶梯摸底"
                >
                  再测摸底
                </button>
              )}
            </div>
                </div>
                <div className="flex-[1.15] min-h-4 shrink-0" aria-hidden="true" />
              </>
            ),
          },
          {
            key: 'levels',
            render: () => (
              <>
                <div className="flex-[0.85] min-h-2 shrink-0" aria-hidden="true" />
                <div className="shrink-0 w-full space-y-3.5">
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                      智能倾角加权弱项 · L1–L6
                    </span>

                    <div className="w-[152px] shrink-0" data-no-swipe="true">
                      <SegmentedPager
                        size="sm"
                        ariaLabel="自由练每组题量"
                        items={COUNT_ITEMS}
                        value={String(defaultQuestionCount)}
                        onChange={(val) => onSetQuestionCount(Number(val))}
                      />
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
                          className={`numa-surface rounded-2xl p-3.5 text-left numa-press group ${
                            isCurrentLevel
                              ? '!border-[#2563EB]/45 dark:!border-[#60A5FA]/40'
                              : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`px-2 h-6 rounded-lg inline-flex items-center justify-center text-xs font-semibold font-num ${
                                  isCurrentLevel
                                    ? 'bg-[#2563EB]/12 text-[#2563EB] dark:bg-[#3B82F6]/20 dark:text-[#60A5FA]'
                                    : 'bg-[#F4F4F6] dark:bg-white/[0.06] text-[#09090B] dark:text-[#FAFAFA]'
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
                            <ChevronRight className="w-3.5 h-3.5 text-[#A1A1AA] group-hover:translate-x-0.5 transition-transform shrink-0" />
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
                <div className="flex-[1.15] min-h-4 shrink-0" aria-hidden="true" />
              </>
            ),
          },
        ]}
      />
    </div>
  );
}

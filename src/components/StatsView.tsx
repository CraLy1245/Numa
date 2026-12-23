import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Flame,
  GraduationCap,
  Layers,
  Minus,
  Play,
  RotateCcw,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { LevelId, ReviewItem, SessionRecord, TagId } from '../types/numa';
import {
  computeDailyTrends,
  computeMultiSessionReview,
  computeTagStats,
  ERROR_PATTERN_LABELS,
  flattenAttempts,
  formatInputPathTrace,
} from '../engine/analytics';
import { LEVEL_CATALOG, TAG_CATALOG } from '../engine/tagCatalog';
import { ListPager, useAutoPageSize, usePagination } from './ListPager';
import { PagedViewport } from './PagedViewport';
import { SegmentedPager } from './SegmentedPager';

interface StatsViewProps {
  sessions: SessionRecord[];
  estimatedLevel: LevelId;
  theme: 'light' | 'dark';
  reviewQueue: ReviewItem[];
  onStartPlacement: () => void;
  onStartReviewDrill: () => void;
  onStartWeakTagsDrill: (tags: TagId[]) => void;
  onOpenCoachForTag?: (tag: TagId) => void;
  onLoadDemoData: () => void;
}

type StatsSubTab = 'overview' | 'habits' | 'tags' | 'review';
type FilterKey = 'weak' | LevelId;
type ReviewSubTab = 'queue' | 'mistakes' | 'sessions';

const STATS_PAGES: StatsSubTab[] = ['overview', 'habits', 'tags', 'review'];

interface ChartTooltipPayloadItem {
  value?: unknown;
  payload?: { count?: number };
}

interface ChartTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: ReadonlyArray<ChartTooltipPayloadItem>;
  metricLabel: string;
  unit: '%' | 's';
  theme: 'light' | 'dark';
}

function ChartTooltip({
  active,
  label,
  payload,
  metricLabel,
  unit,
  theme,
}: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;

  const entry = payload[0];
  const rawNum = Number(entry?.value ?? 0);
  const safeNum = Number.isFinite(rawNum) ? rawNum : 0;
  const formattedValue =
    unit === 's' ? `${safeNum.toFixed(2)}s` : `${Math.round(safeNum)}%`;
  const count = entry?.payload?.count;
  const isDark = theme === 'dark';

  return (
    <div
      className={`rounded-xl px-2.5 py-1.5 backdrop-blur-md border pointer-events-none select-none min-w-[108px] ${
        isDark
          ? 'bg-[#121216]/95 border-white/[0.12] text-[#FAFAFA] shadow-[0_10px_24px_-6px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.06)]'
          : 'bg-white/95 border-[#E4E4E7] text-[#09090B] shadow-[0_8px_20px_-6px_rgba(9,9,11,0.16),0_1px_2px_rgba(9,9,11,0.06)]'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <span
          className={`text-[10px] font-medium font-num tabular-nums ${
            isDark ? 'text-[#A1A1AA]' : 'text-[#71717A]'
          }`}
        >
          {label}
        </span>
        {typeof count === 'number' && count > 0 && (
          <span
            className={`text-[10px] font-num tabular-nums ${
              isDark ? 'text-[#71717A]' : 'text-[#A1A1AA]'
            }`}
          >
            {count}题
          </span>
        )}
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-3">
        <span
          className={`inline-flex items-center gap-1.5 text-[11px] whitespace-nowrap ${
            isDark ? 'text-[#A1A1AA]' : 'text-[#52525B]'
          }`}
        >
          <span
            aria-hidden="true"
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              isDark ? 'bg-[#60A5FA]' : 'bg-[#2563EB]'
            }`}
          />
          <span>{metricLabel}</span>
        </span>
        <span className="text-xs font-semibold font-num tabular-nums whitespace-nowrap">
          {formattedValue}
        </span>
      </div>
    </div>
  );
}

interface LatencyBarCursorProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

function LatencyBarCursor({ x, y, width, height }: LatencyBarCursorProps) {
  if (x == null || y == null || width == null || height == null) return null;
  const centerX = x + width / 2;
  const barVisualWidth = Math.min(28, Math.max(12, width * 0.65));
  const pillWidth = Math.min(width, barVisualWidth + 14);
  return (
    <rect
      x={centerX - pillWidth / 2}
      y={y}
      width={pillWidth}
      height={Math.max(0, height)}
      rx={10}
      ry={10}
      fill="url(#numaBarCursorGrad)"
      stroke="none"
    />
  );
}

interface AccuracyActiveDotProps {
  cx?: number;
  cy?: number;
  theme: 'light' | 'dark';
}

function AccuracyActiveDot({ cx, cy, theme }: AccuracyActiveDotProps) {
  if (cx == null || cy == null) return null;
  const isDark = theme === 'dark';
  const accent = isDark ? '#60A5FA' : '#2563EB';
  return (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r={9}
        fill={accent}
        fillOpacity={isDark ? 0.24 : 0.16}
      />
      <circle
        cx={cx}
        cy={cy}
        r={4.5}
        fill={accent}
        stroke={isDark ? '#0B0B0E' : '#FFFFFF'}
        strokeWidth={2}
      />
    </g>
  );
}

export function StatsView({
  sessions,
  estimatedLevel,
  theme,
  reviewQueue,
  onStartPlacement,
  onStartReviewDrill,
  onStartWeakTagsDrill,
  onOpenCoachForTag,
  onLoadDemoData,
}: StatsViewProps) {
  const [subTab, setSubTab] = useState<StatsSubTab>('overview');
  const [habitTab, setHabitTab] = useState<'insights' | 'errors'>('insights');
  const [reviewSubTab, setReviewSubTab] = useState<ReviewSubTab>(() =>
    reviewQueue.length > 0 ? 'queue' : 'sessions'
  );
  const [filter, setFilter] = useState<FilterKey>('weak');
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const prevSessionsCountRef = useRef(sessions.length);

  useEffect(() => {
    if (prevSessionsCountRef.current === 0 && sessions.length > 0) {
      setReviewSubTab(reviewQueue.length > 0 ? 'queue' : 'sessions');
    }
    prevSessionsCountRef.current = sessions.length;
  }, [sessions.length, reviewQueue.length]);

  const allAttempts = useMemo(() => flattenAttempts(sessions), [sessions]);
  const tagStats = useMemo(() => computeTagStats(allAttempts), [allAttempts]);
  const trends = useMemo(() => computeDailyTrends(sessions), [sessions]);
  const multiReview = useMemo(
    () => computeMultiSessionReview(sessions),
    [sessions]
  );
  const recentSessions = useMemo(
    () => [...sessions].sort((a, b) => b.finishedAt - a.finishedAt).slice(0, 12),
    [sessions]
  );

  const totalQuestions = allAttempts.length;
  const totalCorrect = allAttempts.filter((a) => a.isCorrect).length;
  const overallAccuracy =
    totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;
  const overallAvgSec =
    totalQuestions > 0
      ? (
          allAttempts.reduce((sum, a) => sum + a.durationMs, 0) /
          totalQuestions /
          1000
        ).toFixed(2)
      : '0.00';

  const recentMistakes = useMemo(
    () =>
      allAttempts
        .filter((a) => !a.isCorrect)
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 16),
    [allAttempts]
  );

  const filteredTagStats = useMemo(() => {
    if (filter === 'weak') return tagStats;
    return tagStats.filter((t) => t.level === filter);
  }, [filter, tagStats]);

  const tagsListRef = useRef<HTMLDivElement | null>(null);
  const reviewQueueRef = useRef<HTMLDivElement | null>(null);
  const mistakesRef = useRef<HTMLDivElement | null>(null);
  const sessionsRef = useRef<HTMLDivElement | null>(null);

  const tagsPageSize = useAutoPageSize(tagsListRef, 64, {
    reservedHeight: 36,
    min: 2,
    max: 9,
    fallback: 5,
  });
  const reviewPageSize = useAutoPageSize(reviewQueueRef, 58, {
    reservedHeight: 36,
    min: 2,
    max: 9,
    fallback: 4,
  });
  const mistakesPageSize = useAutoPageSize(mistakesRef, 82, {
    reservedHeight: 34,
    min: 2,
    max: 7,
    fallback: 3,
  });
  const sessionsPageSize = useAutoPageSize(sessionsRef, 56, {
    reservedHeight: 36,
    min: 2,
    max: 9,
    fallback: 4,
  });

  const tagsPager = usePagination(filteredTagStats, tagsPageSize, filter);
  const reviewPager = usePagination(reviewQueue, reviewPageSize);
  const mistakesPager = usePagination(recentMistakes, mistakesPageSize);
  const sessionsPager = usePagination(recentSessions, sessionsPageSize);

  const gridStroke = theme === 'dark' ? '#27272A' : '#EAEAEA';
  const tickColor = theme === 'dark' ? '#A1A1AA' : '#71717A';

  const wrongReviewCount = reviewQueue.filter(
    (item) => item.reason === 'wrong' || item.reason === 'both'
  ).length;
  const slowReviewCount = reviewQueue.filter(
    (item) => item.reason === 'slow'
  ).length;

  if (sessions.length === 0) {
    return (
      <div className="flex-1 min-h-0 flex flex-col">
        <header className="shrink-0 px-5 pt-safe pb-2.5">
          <h1 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
            统计分析
          </h1>
          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
            准确率曲线、毫秒耗时与薄弱题型定位
          </p>
        </header>

        <div className="flex-1 min-h-0 flex items-center px-5 pb-6">
          <section className="numa-surface-hero rounded-2xl p-6 text-center space-y-4 w-full numa-view-in">
            <div className="w-11 h-11 rounded-2xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#F4F5F8] dark:bg-white/[0.04] flex items-center justify-center mx-auto text-[#2563EB] dark:text-[#60A5FA]">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                你的进步曲线将从这里开始
              </h2>
              <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                先用 2 分钟完成一次「首次摸底测试」，Numa 会自动记录每道题的毫秒耗时与薄弱题型，为你绘制专属提速轨迹。
              </p>
            </div>
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={onStartPlacement}
                className="numa-btn-primary w-full h-11 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>开始首次摸底测试</span>
              </button>
              <button
                type="button"
                onClick={onLoadDemoData}
                className="w-full h-10 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] numa-press"
              >
                载入示例记录预览图表
              </button>
            </div>
          </section>
        </div>
      </div>
    );
  }

  const hasBothHabitViews =
    multiReview.insights.length > 0 && multiReview.errorBreakdown.length > 0;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Merged Single-Row Header: Segmented Pager + Level Badge */}
      <header className="shrink-0 numa-px pt-safe pb-2 flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <SegmentedPager
            size="sm"
            ariaLabel="统计分析分页切换"
            value={subTab}
            onChange={setSubTab}
            items={[
              { id: 'overview', label: '总览', icon: Activity },
              { id: 'habits', label: '习惯', icon: Sparkles },
              { id: 'tags', label: '题型', icon: Layers },
              {
                id: 'review',
                label: '复盘',
                icon: Flame,
                badge: reviewQueue.length > 0 ? reviewQueue.length : undefined,
              },
            ]}
          />
        </div>

        <span className="numa-surface px-2 h-8 rounded-[11px] inline-flex items-center text-[11px] font-semibold font-num text-[#2563EB] dark:text-[#60A5FA] shrink-0">
          {estimatedLevel}
        </span>
      </header>

      {/* Paginated Viewport */}
      <PagedViewport
        activeIndex={STATS_PAGES.indexOf(subTab)}
        pageCount={STATS_PAGES.length}
        pageKey={subTab}
        onChangeIndex={(idx) => setSubTab(STATS_PAGES[idx])}
        contentClassName="numa-vp-content"
        pages={[
          {
            key: 'overview',
            render: () => (
              <>
                {/* 1x4 Horizontal Compact KPI Strip */}
                <section className="shrink-0 numa-surface-hero rounded-2xl overflow-hidden grid grid-cols-4 divide-x divide-[#EAEAEA]/80 dark:divide-white/[0.06]">
                  <div className="px-2 py-2.5 text-center">
                    <div className="text-[10px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                      累计题量
                    </div>
                    <div className="mt-0.5 text-base font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                      {totalQuestions}
                    </div>
                  </div>

                  <div className="px-2 py-2.5 text-center">
                    <div className="text-[10px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                      正确率
                    </div>
                    <div className="mt-0.5 text-base font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                      {overallAccuracy}%
                    </div>
                  </div>

                  <div className="px-2 py-2.5 text-center">
                    <div className="text-[10px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                      均耗时
                    </div>
                    <div className="mt-0.5 text-base font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                      {overallAvgSec}s
                    </div>
                  </div>

                  <div className="px-2 py-2.5 text-center">
                    <div className="text-[10px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                      当前定级
                    </div>
                    <div className="mt-0.5 text-base font-semibold font-num tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
                      {estimatedLevel}
                    </div>
                  </div>
                </section>

                {/* Accuracy Trend Chart Card */}
                <section className="flex-1 min-h-[136px] flex flex-col numa-surface rounded-2xl numa-card-pad-sm space-y-1.5">
                  <div className="shrink-0 flex items-center justify-between gap-2">
                    <h2 className="text-[13px] font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                      正确率走势
                    </h2>
                    <span className="text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] shrink-0">
                      共 {sessions.length} 次 · %
                    </span>
                  </div>

                  <div className="flex-1 min-h-[96px] w-full min-w-0" data-no-swipe="true">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <AreaChart
                        data={trends}
                        margin={{ top: 6, right: 8, left: -4, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient id="numaAccGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop
                              offset="5%"
                              stopColor={theme === 'dark' ? '#60A5FA' : '#2563EB'}
                              stopOpacity={theme === 'dark' ? 0.3 : 0.24}
                            />
                            <stop
                              offset="95%"
                              stopColor={theme === 'dark' ? '#60A5FA' : '#2563EB'}
                              stopOpacity={0}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke={gridStroke}
                        />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 10.5, fill: tickColor }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          domain={[0, 100]}
                          ticks={[0, 25, 50, 75, 100]}
                          width={32}
                          tick={{ fontSize: 10.5, fill: tickColor }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{
                            stroke:
                              theme === 'dark'
                                ? 'rgba(96, 165, 250, 0.45)'
                                : 'rgba(37, 99, 235, 0.35)',
                            strokeWidth: 1.25,
                            strokeDasharray: '3 3',
                          }}
                          isAnimationActive={false}
                          offset={10}
                          wrapperStyle={{
                            outline: 'none',
                            pointerEvents: 'none',
                            zIndex: 20,
                          }}
                          content={(props) => (
                            <ChartTooltip
                              active={props.active}
                              label={props.label}
                              payload={props.payload}
                              metricLabel="正确率"
                              unit="%"
                              theme={theme}
                            />
                          )}
                        />
                        <Area
                          type="monotone"
                          dataKey="accuracyPct"
                          stroke={theme === 'dark' ? '#60A5FA' : '#2563EB'}
                          strokeWidth={2}
                          fill="url(#numaAccGrad)"
                          activeDot={(dotProps) => (
                            <AccuracyActiveDot
                              key={`dot-${dotProps.index ?? dotProps.cx ?? 0}`}
                              cx={dotProps.cx}
                              cy={dotProps.cy}
                              theme={theme}
                            />
                          )}
                          animationDuration={260}
                          animationEasing="ease-out"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                {/* Latency Trend Chart Card */}
                <section className="flex-1 min-h-[136px] flex flex-col numa-surface rounded-2xl numa-card-pad-sm space-y-1.5">
                  <div className="shrink-0 flex items-center justify-between gap-2">
                    <h2 className="text-[13px] font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                      单题耗时走势
                    </h2>
                    <span className="text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] shrink-0">
                      共 {totalQuestions} 题 · 秒
                    </span>
                  </div>

                  <div className="flex-1 min-h-[96px] w-full min-w-0" data-no-swipe="true">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <BarChart
                        data={trends}
                        margin={{ top: 6, right: 8, left: -4, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient id="numaBarIdleGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop
                              offset="0%"
                              stopColor={theme === 'dark' ? '#E4E4E7' : '#27272A'}
                            />
                            <stop
                              offset="100%"
                              stopColor={theme === 'dark' ? '#A1A1AA' : '#18181B'}
                            />
                          </linearGradient>
                          <linearGradient id="numaBarActiveGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop
                              offset="0%"
                              stopColor={theme === 'dark' ? '#93C5FD' : '#3B82F6'}
                            />
                            <stop
                              offset="100%"
                              stopColor={theme === 'dark' ? '#3B82F6' : '#2563EB'}
                            />
                          </linearGradient>
                          <linearGradient id="numaBarCursorGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop
                              offset="0%"
                              stopColor={theme === 'dark' ? '#60A5FA' : '#2563EB'}
                              stopOpacity={theme === 'dark' ? 0.03 : 0.02}
                            />
                            <stop
                              offset="100%"
                              stopColor={theme === 'dark' ? '#60A5FA' : '#2563EB'}
                              stopOpacity={theme === 'dark' ? 0.14 : 0.1}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke={gridStroke}
                        />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 10.5, fill: tickColor }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          width={32}
                          tickCount={4}
                          tick={{ fontSize: 10.5, fill: tickColor }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={<LatencyBarCursor />}
                          isAnimationActive={false}
                          offset={10}
                          wrapperStyle={{
                            outline: 'none',
                            pointerEvents: 'none',
                            zIndex: 20,
                          }}
                          content={(props) => (
                            <ChartTooltip
                              active={props.active}
                              label={props.label}
                              payload={props.payload}
                              metricLabel="单题均耗"
                              unit="s"
                              theme={theme}
                            />
                          )}
                        />
                        <Bar
                          dataKey="avgSec"
                          fill="url(#numaBarIdleGrad)"
                          activeBar={{
                            fill: 'url(#numaBarActiveGrad)',
                            stroke: 'none',
                          }}
                          radius={[6, 6, 0, 0]}
                          maxBarSize={28}
                          animationDuration={260}
                          animationEasing="ease-out"
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                {reviewQueue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setReviewSubTab('queue');
                      setSubTab('review');
                    }}
                    className="shrink-0 numa-surface w-full rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs numa-press"
                  >
                    <span className="flex items-center gap-2 font-medium text-[#09090B] dark:text-[#FAFAFA]">
                      <Flame className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      <span>
                        待消灭队列 <span className="font-num">{reviewQueue.length}</span> 题
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#2563EB] dark:text-[#60A5FA] font-medium">
                      <span>前往复盘</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </button>
                )}
              </>
            ),
          },
          {
            key: 'habits',
            render: () => (
              <section className="flex-1 min-h-0 flex flex-col numa-surface-hero rounded-2xl numa-card-pad-sm space-y-2.5">
                <div className="shrink-0 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                      多轮深度复盘与习惯画像
                    </h2>
                    <p className="text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] mt-0.5 truncate">
                      近 {multiReview.sessionCount} 轮 · {multiReview.totalQuestions} 题按键轨迹
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[10.5px] font-medium shrink-0 ${
                      multiReview.speedAccuracyStyle === 'impulsive'
                        ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                        : multiReview.speedAccuracyStyle === 'hesitant'
                          ? 'bg-blue-50 dark:bg-blue-950/40 text-[#2563EB] dark:text-[#60A5FA]'
                          : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {multiReview.speedAccuracyStyle === 'impulsive'
                      ? '先冲后改型'
                      : multiReview.speedAccuracyStyle === 'hesitant'
                        ? '谨慎复核型'
                        : '稳健直觉型'}
                  </span>
                </div>

                <div className="shrink-0 grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] p-3">
                <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  早期 → 近期正确率
                </div>
                <div className="mt-1 flex items-baseline gap-1.5 font-num tabular-nums">
                  <span className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                    {multiReview.earlierAccuracyPct}% → {multiReview.recentAccuracyPct}%
                  </span>
                  <span
                    className={`text-[11px] font-medium ${
                      multiReview.accuracyDeltaPct >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    ({multiReview.accuracyDeltaPct >= 0 ? '+' : ''}
                    {multiReview.accuracyDeltaPct}%)
                  </span>
                </div>
              </div>

              <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] p-3">
                <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  中位 P50 / 长尾 P90
                </div>
                <div className="mt-1 flex items-baseline gap-1.5 font-num tabular-nums">
                  <span className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                    {(multiReview.p50Ms / 1000).toFixed(2)}s / {(multiReview.p90Ms / 1000).toFixed(2)}s
                  </span>
                  <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    ×{multiReview.stabilityRatio}
                  </span>
                </div>
              </div>

              <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] p-3">
                <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  思考占比 · 退格率
                </div>
                <div className="mt-1 font-num tabular-nums text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  {multiReview.thinkSharePct}% · {multiReview.backspaceRatePct}%
                </div>
                <div className="text-[10px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                  自纠成功 {multiReview.selfCorrectedCount} 题
                </div>
              </div>

              <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] p-3">
                <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  末段 30% 耐力变化
                </div>
                <div className="mt-1 font-num tabular-nums text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  {multiReview.fatigueAccuracyDeltaPct >= 0 ? '+' : ''}
                  {multiReview.fatigueAccuracyDeltaPct}% ·{' '}
                  {multiReview.fatigueMsDelta >= 0 ? '+' : ''}
                  {(multiReview.fatigueMsDelta / 1000).toFixed(2)}s
                </div>
                <div className="text-[10px] text-[#71717A] dark:text-[#A1A1AA]">
                  {multiReview.fatigueAccuracyDeltaPct <= -10 ||
                  multiReview.fatigueMsDelta >= 450
                    ? '后半程注意专注节奏'
                    : '全组耐力输出稳定'}
                </div>
              </div>
            </div>

            {hasBothHabitViews && (
              <div className="shrink-0">
                <SegmentedPager
                  size="sm"
                  ariaLabel="习惯洞察与错因切换"
                  value={habitTab}
                  onChange={setHabitTab}
                  items={[
                    { id: 'insights', label: '核心洞察' },
                    {
                      id: 'errors',
                      label: '错因归类',
                      badge: multiReview.errorBreakdown.length,
                    },
                  ]}
                />
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto numa-scroll pr-0.5">
              {(habitTab === 'insights' || !hasBothHabitViews) &&
                multiReview.insights.length > 0 && (
                  <div className="space-y-1.5 pt-0.5 numa-view-in">
                    {multiReview.insights.map((line, i) => (
                      <p
                        key={i}
                        className="text-xs leading-relaxed text-[#3F3F46] dark:text-[#D4D4D8] flex gap-2"
                      >
                        <span className="font-num text-[#2563EB] dark:text-[#60A5FA] shrink-0">
                          ·
                        </span>
                        <span>{line}</span>
                      </p>
                    ))}
                  </div>
                )}

              {(habitTab === 'errors' || (!hasBothHabitViews && multiReview.insights.length === 0)) &&
                multiReview.errorBreakdown.length > 0 && (
                  <div className="space-y-2 pt-0.5 numa-view-in">
                    <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                      错题成因分布（按输入轨迹自动归类）
                    </div>
                    <div className="space-y-2">
                      {multiReview.errorBreakdown.slice(0, 3).map((item) => (
                        <div key={item.pattern} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                              {item.label}
                            </span>
                            <span className="font-num tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                              {item.count} 次 ({item.sharePct}%)
                            </span>
                          </div>
                          <div className="w-full h-1 rounded-full bg-[#EFEFF2] dark:bg-[#1A1A20] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-rose-500"
                              style={{ width: `${item.sharePct}%` }}
                            />
                          </div>
                          <div className="text-[11px] font-num text-[#71717A] dark:text-[#A1A1AA] truncate">
                            典型：{item.sampleExpression} → {item.sampleTrace}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
            </div>
          </section>
            ),
          },
          {
            key: 'tags',
            render: () => (
              <section className="flex-1 min-h-0 flex flex-col gap-[var(--numa-gap-stack)]">
                <div className="shrink-0 grid grid-cols-[auto_repeat(6,minmax(0,1fr))] gap-1">
                  {(['weak', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6'] as FilterKey[]).map(
                    (key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setFilter(key)}
                        className={`h-7 rounded-lg text-[11px] font-medium font-num whitespace-nowrap border transition-colors numa-press ${
                          key === 'weak' ? 'px-2.5' : 'px-1'
                        } ${
                          filter === key
                            ? 'bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] border-transparent'
                            : 'bg-white/70 dark:bg-white/[0.03] text-[#71717A] dark:text-[#A1A1AA] border-[#EAEAEA] dark:border-white/[0.08]'
                        }`}
                      >
                        {key === 'weak' ? '薄弱优先' : key}
                      </button>
                    )
                  )}
                </div>

                <div className="flex-1 min-h-0 flex flex-col numa-surface rounded-2xl numa-card-pad-sm">
                  {tagsPager.pageItems.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center py-6 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      该级别暂无作答记录
                    </div>
                  ) : (
                    <div
                      ref={tagsListRef}
                      className="flex-1 min-h-0 flex flex-col justify-between"
                    >
                      <div className="flex-1 min-h-0 overflow-y-auto numa-scroll divide-y divide-[#EAEAEA] dark:divide-white/[0.06]">
                        {tagsPager.pageItems.map((item) => {
                          const accPct = Math.round(item.accuracy * 100);
                          const hesitationPct = Math.round(item.hesitationRate * 100);
                          return (
                            <div key={item.tag} className="py-2 first:pt-0 last:pb-0 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] truncate flex items-center gap-1.5">
                                    <span className="font-num text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                                      {item.level}
                                    </span>
                                    <span className="truncate">{item.label}</span>
                                    {item.trend === 'improving' ? (
                                      <TrendingUp
                                        className="w-3.5 h-3.5 text-emerald-500 shrink-0"
                                        aria-label="近期进步"
                                      />
                                    ) : item.trend === 'declining' ? (
                                      <TrendingDown
                                        className="w-3.5 h-3.5 text-rose-500 shrink-0"
                                        aria-label="近期波动下滑"
                                      />
                                    ) : (
                                      <Minus
                                        className="w-3 h-3 text-[#A1A1AA] shrink-0"
                                        aria-label="发挥稳定"
                                      />
                                    )}
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                                    <span>掌控 {item.masteryScore}</span>
                                    <span>·</span>
                                    <span>
                                      {accPct}% · {(item.avgMs / 1000).toFixed(1)}s · {item.total}题
                                    </span>
                                    {hesitationPct > 15 && (
                                      <span className="px-1.5 py-0.2 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[10px]">
                                        犹豫 {hesitationPct}%
                                      </span>
                                    )}
                                  </div>
                                </div>
                                {onOpenCoachForTag && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenCoachForTag(item.tag)}
                                    className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg bg-[#F4F4F5] dark:bg-white/[0.06] text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] shrink-0 numa-press"
                                  >
                                    <GraduationCap className="w-3 h-3" />
                                    <span>学技巧</span>
                                  </button>
                                )}
                              </div>
                              <div className="w-full h-1 rounded-full bg-[#EFEFF2] dark:bg-[#1A1A20] overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-[width] duration-300 ease-out ${
                                    accPct >= 90
                                      ? 'bg-emerald-500'
                                      : accPct >= 75
                                        ? 'bg-[#2563EB]'
                                        : 'bg-rose-500'
                                  }`}
                                  style={{ width: `${accPct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <ListPager
                        compact
                        page={tagsPager.page}
                        totalPages={tagsPager.totalPages}
                        onChange={tagsPager.setPage}
                      />
                    </div>
                  )}
                </div>

                {tagStats.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onStartWeakTagsDrill(tagStats.slice(0, 3).map((t) => t.tag))
                    }
                    className="shrink-0 numa-surface w-full numa-btn-h-sm rounded-xl text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center gap-1.5 numa-press"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>强化前 3 弱项</span>
                  </button>
                )}
              </section>
            ),
          },
          {
            key: 'review',
            render: () => (
              <section className="flex-1 min-h-0 flex flex-col gap-[var(--numa-gap-stack)]">
                <div className="shrink-0">
                  <SegmentedPager
                    size="sm"
                    ariaLabel="复盘队列分类切换"
                    value={reviewSubTab}
                    onChange={setReviewSubTab}
                    items={[
                      {
                        id: 'queue',
                        label: `待消灭(${reviewQueue.length})`,
                      },
                      {
                        id: 'mistakes',
                        label: `错题(${recentMistakes.length})`,
                      },
                      {
                        id: 'sessions',
                        label: `轮次(${recentSessions.length})`,
                      },
                    ]}
                  />
                </div>

                {reviewSubTab === 'queue' && (
                  <div className="flex-1 min-h-0 flex flex-col numa-surface rounded-2xl numa-card-pad-sm space-y-2.5 numa-view-in">
                    <div className="shrink-0 flex items-center gap-2.5">
                      <div
                        className={`w-8 h-8 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#F4F5F8] dark:bg-white/[0.04] flex items-center justify-center shrink-0 ${
                          reviewQueue.length > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {reviewQueue.length > 0 ? (
                          <Flame className="w-4 h-4" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                          {reviewQueue.length > 0
                            ? `待消灭 ${reviewQueue.length} 题`
                            : '错题与卡顿已全部清零'}
                        </div>
                        <p className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] truncate">
                          {reviewQueue.length > 0
                            ? `${wrongReviewCount} 错题 · ${slowReviewCount} 卡顿 (>1.5×中位)`
                            : '答错或超时 1.5 倍的题目会自动归集于此'}
                        </p>
                      </div>
                    </div>

                    {reviewQueue.length > 0 && (
                      <>
                        <div
                          ref={reviewQueueRef}
                          className="flex-1 min-h-0 flex flex-col justify-between border-t border-[#EAEAEA] dark:border-white/[0.06]"
                        >
                          <div className="flex-1 min-h-0 overflow-y-auto numa-scroll divide-y divide-[#EAEAEA] dark:divide-white/[0.06]">
                            {reviewPager.pageItems.map((item) => {
                              const slowRatio =
                                item.tagAvgMs > 0
                                  ? (item.lastDurationMs / item.tagAvgMs).toFixed(1)
                                  : '1.5';
                              return (
                                <div
                                  key={item.expression}
                                  className="py-2 flex items-center justify-between gap-3"
                                >
                                  <div className="min-w-0">
                                    <div className="text-sm font-medium font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                                      {item.expression}
                                    </div>
                                    <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                                      {TAG_CATALOG[item.primaryTag]?.shortLabel ??
                                        item.primaryTag}{' '}
                                      ·{' '}
                                      {item.reason === 'both'
                                        ? `错题且卡顿 (${slowRatio}×)`
                                        : item.reason === 'wrong'
                                          ? '历史错题'
                                          : `卡顿 (${slowRatio}×基线)`}
                                      {(item.missCount ?? 0) > 1
                                        ? ` · 错${item.missCount}次`
                                        : ''}
                                    </div>
                                  </div>
                                  <div className="text-xs font-num tabular-nums text-[#52525B] dark:text-[#A1A1AA] shrink-0">
                                    {(item.lastDurationMs / 1000).toFixed(1)}s
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <ListPager
                            compact
                            page={reviewPager.page}
                            totalPages={reviewPager.totalPages}
                            onChange={reviewPager.setPage}
                          />
                        </div>

                        <button
                          type="button"
                          onClick={onStartReviewDrill}
                          className="shrink-0 numa-btn-primary numa-btn-h-sm w-full rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium flex items-center justify-center gap-2"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>
                            开启专项消灭 ({Math.min(15, reviewQueue.length)} 题)
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                )}

                {reviewSubTab === 'mistakes' && (
                  <div className="flex-1 min-h-0 flex flex-col numa-surface rounded-2xl numa-card-pad-sm numa-view-in">
                    {recentMistakes.length === 0 ? (
                      <div className="flex-1 flex flex-col items-center justify-center py-6 text-center space-y-1.5">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                        <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                          近期暂无错题记录，继续保持稳健发挥
                        </div>
                      </div>
                    ) : (
                      <div
                        ref={mistakesRef}
                        className="flex-1 min-h-0 flex flex-col justify-between"
                      >
                        <div className="flex-1 min-h-0 overflow-y-auto numa-scroll divide-y divide-[#EAEAEA] dark:divide-white/[0.06]">
                          {mistakesPager.pageItems.map((m) => {
                            const pattern = m.errorPattern;
                            return (
                              <div key={m.id} className="py-2 first:pt-0 last:pb-0 space-y-1">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="text-sm font-medium font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                                      {m.expression} ={' '}
                                      <span className="text-emerald-600 dark:text-emerald-400">
                                        {m.correctAnswer}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-0.5 flex items-center flex-wrap gap-1.5">
                                      <span>{TAG_CATALOG[m.primaryTag]?.shortLabel ?? TAG_CATALOG[m.primaryTag]?.label ?? m.primaryTag}</span>
                                      <span>·</span>
                                      <span>
                                        误填{' '}
                                        <span className="font-num tabular-nums text-rose-600 dark:text-rose-400">
                                          {m.userInput || '跳过'}
                                        </span>
                                      </span>
                                      {pattern && (
                                        <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-[10px] text-rose-700 dark:text-rose-300">
                                          {ERROR_PATTERN_LABELS[pattern]}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                                      {(m.durationMs / 1000).toFixed(1)}s
                                    </span>
                                    {onOpenCoachForTag && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenCoachForTag(m.primaryTag)}
                                        className="inline-flex items-center gap-1 px-2 h-6 rounded-lg bg-[#F4F4F5] dark:bg-white/[0.06] text-[10.5px] font-medium text-[#2563EB] dark:text-[#60A5FA] numa-press"
                                      >
                                        <GraduationCap className="w-3 h-3" />
                                        <span>学技巧</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                                <div className="text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] bg-[#F4F5F8] dark:bg-white/[0.04] rounded-lg px-2 py-1 break-all">
                                  路径：{formatInputPathTrace(m)}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <ListPager
                          compact
                          page={mistakesPager.page}
                          totalPages={mistakesPager.totalPages}
                          onChange={mistakesPager.setPage}
                        />
                      </div>
                    )}
                  </div>
                )}

                {reviewSubTab === 'sessions' && (
                  <div className="flex-1 min-h-0 flex flex-col numa-surface rounded-2xl numa-card-pad-sm numa-view-in">
                    <div
                      ref={sessionsRef}
                      className="flex-1 min-h-0 flex flex-col justify-between"
                    >
                      <div className="flex-1 min-h-0 overflow-y-auto numa-scroll divide-y divide-[#EAEAEA] dark:divide-white/[0.06]">
                        {sessionsPager.pageItems.map((sess) => {
                          const isOpen = expandedSessionId === sess.id;
                          return (
                            <div key={sess.id} className="py-2 first:pt-0 last:pb-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSessionId(isOpen ? null : sess.id)
                                }
                                aria-expanded={isOpen}
                                className="w-full flex items-center justify-between gap-2 text-left"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                                    {sess.stageName}
                                  </div>
                                  <div className="text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                                    {new Date(sess.finishedAt).toLocaleString('zh-CN', {
                                      month: '2-digit',
                                      day: '2-digit',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}{' '}
                                    · {Math.round(sess.accuracy * 100)}% ({sess.correctCount}/
                                    {sess.totalQuestions}) · {(sess.avgMs / 1000).toFixed(2)}s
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
                                  <div className="pt-2 mt-1.5 space-y-1.5 border-t border-[#EAEAEA] dark:border-white/[0.06] max-h-52 overflow-y-auto numa-scroll pr-1">
                                    {sess.records.map((rec, rIdx) => (
                                      <div
                                        key={rec.id}
                                        className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] px-2.5 py-1.5 space-y-1 text-xs"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <div className="flex items-center gap-1.5 min-w-0 font-num tabular-nums">
                                            <span className="text-[#A1A1AA] text-[10px]">
                                              #{rIdx + 1}
                                            </span>
                                            <span className="font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                                              {rec.expression} = {rec.correctAnswer}
                                            </span>
                                            <span
                                              className={`px-1.5 py-0.5 rounded text-[10px] ${
                                                rec.isCorrect
                                                  ? rec.selfCorrected
                                                    ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                                                    : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                                              }`}
                                            >
                                              {rec.isCorrect
                                                ? rec.selfCorrected
                                                  ? '改对'
                                                  : '一次对'
                                                : '错'}
                                            </span>
                                          </div>
                                          <div className="flex items-center gap-2 shrink-0">
                                            <span className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                                              {(rec.durationMs / 1000).toFixed(2)}s
                                            </span>
                                            {(!rec.isCorrect || rec.selfCorrected) &&
                                              onOpenCoachForTag && (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    onOpenCoachForTag(rec.primaryTag)
                                                  }
                                                  className="text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA]"
                                                >
                                                  学技巧
                                                </button>
                                              )}
                                          </div>
                                        </div>
                                        <div className="text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] break-all">
                                          {formatInputPathTrace(rec)}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <ListPager
                        compact
                        page={sessionsPager.page}
                        totalPages={sessionsPager.totalPages}
                        onChange={sessionsPager.setPage}
                      />
                    </div>
                  </div>
                )}
              </section>
            ),
          },
        ]}
      />
    </div>
  );
}

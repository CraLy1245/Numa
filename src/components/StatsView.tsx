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
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Flame,
  GraduationCap,
  Minus,
  Play,
  RotateCcw,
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

type FilterKey = 'weak' | LevelId;
type ChartMode = 'accuracy' | 'latency';
type HubTab = 'review' | 'tags' | 'sessions' | 'mistakes';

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
  const [chartMode, setChartMode] = useState<ChartMode>('accuracy');
  const [hubTab, setHubTab] = useState<HubTab>(() =>
    reviewQueue.length > 0 ? 'review' : 'tags'
  );
  const [filter, setFilter] = useState<FilterKey>('weak');
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const prevSessionsCountRef = useRef(sessions.length);

  useEffect(() => {
    if (prevSessionsCountRef.current === 0 && sessions.length > 0) {
      setHubTab(reviewQueue.length > 0 ? 'review' : 'tags');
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
        .slice(0, 15),
    [allAttempts]
  );

  const filteredTagStats = useMemo(() => {
    if (filter === 'weak') return tagStats.slice(0, 8);
    return tagStats.filter((t) => t.level === filter);
  }, [filter, tagStats]);

  const gridStroke = theme === 'dark' ? '#27272A' : '#EAEAEA';
  const tickColor = theme === 'dark' ? '#A1A1AA' : '#71717A';
  const tooltipStyle = {
    backgroundColor: theme === 'dark' ? '#0B0B0D' : '#FFFFFF',
    borderColor: theme === 'dark' ? '#27272A' : '#EAEAEA',
    borderRadius: '12px',
    fontSize: '12px',
    color: theme === 'dark' ? '#FAFAFA' : '#09090B',
  };

  const wrongReviewCount = reviewQueue.filter(
    (item) => item.reason === 'wrong' || item.reason === 'both'
  ).length;
  const slowReviewCount = reviewQueue.filter(
    (item) => item.reason === 'slow'
  ).length;

  if (sessions.length === 0) {
    return (
      <div className="px-5 pt-safe pb-28 space-y-5 numa-view-in">
        <header>
          <h1 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
            统计分析
          </h1>
          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
            准确率曲线、毫秒耗时与薄弱题型定位
          </p>
        </header>

        <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-6 text-center space-y-4">
          <div className="w-11 h-11 rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141417] flex items-center justify-center mx-auto text-[#52525B] dark:text-[#A1A1AA]">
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
              className="w-full h-11 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2 numa-press"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>开始首次摸底测试</span>
            </button>
            <button
              type="button"
              onClick={onLoadDemoData}
              className="w-full h-10 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] numa-press"
            >
              载入示例记录预览图表
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="px-5 pt-safe pb-28 space-y-5 numa-view-in">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
          统计分析
        </h1>
        <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5 font-num tabular-nums">
          共记录 {sessions.length} 次训练 · {totalQuestions} 道本地算题
        </p>
      </header>

      {/* Module 1: Unified 2x2 KPI Summary Card */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] overflow-hidden grid grid-cols-2">
        <div className="p-4 border-b border-r border-[#EAEAEA] dark:border-[#27272A]">
          <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">累计题量</div>
          <div className="mt-1.5 text-2xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
            {totalQuestions}
          </div>
          <div className="mt-0.5 text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
            答对 {totalCorrect} 题
          </div>
        </div>

        <div className="p-4 border-b border-[#EAEAEA] dark:border-[#27272A]">
          <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">综合正确率</div>
          <div className="mt-1.5 text-2xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
            {overallAccuracy}%
          </div>
          <div className="mt-0.5 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
            近 {sessions.length} 组平均
          </div>
        </div>

        <div className="p-4 border-r border-[#EAEAEA] dark:border-[#27272A]">
          <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">平均单题耗时</div>
          <div className="mt-1.5 text-2xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
            {overallAvgSec}s
          </div>
          <div className="mt-0.5 text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
            {Math.round(Number(overallAvgSec) * 1000)} ms
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">当前定级</div>
          <div className="mt-1.5 text-2xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
            {estimatedLevel}
          </div>
          <div className="mt-0.5 text-[11px] text-[#71717A] dark:text-[#A1A1AA] truncate">
            {LEVEL_CATALOG.find((l) => l.id === estimatedLevel)?.title}
          </div>
        </div>
      </section>

      {/* Module 2: Unified Trend Chart Card with Accuracy / Latency Switcher */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
              训练走势
            </h2>
            <p className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
              最近 {trends.length} 次 ·{' '}
              {chartMode === 'accuracy' ? '正确率 (%)' : '单题均耗 (秒)'}
            </p>
          </div>

          <div
            className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#F4F4F5] dark:bg-[#141417]"
            role="tablist"
            aria-label="切换走势图表指标"
          >
            <button
              type="button"
              role="tab"
              aria-selected={chartMode === 'accuracy'}
              onClick={() => setChartMode('accuracy')}
              className={`px-2.5 h-7 rounded-md text-xs font-medium transition-[background-color,color] duration-150 ${
                chartMode === 'accuracy'
                  ? 'bg-white dark:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA]'
                  : 'text-[#71717A] dark:text-[#A1A1AA]'
              }`}
            >
              正确率
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={chartMode === 'latency'}
              onClick={() => setChartMode('latency')}
              className={`px-2.5 h-7 rounded-md text-xs font-medium transition-[background-color,color] duration-150 ${
                chartMode === 'latency'
                  ? 'bg-white dark:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA]'
                  : 'text-[#71717A] dark:text-[#A1A1AA]'
              }`}
            >
              耗时
            </button>
          </div>
        </div>

        <div className="h-44 w-full min-w-0">
          {chartMode === 'accuracy' ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={trends}
                margin={{ top: 8, right: 8, left: -24, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="numaAccGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563EB" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={gridStroke}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: tickColor }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: tickColor }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(val) => [`${val ?? 0}%`, '正确率']}
                />
                <Area
                  type="monotone"
                  dataKey="accuracyPct"
                  stroke="#2563EB"
                  strokeWidth={2}
                  fill="url(#numaAccGrad)"
                  animationDuration={260}
                  animationEasing="ease-out"
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={trends}
                margin={{ top: 8, right: 8, left: -24, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={gridStroke}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: tickColor }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: tickColor }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(val) => [`${val ?? 0}s`, '单题均耗']}
                />
                <Bar
                  dataKey="avgSec"
                  fill={theme === 'dark' ? '#E4E4E7' : '#18181B'}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={28}
                  animationDuration={260}
                  animationEasing="ease-out"
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* Module 2.5: Multi-Session Deep Retrospective & Habit Profile */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
              多轮深度复盘与习惯画像
            </h2>
            <p className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
              基于近 {multiReview.sessionCount} 轮 · {multiReview.totalQuestions} 题按键轨迹分析
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium shrink-0 ${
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

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#141417] border border-[#EAEAEA] dark:border-[#27272A] p-3">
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

          <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#141417] border border-[#EAEAEA] dark:border-[#27272A] p-3">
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

          <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#141417] border border-[#EAEAEA] dark:border-[#27272A] p-3">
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

          <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#141417] border border-[#EAEAEA] dark:border-[#27272A] p-3">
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

        {multiReview.errorBreakdown.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-[#EAEAEA] dark:border-[#27272A]">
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
                  <div className="w-full h-1 rounded-full bg-[#F4F4F5] dark:bg-[#1C1C20] overflow-hidden">
                    <div
                      className="h-full bg-rose-500"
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

        {multiReview.insights.length > 0 && (
          <div className="pt-2 border-t border-[#EAEAEA] dark:border-[#27272A] space-y-1.5">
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
      </section>

      {/* Module 3: Unified Weakness, Review Queue, Session Traces & Mistakes Hub */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] overflow-hidden">
        <div className="p-3 border-b border-[#EAEAEA] dark:border-[#27272A]">
          <div
            className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#F4F4F5] dark:bg-[#141417]"
            role="tablist"
            aria-label="错题与薄弱项详情分类"
          >
            <button
              type="button"
              role="tab"
              aria-selected={hubTab === 'review'}
              onClick={() => setHubTab('review')}
              className={`h-8 rounded-lg text-[11px] font-medium font-num tabular-nums transition-[background-color,color] duration-150 ${
                hubTab === 'review'
                  ? 'bg-white dark:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA]'
                  : 'text-[#71717A] dark:text-[#A1A1AA]'
              }`}
            >
              待消灭({reviewQueue.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={hubTab === 'tags'}
              onClick={() => setHubTab('tags')}
              className={`h-8 rounded-lg text-[11px] font-medium transition-[background-color,color] duration-150 ${
                hubTab === 'tags'
                  ? 'bg-white dark:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA]'
                  : 'text-[#71717A] dark:text-[#A1A1AA]'
              }`}
            >
              题型
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={hubTab === 'sessions'}
              onClick={() => setHubTab('sessions')}
              className={`h-8 rounded-lg text-[11px] font-medium font-num tabular-nums transition-[background-color,color] duration-150 ${
                hubTab === 'sessions'
                  ? 'bg-white dark:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA]'
                  : 'text-[#71717A] dark:text-[#A1A1AA]'
              }`}
            >
              复盘({recentSessions.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={hubTab === 'mistakes'}
              onClick={() => setHubTab('mistakes')}
              className={`h-8 rounded-lg text-[11px] font-medium font-num tabular-nums transition-[background-color,color] duration-150 ${
                hubTab === 'mistakes'
                  ? 'bg-white dark:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA]'
                  : 'text-[#71717A] dark:text-[#A1A1AA]'
              }`}
            >
              错题({recentMistakes.length})
            </button>
          </div>
        </div>

        {hubTab === 'review' && (
          <div className="p-4 space-y-3.5 numa-view-in">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-9 h-9 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141417] flex items-center justify-center shrink-0 ${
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
                <p className="text-xs font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                  {reviewQueue.length > 0
                    ? `${wrongReviewCount} 道错题 · ${slowReviewCount} 道卡顿 (>1.5×中位耗时)`
                    : '答错或超时 1.5 倍的题目会自动归集于此'}
                </p>
              </div>
            </div>

            {reviewQueue.length > 0 && (
              <>
                <div className="divide-y divide-[#EAEAEA] dark:divide-[#27272A] border-t border-[#EAEAEA] dark:border-[#27272A]">
                  {reviewQueue.slice(0, 6).map((item) => {
                    const slowRatio =
                      item.tagAvgMs > 0
                        ? (item.lastDurationMs / item.tagAvgMs).toFixed(1)
                        : '1.5';
                    return (
                      <div
                        key={item.expression}
                        className="py-2.5 flex items-center justify-between gap-3"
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

                <button
                  type="button"
                  onClick={onStartReviewDrill}
                  className="w-full h-11 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2 numa-press"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>
                    开启专项消灭 ({Math.min(15, reviewQueue.length)} 题)
                  </span>
                </button>
              </>
            )}
          </div>
        )}

        {hubTab === 'tags' && (
          <div className="p-4 space-y-3 numa-view-in">
            <div className="grid grid-cols-[auto_repeat(6,minmax(0,1fr))] gap-1">
              {(['weak', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6'] as FilterKey[]).map(
                (key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={`h-7 rounded-lg text-[11px] font-medium font-num whitespace-nowrap border transition-colors ${
                      key === 'weak' ? 'px-2.5' : 'px-1'
                    } ${
                      filter === key
                        ? 'bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] border-transparent'
                        : 'bg-transparent text-[#71717A] dark:text-[#A1A1AA] border-[#EAEAEA] dark:border-[#27272A]'
                    }`}
                  >
                    {key === 'weak' ? '薄弱优先' : key}
                  </button>
                )
              )}
            </div>

            <div className="divide-y divide-[#EAEAEA] dark:divide-[#27272A] border-t border-[#EAEAEA] dark:border-[#27272A]">
              {filteredTagStats.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  该级别暂无作答记录
                </div>
              ) : (
                filteredTagStats.map((item) => {
                  const accPct = Math.round(item.accuracy * 100);
                  const hesitationPct = Math.round(item.hesitationRate * 100);
                  return (
                    <div key={item.tag} className="py-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] truncate flex items-center gap-1.5">
                            <span className="font-num text-xs text-[#71717A] dark:text-[#A1A1AA]">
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
                          <div className="mt-0.5 flex items-center gap-2 text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                            <span>掌控分 {item.masteryScore}</span>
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
                            className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg bg-[#F4F4F5] dark:bg-[#141417] text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] shrink-0 numa-press"
                          >
                            <GraduationCap className="w-3 h-3" />
                            <span>学技巧</span>
                          </button>
                        )}
                      </div>
                      <div className="w-full h-1 rounded-full bg-[#F4F4F5] dark:bg-[#1C1C20] overflow-hidden">
                        <div
                          className={`h-full transition-[width] duration-300 ease-out ${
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
                })
              )}
            </div>

            {tagStats.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onStartWeakTagsDrill(tagStats.slice(0, 3).map((t) => t.tag))
                }
                className="w-full h-10 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#FAFAFA] dark:hover:bg-[#141417] flex items-center justify-center gap-1.5 numa-press"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>强化前 3 弱项</span>
              </button>
            )}
          </div>
        )}

        {hubTab === 'sessions' && (
          <div className="divide-y divide-[#EAEAEA] dark:divide-[#27272A] numa-view-in">
            {recentSessions.map((sess) => {
              const isOpen = expandedSessionId === sess.id;
              return (
                <div key={sess.id} className="px-4 py-3">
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
                      <div className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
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
                      <div className="pt-2.5 mt-2.5 space-y-2 border-t border-[#EAEAEA] dark:border-[#27272A]">
                        {sess.records.map((rec, rIdx) => (
                          <div
                            key={rec.id}
                            className="rounded-xl bg-[#FAFAFA] dark:bg-[#141417] px-3 py-2 space-y-1 text-xs"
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
                            <div className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] break-all">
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
        )}

        {hubTab === 'mistakes' && (
          <div className="p-4 numa-view-in">
            {recentMistakes.length === 0 ? (
              <div className="py-6 text-center space-y-1.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 mx-auto" />
                <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  近期暂无错题记录，继续保持稳健发挥
                </div>
              </div>
            ) : (
              <div className="divide-y divide-[#EAEAEA] dark:divide-[#27272A]">
                {recentMistakes.map((m) => {
                  const pattern = m.errorPattern;
                  return (
                    <div key={m.id} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-medium font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                            {m.expression} ={' '}
                            <span className="text-emerald-600 dark:text-emerald-400">
                              {m.correctAnswer}
                            </span>
                          </div>
                          <div className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5 flex items-center flex-wrap gap-1.5">
                            <span>{TAG_CATALOG[m.primaryTag]?.label ?? m.primaryTag}</span>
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
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                            {(m.durationMs / 1000).toFixed(1)}s
                          </span>
                          {onOpenCoachForTag && (
                            <button
                              type="button"
                              onClick={() => onOpenCoachForTag(m.primaryTag)}
                              className="inline-flex items-center gap-1 px-2 h-7 rounded-lg bg-[#F4F4F5] dark:bg-[#141417] text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] numa-press"
                            >
                              <GraduationCap className="w-3 h-3" />
                              <span>学技巧</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] bg-[#FAFAFA] dark:bg-[#141417] rounded-lg px-2.5 py-1.5 break-all">
                        路径：{formatInputPathTrace(m)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

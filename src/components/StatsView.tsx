import { useMemo, useState } from 'react';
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
import { BarChart3, CheckCircle2, Flame, Play, RotateCcw } from 'lucide-react';
import type { LevelId, ReviewItem, SessionRecord, TagId } from '../types/numa';
import {
  computeDailyTrends,
  computeTagStats,
  flattenAttempts,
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
  onLoadDemoData: () => void;
}

type FilterKey = 'weak' | LevelId;

export function StatsView({
  sessions,
  estimatedLevel,
  theme,
  reviewQueue,
  onStartPlacement,
  onStartReviewDrill,
  onStartWeakTagsDrill,
  onLoadDemoData,
}: StatsViewProps) {
  const [filter, setFilter] = useState<FilterKey>('weak');

  const allAttempts = useMemo(() => flattenAttempts(sessions), [sessions]);
  const tagStats = useMemo(() => computeTagStats(allAttempts), [allAttempts]);
  const trends = useMemo(() => computeDailyTrends(sessions), [sessions]);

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
        .slice(0, 12),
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
      <div className="px-5 pt-safe pb-28 space-y-6">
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
              className="w-full h-11 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>开始首次摸底测试</span>
            </button>
            <button
              type="button"
              onClick={onLoadDemoData}
              className="w-full h-10 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] transition-colors"
            >
              载入示例记录预览图表
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="px-5 pt-safe pb-28 space-y-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
          统计分析
        </h1>
        <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
          共记录 {sessions.length} 次训练 · {totalQuestions} 道本地算题
        </p>
      </header>

      {/* 2x2 KPI Summary */}
      <section className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-4">
          <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">累计题量</div>
          <div className="mt-1.5 text-2xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
            {totalQuestions}
          </div>
          <div className="mt-0.5 text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
            答对 {totalCorrect} 题
          </div>
        </div>

        <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-4">
          <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">综合正确率</div>
          <div className="mt-1.5 text-2xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
            {overallAccuracy}%
          </div>
          <div className="mt-0.5 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
            近 {sessions.length} 组平均
          </div>
        </div>

        <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-4">
          <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">平均单题耗时</div>
          <div className="mt-1.5 text-2xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
            {overallAvgSec}s
          </div>
          <div className="mt-0.5 text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
            {Math.round(Number(overallAvgSec) * 1000)} ms
          </div>
        </div>

        <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-4">
          <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">当前定级</div>
          <div className="mt-1.5 text-2xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
            {estimatedLevel}
          </div>
          <div className="mt-0.5 text-[11px] text-[#71717A] dark:text-[#A1A1AA] truncate">
            {LEVEL_CATALOG.find((l) => l.id === estimatedLevel)?.title}
          </div>
        </div>
      </section>

      {/* Recharts Accuracy Trend */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
            正确率走势 (%)
          </h2>
          <span className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
            最近 {trends.length} 次
          </span>
        </div>
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={trends}
              margin={{ top: 6, right: 8, left: -24, bottom: 0 }}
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
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Recharts Latency Trend */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
            单题平均耗时 (秒)
          </h2>
          <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
            越低越快
          </span>
        </div>
        <div className="h-40 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={trends}
              margin={{ top: 6, right: 8, left: -24, bottom: 0 }}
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
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Mistakes & Slow-Question Elimination Card */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-4 space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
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
              <h2 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                错题与卡顿专项复刷
              </h2>
              <p className="text-xs font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                {reviewQueue.length > 0
                  ? `待消灭 ${reviewQueue.length} 题 · ${wrongReviewCount} 错题 · ${slowReviewCount} 卡顿 (>1.5×均耗)`
                  : '当前已全部消灭，暂无待复刷题目'}
              </p>
            </div>
          </div>
        </div>

        {reviewQueue.length > 0 && (
          <>
            <div className="divide-y divide-[#EAEAEA] dark:divide-[#27272A] border-t border-[#EAEAEA] dark:border-[#27272A]">
              {reviewQueue.slice(0, 5).map((item) => {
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
                        {TAG_CATALOG[item.primaryTag]?.shortLabel ?? item.primaryTag} ·{' '}
                        {item.reason === 'both'
                          ? `错题且卡顿 (${slowRatio}×)`
                          : item.reason === 'wrong'
                            ? '历史错题'
                            : `卡顿耗时 (${slowRatio}×均耗)`}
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
              className="w-full h-11 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>
                开启专项消灭 ({Math.min(15, reviewQueue.length)} 题)
              </span>
            </button>
          </>
        )}
      </section>

      {/* Tag Mastery Breakdown */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
            细分题型表现
          </h2>
          {tagStats.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onStartWeakTagsDrill(tagStats.slice(0, 3).map((t) => t.tag))
              }
              className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>强化前 3 弱项</span>
            </button>
          )}
        </div>

        {/* Interactive Filter Segmented Strip */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {(['weak', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6'] as FilterKey[]).map(
            (key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 h-8 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border transition-colors ${
                  filter === key
                    ? 'bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] border-transparent'
                    : 'bg-white dark:bg-[#0B0B0D] text-[#71717A] dark:text-[#A1A1AA] border-[#EAEAEA] dark:border-[#27272A]'
                }`}
              >
                {key === 'weak' ? '薄弱优先' : key}
              </button>
            )
          )}
        </div>

        <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] divide-y divide-[#EAEAEA] dark:divide-[#27272A]">
          {filteredTagStats.length === 0 ? (
            <div className="p-5 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
              该级别暂无作答记录
            </div>
          ) : (
            filteredTagStats.map((item) => {
              const accPct = Math.round(item.accuracy * 100);
              return (
                <div key={item.tag} className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                      <span className="font-num text-xs text-[#71717A] dark:text-[#A1A1AA] mr-1.5">
                        {item.level}
                      </span>
                      {item.label}
                    </div>
                    <div className="text-xs font-num tabular-nums text-[#52525B] dark:text-[#A1A1AA] shrink-0">
                      {accPct}% · {(item.avgMs / 1000).toFixed(1)}s · {item.total}题
                    </div>
                  </div>
                  <div className="w-full h-1 rounded-full bg-[#F4F4F5] dark:bg-[#1C1C20] overflow-hidden">
                    <div
                      className={`h-full ${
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
      </section>

      {/* Mistake Notebook */}
      {recentMistakes.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
            近期错题复盘 ({recentMistakes.length})
          </h2>
          <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] divide-y divide-[#EAEAEA] dark:divide-[#27272A]">
            {recentMistakes.map((m) => (
              <div
                key={m.id}
                className="px-4 py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                    {m.expression} ={' '}
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {m.correctAnswer}
                    </span>
                  </div>
                  <div className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5 truncate">
                    {TAG_CATALOG[m.primaryTag]?.label ?? m.primaryTag} · 误填{' '}
                    <span className="font-num tabular-nums text-rose-600 dark:text-rose-400">
                      {m.userInput || '跳过'}
                    </span>
                  </div>
                </div>
                <div className="text-xs font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] shrink-0">
                  {(m.durationMs / 1000).toFixed(1)}s
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

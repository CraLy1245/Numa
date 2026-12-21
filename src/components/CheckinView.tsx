import { useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Play,
  Sparkles,
  Target,
} from 'lucide-react';
import type { AIStagePlan, DailyCheckinRecord, SessionRecord } from '../types/numa';
import {
  buildMonthlyCalendar,
  computeCheckinSummary,
  type CheckinDaySummary,
} from '../engine/analytics';
import { playFeedbackTone } from '../engine/sound';
import { triggerHaptic } from '../engine/haptics';
import { PagedViewport } from './PagedViewport';

interface CheckinViewProps {
  sessions: SessionRecord[];
  checkins: Record<string, DailyCheckinRecord>;
  currentPlan: AIStagePlan;
  soundFeedback: boolean;
  onCheckInDay: (dateKey: string, note?: string) => void;
  onStartPlanDrill: () => void;
  onOpenPlanDiagnosis: () => void;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

const MODE_LABELS: Record<SessionRecord['mode'], string> = {
  placement: '摸底测试',
  plan: '阶段计划',
  level: '阶梯自由练',
  mistakes: '弱项特训',
  review: '错题消灭',
};

function formatDateHeading(dateKey: string, todayKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
  const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][
    dt.getDay()
  ];
  const base = `${m}月${d}日 · ${weekday}`;
  return dateKey === todayKey ? `${base}（今日）` : base;
}

export function CheckinView({
  sessions,
  checkins,
  currentPlan,
  soundFeedback,
  onCheckInDay,
  onStartPlanDrill,
  onOpenPlanDiagnosis,
}: CheckinViewProps) {
  const summary = useMemo(
    () =>
      computeCheckinSummary(
        sessions,
        checkins,
        currentPlan.daily_questions
      ),
    [sessions, checkins, currentPlan.daily_questions]
  );

  const [todayYear, todayMonth] = useMemo(() => {
    const [y, m] = summary.todayKey.split('-').map(Number);
    return [y, (m || 1) - 1];
  }, [summary.todayKey]);

  const [viewYear, setViewYear] = useState(todayYear);
  const [viewMonth, setViewMonth] = useState(todayMonth);
  const [selectedDateKey, setSelectedDateKey] = useState(summary.todayKey);
  const [noteDraft, setNoteDraft] = useState(summary.today.note ?? '');
  const [noteSavedToast, setNoteSavedToast] = useState(false);

  // Sync note input when today's stored note changes externally (e.g. import/reset)
  useEffect(() => {
    setNoteDraft(summary.today.note ?? '');
  }, [summary.today.note]);

  const calendarCells = useMemo(
    () =>
      buildMonthlyCalendar(
        viewYear,
        viewMonth,
        summary.dayMap,
        summary.todayKey,
        currentPlan.daily_questions
      ),
    [viewYear, viewMonth, summary.dayMap, summary.todayKey, currentPlan.daily_questions]
  );

  const monthlyStats = useMemo(() => {
    let checkedDays = 0;
    let totalQuestions = 0;
    for (const cell of calendarCells) {
      if (!cell.inCurrentMonth) continue;
      if (cell.summary.isCheckedIn) checkedDays += 1;
      totalQuestions += cell.summary.questions;
    }
    return { checkedDays, totalQuestions };
  }, [calendarCells]);

  const selectedDay: CheckinDaySummary =
    summary.dayMap[selectedDateKey] ?? {
      dateKey: selectedDateKey,
      sessions: [],
      sessionsCount: 0,
      questions: 0,
      correctCount: 0,
      accuracyPct: 0,
      avgMs: 0,
      dailyTarget: currentPlan.daily_questions,
      isGoalMet: false,
      isCheckedIn: false,
      status: 'none',
    };

  const todayPct = Math.min(
    100,
    Math.round(
      (summary.today.questions / Math.max(1, summary.today.dailyTarget)) * 100
    )
  );

  const isViewingCurrentMonth =
    viewYear === todayYear && viewMonth === todayMonth;

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (isViewingCurrentMonth) return;
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleJumpToday = () => {
    setViewYear(todayYear);
    setViewMonth(todayMonth);
    setSelectedDateKey(summary.todayKey);
  };

  const handleStampToday = () => {
    triggerHaptic('success');
    playFeedbackTone('correct', soundFeedback);
    onCheckInDay(summary.todayKey, noteDraft.trim() || undefined);
    setSelectedDateKey(summary.todayKey);
    setNoteSavedToast(true);
    window.setTimeout(() => setNoteSavedToast(false), 1800);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Fixed Header */}
      <header className="shrink-0 px-5 pt-safe pb-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
            每日打卡
          </h1>
          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5 font-num tabular-nums truncate">
            {summary.today.isCheckedIn
              ? `今日已打卡 · 当前连续 ${summary.currentStreak} 天`
              : `今日已完成 ${summary.today.questions}/${summary.today.dailyTarget} 题 · 坚持即复利`}
          </p>
        </div>

        <button
          type="button"
          onClick={onStartPlanDrill}
          className="numa-surface inline-flex items-center gap-1.5 px-3 h-8 rounded-xl text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] shrink-0 numa-press"
        >
          <Play className="w-3 h-3 fill-current text-[#2563EB] dark:text-[#60A5FA]" />
          <span>去练习</span>
        </button>
      </header>

      <PagedViewport
        activeIndex={0}
        pageCount={1}
        pageKey="checkin-main"
        contentClassName="px-5 pb-4 space-y-3.5"
      >
        {/* Today Check-in Hero Card */}
        <section className="numa-surface-hero rounded-2xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                <span>{formatDateHeading(summary.todayKey, summary.todayKey)}</span>
              </div>
              <h2 className="mt-1 text-base font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
                {summary.today.isGoalMet
                  ? '今日目标已达成，自动打卡成功'
                  : summary.today.isCheckedIn
                    ? '今日已完成打卡'
                    : summary.today.questions > 0
                      ? '今日练习进行中'
                      : '今日尚未开始口算训练'}
              </h2>
            </div>

            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                summary.today.isCheckedIn
                  ? 'bg-emerald-500/12 dark:bg-emerald-500/18 text-emerald-600 dark:text-emerald-400'
                  : 'bg-[#2563EB]/10 dark:bg-[#3B82F6]/15 text-[#2563EB] dark:text-[#60A5FA]'
              }`}
            >
              {summary.today.isCheckedIn ? (
                <CheckCircle2 className="w-5 h-5" />
              ) : (
                <CalendarCheck className="w-5 h-5" />
              )}
            </div>
          </div>

          {/* Progress Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#71717A] dark:text-[#A1A1AA]">
                今日题量目标
              </span>
              <span className="font-num tabular-nums font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                {summary.today.questions}/{summary.today.dailyTarget} 题
                <span className="text-[#71717A] dark:text-[#A1A1AA] font-normal ml-1.5">
                  ({todayPct}%)
                </span>
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-[#EFEFF2] dark:bg-[#1A1A20] overflow-hidden">
              <div
                className={`numa-progress-fill h-full rounded-full ${
                  summary.today.isGoalMet
                    ? 'bg-emerald-500'
                    : 'bg-[#2563EB] dark:bg-[#3B82F6]'
                }`}
                style={{ width: `${todayPct}%` }}
              />
            </div>
          </div>

          {/* 7-Day Rhythm Strip */}
          <div className="grid grid-cols-7 gap-1.5 pt-1">
            {summary.recent7Days.map((d) => {
              const dtParts = d.dateKey.split('-').map(Number);
              const dt = new Date(
                dtParts[0],
                (dtParts[1] || 1) - 1,
                dtParts[2] || 1,
                12,
                0,
                0,
                0
              );
              const wd = WEEKDAYS[(dt.getDay() + 6) % 7];
              const isToday = d.dateKey === summary.todayKey;
              return (
                <button
                  key={d.dateKey}
                  type="button"
                  onClick={() => {
                    setSelectedDateKey(d.dateKey);
                    setViewYear(dt.getFullYear());
                    setViewMonth(dt.getMonth());
                  }}
                  className="flex flex-col items-center gap-1 py-1 rounded-xl hover:bg-[#F4F4F6] dark:hover:bg-white/[0.04] transition-colors"
                >
                  <span className="text-[10px] text-[#71717A] dark:text-[#A1A1AA]">
                    {wd}
                  </span>
                  <span
                    className={`w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-num tabular-nums font-semibold transition-colors ${
                      d.status === 'goal_met'
                        ? 'bg-emerald-600 dark:bg-emerald-500 text-white'
                        : d.status === 'checked_in'
                          ? 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35'
                          : d.status === 'practiced'
                            ? 'bg-[#2563EB]/12 dark:bg-[#3B82F6]/20 text-[#2563EB] dark:text-[#60A5FA]'
                            : 'bg-[#F4F5F8] dark:bg-white/[0.04] text-[#A1A1AA] dark:text-[#71717A]'
                    } ${isToday ? 'ring-1.5 ring-[#2563EB] dark:ring-[#60A5FA] ring-offset-1 ring-offset-white dark:ring-offset-[#121216]' : ''}`}
                  >
                    {d.isCheckedIn ? (
                      <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                    ) : (
                      dtParts[2]
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Primary Action & Daily Reflection Note */}
          {!summary.today.isCheckedIn ? (
            <div className="space-y-2 pt-0.5">
              {summary.today.questions > 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleStampToday}
                    className="numa-btn-primary h-11 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>立即完成今日打卡</span>
                  </button>
                  <button
                    type="button"
                    onClick={onStartPlanDrill}
                    className="h-11 rounded-xl border border-[#E4E4E7] dark:border-white/[0.09] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] flex items-center justify-center gap-1.5 numa-press"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>冲刺今日目标</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onStartPlanDrill}
                  className="numa-btn-primary w-full h-11 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>开始今日训练并打卡</span>
                </button>
              )}
              {summary.today.questions === 0 && (
                <button
                  type="button"
                  onClick={handleStampToday}
                  className="w-full h-7 text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] transition-colors"
                >
                  线下已完成口算？点此手动记一次今日打卡
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2 pt-1 border-t border-[#EAEAEA]/80 dark:border-white/[0.06]">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={80}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="记录今日心算手感或易错提醒（可选）..."
                  aria-label="今日打卡备注"
                  className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-[#F4F5F8] dark:bg-white/[0.05] border border-[#E4E4E7]/80 dark:border-white/[0.08] text-xs text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#A1A1AA] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
                />
                <button
                  type="button"
                  onClick={handleStampToday}
                  className="px-3 h-9 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium shrink-0 numa-press"
                >
                  {noteSavedToast ? '已保存' : '保存'}
                </button>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                <span>
                  {summary.today.sessionsCount > 0
                    ? `今日已练 ${summary.today.sessionsCount} 组 · 正确率 ${summary.today.accuracyPct}%`
                    : '今日已手动打卡，可随时加练一组'}
                </span>
                <button
                  type="button"
                  onClick={onOpenPlanDiagnosis}
                  className="inline-flex items-center gap-1 font-medium text-[#2563EB] dark:text-[#60A5FA] hover:opacity-80"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>去累计分析</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* 3-Metric Streak Summary Strip */}
        <section className="numa-surface grid grid-cols-3 rounded-2xl divide-x divide-[#EAEAEA]/80 dark:divide-white/[0.06]">
          <div className="p-3.5">
            <div className="flex items-center gap-1 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
              <Flame className="w-3 h-3 text-amber-500" />
              <span>当前连续</span>
            </div>
            <div className="mt-1 text-xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
              {summary.currentStreak}
              <span className="text-xs font-normal text-[#71717A] dark:text-[#A1A1AA] ml-0.5">
                天
              </span>
            </div>
          </div>
          <div className="p-3.5">
            <div className="flex items-center gap-1 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
              <Target className="w-3 h-3 text-[#2563EB] dark:text-[#60A5FA]" />
              <span>最长连胜</span>
            </div>
            <div className="mt-1 text-xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
              {summary.longestStreak}
              <span className="text-xs font-normal text-[#71717A] dark:text-[#A1A1AA] ml-0.5">
                天
              </span>
            </div>
          </div>
          <div className="p-3.5">
            <div className="flex items-center gap-1 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
              <CalendarCheck className="w-3 h-3 text-emerald-500" />
              <span>累计打卡</span>
            </div>
            <div className="mt-1 text-xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
              {summary.totalCheckinDays}
              <span className="text-xs font-normal text-[#71717A] dark:text-[#A1A1AA] ml-0.5">
                天
              </span>
            </div>
          </div>
        </section>

        {/* Monthly Check-in Calendar */}
        <section className="numa-surface rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA] font-num tabular-nums">
                {viewYear} 年 {viewMonth + 1} 月
              </h3>
              <p className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                本月打卡 {monthlyStats.checkedDays} 天 · 累计 {monthlyStats.totalQuestions} 题
              </p>
            </div>

            <div className="flex items-center gap-1">
              {!isViewingCurrentMonth && (
                <button
                  type="button"
                  onClick={handleJumpToday}
                  className="px-2 h-8 rounded-lg text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#F4F4F6] dark:hover:bg-white/[0.06]"
                >
                  本月
                </button>
              )}
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="上一个月"
                className="w-8 h-8 rounded-lg border border-[#EAEAEA] dark:border-white/[0.08] flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] numa-press"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleNextMonth}
                disabled={isViewingCurrentMonth}
                aria-label="下一个月"
                className="w-8 h-8 rounded-lg border border-[#EAEAEA] dark:border-white/[0.08] flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] disabled:opacity-35 numa-press"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Weekday Row */}
          <div className="grid grid-cols-7 text-center text-[11px] font-medium text-[#71717A] dark:text-[#71717A]">
            {WEEKDAYS.map((wd) => (
              <div key={wd} className="py-1">
                {wd}
              </div>
            ))}
          </div>

          {/* Day Cells */}
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell) => {
              const isSelected = cell.dateKey === selectedDateKey;
              const st = cell.summary.status;
              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  disabled={!cell.inCurrentMonth}
                  onClick={() => setSelectedDateKey(cell.dateKey)}
                  aria-label={`${cell.dateKey}，${cell.summary.questions} 题`}
                  aria-pressed={isSelected}
                  className={`relative h-10 rounded-xl flex flex-col items-center justify-center font-num tabular-nums transition-all ${
                    !cell.inCurrentMonth
                      ? 'opacity-20 pointer-events-none text-[#71717A]'
                      : isSelected
                        ? 'bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] font-semibold'
                        : st === 'goal_met'
                          ? 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-semibold'
                          : st === 'checked_in'
                            ? 'bg-emerald-500/10 dark:bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-medium'
                            : st === 'practiced'
                              ? 'bg-[#2563EB]/10 dark:bg-[#3B82F6]/15 text-[#2563EB] dark:text-[#60A5FA] font-medium'
                              : cell.isFuture
                                ? 'text-[#A1A1AA] dark:text-[#52525B]'
                                : 'text-[#09090B] dark:text-[#E4E4E7] hover:bg-[#F4F4F6] dark:hover:bg-white/[0.05]'
                  } ${
                    cell.isToday && !isSelected
                      ? 'ring-1.5 ring-inset ring-[#2563EB] dark:ring-[#60A5FA]'
                      : ''
                  }`}
                >
                  <span className="text-xs leading-none">{cell.dayNumber}</span>
                  {cell.inCurrentMonth && st !== 'none' && (
                    <span
                      aria-hidden="true"
                      className={`mt-1 w-1 h-1 rounded-full ${
                        isSelected
                          ? 'bg-emerald-400 dark:bg-emerald-600'
                          : st === 'goal_met' || st === 'checked_in'
                            ? 'bg-emerald-500'
                            : 'bg-[#2563EB] dark:bg-[#60A5FA]'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Compact Legend */}
          <div className="pt-2 border-t border-[#EAEAEA]/80 dark:border-white/[0.06] flex items-center justify-between text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                已打卡 / 达标
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#2563EB] dark:bg-[#60A5FA]" />
                已练习
              </span>
            </div>
            <span className="font-num tabular-nums">点击日期查看详情</span>
          </div>
        </section>

        {/* Selected Day Detail Card */}
        <section className="numa-surface rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
              {formatDateHeading(selectedDay.dateKey, summary.todayKey)}
            </div>
            <span
              className={`text-[11px] font-medium ${
                selectedDay.isCheckedIn
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : selectedDay.questions > 0
                    ? 'text-[#2563EB] dark:text-[#60A5FA]'
                    : 'text-[#71717A] dark:text-[#A1A1AA]'
              }`}
            >
              {selectedDay.isGoalMet
                ? '目标达成'
                : selectedDay.isCheckedIn
                  ? '已打卡'
                  : selectedDay.questions > 0
                    ? '进行中'
                    : '未打卡'}
            </span>
          </div>

          {selectedDay.note && (
            <div className="px-3 py-2 rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] text-xs text-[#3F3F46] dark:text-[#D4D4D8] leading-relaxed">
              备注：{selectedDay.note}
            </div>
          )}

          {selectedDay.sessions.length > 0 ? (
            <>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] px-2.5 py-2">
                  <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    完成题量
                  </div>
                  <div className="mt-0.5 text-sm font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                    {selectedDay.questions} 题
                  </div>
                </div>
                <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] px-2.5 py-2">
                  <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    当日正确率
                  </div>
                  <div className="mt-0.5 text-sm font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                    {selectedDay.accuracyPct}%
                  </div>
                </div>
                <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] px-2.5 py-2">
                  <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    单题均耗
                  </div>
                  <div className="mt-0.5 text-sm font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                    {(selectedDay.avgMs / 1000).toFixed(2)}s
                  </div>
                </div>
              </div>

              <div className="divide-y divide-[#EAEAEA] dark:divide-white/[0.06]">
                {selectedDay.sessions.map((s) => (
                  <div
                    key={s.id}
                    className="py-2.5 first:pt-1 last:pb-0 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                        {s.stageName}
                      </div>
                      <div className="mt-0.5 text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] flex items-center gap-1.5">
                        <span>{MODE_LABELS[s.mode] ?? '练习'}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-0.5">
                          <Clock className="w-3 h-3" />
                          {new Date(s.finishedAt || s.startedAt).toLocaleTimeString(
                            'zh-CN',
                            { hour: '2-digit', minute: '2-digit' }
                          )}
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-num tabular-nums">
                      <div className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                        {Math.round(s.accuracy * 100)}% · {s.totalQuestions}题
                      </div>
                      <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                        {(s.avgMs / 1000).toFixed(2)}s/题
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="py-4 text-center space-y-1.5">
              <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                {selectedDay.isCheckedIn
                  ? '当日已手动打卡，暂无线上刷题记录。'
                  : selectedDay.dateKey === summary.todayKey
                    ? '今日还没有训练记录，花 2 分钟完成一组即可点亮今日打卡。'
                    : '该日期暂无练习记录。'}
              </p>
            </div>
          )}
        </section>
      </PagedViewport>
    </div>
  );
}

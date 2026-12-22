import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Play,
  Sparkles,
} from 'lucide-react';
import type { AIStagePlan, DailyCheckinRecord, SessionRecord } from '../types/numa';
import {
  buildMonthlyCalendar,
  computeCheckinSummary,
  type CheckinDaySummary,
} from '../engine/analytics';
import { playFeedbackTone } from '../engine/sound';
import { triggerHaptic } from '../engine/haptics';
import {
  BADGE_TIERS,
  BadgeEmblem,
  BadgeWallSheet,
  getBadgeTier,
  type BadgeTier,
} from './BadgeEmblem';
import { ListPager, usePagination } from './ListPager';
import { PagedViewport } from './PagedViewport';

interface CheckinViewProps {
  sessions: SessionRecord[];
  checkins: Record<string, DailyCheckinRecord>;
  currentPlan: AIStagePlan;
  soundFeedback: boolean;
  isActive?: boolean;
  storageReady?: boolean;
  onCheckInDay: (dateKey: string, note?: string) => void;
  onStartPlanDrill: () => void;
  onOpenPlanDiagnosis: () => void;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

const MODE_LABELS: Record<SessionRecord['mode'], string> = {
  placement: '摸底',
  plan: '计划',
  level: '自由练',
  mistakes: '弱项',
  review: '消灭',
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
  isActive = true,
  storageReady = true,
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
  const [badgeSheetOpen, setBadgeSheetOpen] = useState(false);
  const [celebrateKey, setCelebrateKey] = useState(0);
  const [toastTier, setToastTier] = useState<BadgeTier | null>(null);

  const prevTotalDaysRef = useRef<number | null>(null);
  const pendingUnlockTierRef = useRef<BadgeTier | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastFeedbackMsRef = useRef(0);

  const currentBadge = useMemo(
    () => getBadgeTier(summary.totalCheckinDays),
    [summary.totalCheckinDays]
  );

  // Guard upgrade celebration against cold-start IDB hydration and bulk imports
  useEffect(() => {
    const totalDays = summary.totalCheckinDays;
    if (!storageReady) {
      prevTotalDaysRef.current = totalDays;
      pendingUnlockTierRef.current = null;
      return;
    }

    if (prevTotalDaysRef.current === null) {
      prevTotalDaysRef.current = totalDays;
      return;
    }

    const prevDays = prevTotalDaysRef.current;
    if (totalDays !== prevDays) {
      const delta = totalDays - prevDays;
      const prevTier = getBadgeTier(prevDays);
      const nextTier = getBadgeTier(totalDays);
      prevTotalDaysRef.current = totalDays;
      if (delta === 1 && nextTier && nextTier.lv > (prevTier?.lv ?? 0)) {
        pendingUnlockTierRef.current = nextTier;
      }
    }

    if (isActive && pendingUnlockTierRef.current) {
      const unlocked = pendingUnlockTierRef.current;
      pendingUnlockTierRef.current = null;
      setCelebrateKey((k) => k + 1);
      setToastTier(unlocked);
      const now = Date.now();
      if (now - lastFeedbackMsRef.current > 350) {
        triggerHaptic('success');
        playFeedbackTone('correct', soundFeedback);
        lastFeedbackMsRef.current = now;
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToastTier(null);
        toastTimerRef.current = null;
      }, 3200);
    }
  }, [summary.totalCheckinDays, storageReady, isActive, soundFeedback]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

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

  const sessionPager = usePagination(selectedDay.sessions, 2, selectedDateKey);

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
    lastFeedbackMsRef.current = Date.now();
    triggerHaptic('success');
    playFeedbackTone('correct', soundFeedback);
    onCheckInDay(summary.todayKey, noteDraft.trim() || undefined);
    setSelectedDateKey(summary.todayKey);
    setNoteSavedToast(true);
    window.setTimeout(() => setNoteSavedToast(false), 1800);
  };

  const displayBadge = currentBadge ?? BADGE_TIERS[0];

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Compact Header with clickable mini badge & inline streak summary */}
      <header className="shrink-0 numa-px pt-safe pb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setBadgeSheetOpen(true)}
            aria-label={
              currentBadge
                ? `查看打卡徽章，当前 Lv.${currentBadge.lv} ${currentBadge.name}`
                : '查看打卡徽章，尚未解锁'
            }
            className="shrink-0 -ml-1 rounded-full numa-press focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] dark:focus-visible:ring-[#60A5FA]"
          >
            <div
              key={celebrateKey}
              className={celebrateKey > 0 ? 'numa-badge-pop' : undefined}
            >
              <BadgeEmblem
                tier={displayBadge}
                size={44}
                locked={!currentBadge}
                ribbon={false}
                fx={Boolean(currentBadge)}
              />
            </div>
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h1 className="text-lg font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA] leading-tight shrink-0">
                每日打卡
              </h1>
              <button
                type="button"
                onClick={() => setBadgeSheetOpen(true)}
                className="shrink-0 px-1.5 py-0.5 rounded-md bg-[#F4F4F6] dark:bg-white/[0.06] text-[10px] font-semibold leading-none numa-press truncate"
                style={{
                  color: currentBadge
                    ? currentBadge.holo
                      ? '#B794F6'
                      : currentBadge.ribbon[0]
                    : '#71717A',
                }}
              >
                {currentBadge ? `Lv.${currentBadge.lv} ${currentBadge.name}` : '待点亮'}
              </button>
            </div>
            <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-0.5 font-num tabular-nums truncate flex items-center gap-1">
              <Flame className="w-3 h-3 text-amber-500 shrink-0" />
              <span>
                连续 {summary.currentStreak} 天 · 最长 {summary.longestStreak} · 累计 {summary.totalCheckinDays}
              </span>
            </p>
          </div>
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
        contentClassName="numa-vp-content"
      >
        {/* Compact Today Check-in Card (7-day strip removed to eliminate duplication with calendar) */}
        <section className="shrink-0 numa-surface-hero rounded-2xl numa-card-pad-sm space-y-2.5">
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0 flex items-center gap-2">
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                  summary.today.isCheckedIn
                    ? 'bg-emerald-500/12 dark:bg-emerald-500/18 text-emerald-600 dark:text-emerald-400'
                    : 'bg-[#2563EB]/10 dark:bg-[#3B82F6]/15 text-[#2563EB] dark:text-[#60A5FA]'
                }`}
              >
                {summary.today.isCheckedIn ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <CalendarCheck className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA] truncate">
                  {summary.today.isGoalMet
                    ? '今日目标已达成'
                    : summary.today.isCheckedIn
                      ? '今日已完成打卡'
                      : summary.today.questions > 0
                        ? '今日练习进行中'
                        : '今日尚未开始训练'}
                </h2>
                <div className="text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] truncate">
                  {formatDateHeading(summary.todayKey, summary.todayKey)}
                </div>
              </div>
            </div>

            <div className="text-right shrink-0 font-num tabular-nums">
              <div className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                {summary.today.questions}/{summary.today.dailyTarget} 题
              </div>
              <div className="text-[10.5px] text-[#71717A] dark:text-[#A1A1AA]">
                {todayPct}% 完成
              </div>
            </div>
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

          {/* Primary Action & Daily Reflection Note */}
          {!summary.today.isCheckedIn ? (
            <div className="space-y-1.5">
              {summary.today.questions > 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleStampToday}
                    className="numa-btn-primary numa-btn-h-sm rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>完成今日打卡</span>
                  </button>
                  <button
                    type="button"
                    onClick={onStartPlanDrill}
                    className="numa-btn-h-sm rounded-xl border border-[#E4E4E7] dark:border-white/[0.09] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] flex items-center justify-center gap-1.5 numa-press"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>冲刺目标</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onStartPlanDrill}
                    className="numa-btn-primary flex-1 numa-btn-h-sm rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium flex items-center justify-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>开始训练并打卡</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleStampToday}
                    className="px-3 numa-btn-h-sm rounded-xl border border-[#E4E4E7] dark:border-white/[0.09] text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] shrink-0 numa-press"
                  >
                    手动打卡
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={80}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="今日手感或易错提醒（可选）..."
                  aria-label="今日打卡备注"
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-xl bg-[#F4F5F8] dark:bg-white/[0.05] border border-[#E4E4E7]/80 dark:border-white/[0.08] text-xs text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#A1A1AA] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
                />
                <button
                  type="button"
                  onClick={handleStampToday}
                  className="px-3 h-8 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-[11px] font-medium shrink-0 numa-press"
                >
                  {noteSavedToast ? '已保存' : '保存'}
                </button>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                <span className="truncate font-num tabular-nums">
                  {summary.today.sessionsCount > 0
                    ? `已练 ${summary.today.sessionsCount} 组 · 正确率 ${summary.today.accuracyPct}%`
                    : '今日已手动打卡，可随时加练'}
                </span>
                <button
                  type="button"
                  onClick={onOpenPlanDiagnosis}
                  className="inline-flex items-center gap-1 font-medium text-[#2563EB] dark:text-[#60A5FA] hover:opacity-80 shrink-0 ml-2"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>去分析</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Combined Monthly Calendar + Selected Day Detail Card */}
        <section className="flex-1 min-h-0 flex flex-col numa-surface rounded-2xl numa-card-pad-sm space-y-2">
          {/* Month Header + inline Legend */}
          <div className="shrink-0 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA] font-num tabular-nums whitespace-nowrap">
                  {viewYear} 年 {viewMonth + 1} 月
                </h3>
                <div className="flex items-center gap-2 text-[10px] text-[#71717A] dark:text-[#A1A1AA]">
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    打卡
                  </span>
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] dark:bg-[#60A5FA]" />
                    练习
                  </span>
                </div>
              </div>
              <p className="text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                本月打卡 {monthlyStats.checkedDays} 天 · 累计 {monthlyStats.totalQuestions} 题
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {!isViewingCurrentMonth && (
                <button
                  type="button"
                  onClick={handleJumpToday}
                  className="px-2 h-7 rounded-lg text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#F4F4F6] dark:hover:bg-white/[0.06]"
                >
                  本月
                </button>
              )}
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="上一个月"
                className="w-7 h-7 rounded-lg border border-[#EAEAEA] dark:border-white/[0.08] flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] numa-press"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleNextMonth}
                disabled={isViewingCurrentMonth}
                aria-label="下一个月"
                className="w-7 h-7 rounded-lg border border-[#EAEAEA] dark:border-white/[0.08] flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] disabled:opacity-35 numa-press"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Weekday Row */}
          <div className="shrink-0 grid grid-cols-7 text-center text-[10.5px] font-medium text-[#71717A] dark:text-[#71717A]">
            {WEEKDAYS.map((wd) => (
              <div key={wd} className="leading-none py-0.5">
                {wd}
              </div>
            ))}
          </div>

          {/* Day Cells */}
          <div className="shrink-0 grid grid-cols-7 gap-1">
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
                  className={`relative numa-cal-cell rounded-lg flex flex-col items-center justify-center font-num tabular-nums transition-all ${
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
                  <span className="text-[11.5px] leading-none">{cell.dayNumber}</span>
                  {cell.inCurrentMonth && st !== 'none' && (
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 w-1 h-1 rounded-full ${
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

          {/* Embedded Selected Day Detail Panel */}
          <div className="flex-1 min-h-0 flex flex-col pt-2 border-t border-[#EAEAEA]/80 dark:border-white/[0.06] space-y-1.5">
            <div className="shrink-0 flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                  {formatDateHeading(selectedDay.dateKey, summary.todayKey)}
                </span>
                <span
                  className={`font-medium shrink-0 ${
                    selectedDay.isCheckedIn
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : selectedDay.questions > 0
                        ? 'text-[#2563EB] dark:text-[#60A5FA]'
                        : 'text-[#71717A] dark:text-[#A1A1AA]'
                  }`}
                >
                  {selectedDay.isGoalMet
                    ? '· 达标'
                    : selectedDay.isCheckedIn
                      ? '· 已打卡'
                      : selectedDay.questions > 0
                        ? '· 进行中'
                        : '· 未打卡'}
                </span>
              </div>

              {selectedDay.sessions.length > 0 && (
                <span className="font-num tabular-nums text-[#52525B] dark:text-[#A1A1AA] shrink-0">
                  {selectedDay.questions}题 · {selectedDay.accuracyPct}% · {(selectedDay.avgMs / 1000).toFixed(1)}s
                </span>
              )}
            </div>

            {selectedDay.note && (
              <div className="shrink-0 px-2.5 py-1 rounded-lg bg-[#F4F5F8] dark:bg-white/[0.04] text-[11px] text-[#3F3F46] dark:text-[#D4D4D8] truncate">
                备注：{selectedDay.note}
              </div>
            )}

            {selectedDay.sessions.length > 0 ? (
              <div className="flex-1 min-h-0 flex flex-col justify-between overflow-y-auto numa-scroll">
                <div className="divide-y divide-[#EAEAEA] dark:divide-white/[0.06]">
                  {sessionPager.pageItems.map((s) => (
                    <div
                      key={s.id}
                      className="py-1.5 first:pt-0.5 last:pb-0 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-[#F4F4F6] dark:bg-white/[0.06] text-[9.5px] font-medium text-[#52525B] dark:text-[#A1A1AA] shrink-0">
                          {MODE_LABELS[s.mode] ?? '练习'}
                        </span>
                        <span className="text-[11.5px] font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                          {s.stageName}
                        </span>
                        <span className="numa-hide-short text-[10px] font-num tabular-nums text-[#A1A1AA] inline-flex items-center gap-0.5 shrink-0">
                          <Clock className="w-2.5 h-2.5" />
                          {new Date(s.finishedAt || s.startedAt).toLocaleTimeString(
                            'zh-CN',
                            { hour: '2-digit', minute: '2-digit' }
                          )}
                        </span>
                      </div>
                      <div className="text-right shrink-0 font-num tabular-nums text-[11px]">
                        <span className="font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                          {Math.round(s.accuracy * 100)}%
                        </span>
                        <span className="text-[#71717A] dark:text-[#A1A1AA] ml-1">
                          {s.totalQuestions}题 · {(s.avgMs / 1000).toFixed(1)}s
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <ListPager
                  compact
                  page={sessionPager.page}
                  totalPages={sessionPager.totalPages}
                  onChange={sessionPager.setPage}
                />
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center py-2 text-center">
                <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  {selectedDay.isCheckedIn
                    ? '当日已手动打卡，暂无线上刷题记录。'
                    : selectedDay.dateKey === summary.todayKey
                      ? '完成一组训练即可点亮今日打卡。'
                      : '该日期暂无练习记录。'}
                </p>
              </div>
            )}
          </div>
        </section>
      </PagedViewport>

      <BadgeWallSheet
        open={badgeSheetOpen}
        totalCheckinDays={summary.totalCheckinDays}
        celebrateKey={celebrateKey}
        onClose={() => setBadgeSheetOpen(false)}
      />

      {toastTier &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-x-0 top-0 z-50 flex justify-center px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pointer-events-none">
            <button
              type="button"
              onClick={() => {
                setToastTier(null);
                setBadgeSheetOpen(true);
              }}
              className="pointer-events-auto numa-badge-toast w-full max-w-sm rounded-2xl bg-white dark:bg-[#141418] border border-[#E4E4E7] dark:border-white/[0.12] px-3 py-2.5 shadow-2xl flex items-center gap-2.5 text-left numa-press"
            >
              <div className="shrink-0">
                <BadgeEmblem tier={toastTier} size={42} ribbon={false} fx />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  解锁新徽章
                </div>
                <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                  Lv.{toastTier.lv}「{toastTier.name}」· {toastTier.metal}徽章 · 累计 {toastTier.days} 天
                </div>
              </div>
              <span className="shrink-0 text-[10.5px] font-medium text-[#2563EB] dark:text-[#60A5FA]">
                查看
              </span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
}

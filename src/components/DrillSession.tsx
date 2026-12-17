import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, X, Sparkles, RotateCcw, ArrowRight, AlertCircle } from 'lucide-react';
import type {
  ActiveDrillDraft,
  AttemptRecord,
  Question,
  SessionMode,
  SessionRecord,
} from '../types/numa';
import { isAnswerExactMatch } from '../engine/mathEngine';
import { TAG_CATALOG } from '../engine/tagCatalog';
import { playFeedbackTone } from '../engine/sound';
import { triggerHaptic } from '../engine/haptics';
import { NumericKeypad } from './NumericKeypad';

export interface ActiveDrillConfig {
  mode: SessionMode;
  stageName: string;
  questions: Question[];
  initialIndex?: number;
  initialRecords?: AttemptRecord[];
  initialStartedAt?: number;
}

interface DrillSessionProps {
  config: ActiveDrillConfig;
  autoJudge: boolean;
  soundFeedback: boolean;
  onToggleAutoJudge: () => void;
  onComplete: (session: SessionRecord) => void;
  onExit: () => void;
  onRestart: () => void;
  onGoToPlanDiagnosis: () => void;
  onDraftChange?: (draft: ActiveDrillDraft | null) => void;
}

type FeedbackState = 'idle' | 'correct' | 'wrong';

export function DrillSession({
  config,
  autoJudge,
  soundFeedback,
  onToggleAutoJudge,
  onComplete,
  onExit,
  onRestart,
  onGoToPlanDiagnosis,
  onDraftChange,
}: DrillSessionProps) {
  const [index, setIndex] = useState(() => config.initialIndex ?? 0);
  const [input, setInput] = useState('');
  const [feedback, setFeedback] = useState<FeedbackState>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [records, setRecords] = useState<AttemptRecord[]>(
    () => config.initialRecords ?? []
  );
  const [finishedSession, setFinishedSession] = useState<SessionRecord | null>(
    null
  );

  const sessionIdRef = useRef(`sess_${Date.now().toString(36)}`);
  const sessionStartRef = useRef(config.initialStartedAt ?? Date.now());
  const questionStartRef = useRef(performance.now());
  const hiddenAtRef = useRef<number | null>(null);
  const lockedRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const currentQuestion = config.questions[index];
  const total = config.questions.length;

  // Reset or restore state when config changes (e.g. restart or draft hydration)
  useEffect(() => {
    setIndex(config.initialIndex ?? 0);
    setInput('');
    setFeedback('idle');
    setElapsedMs(0);
    setRecords(config.initialRecords ?? []);
    setFinishedSession(null);
    sessionIdRef.current = `sess_${Date.now().toString(36)}`;
    sessionStartRef.current = config.initialStartedAt ?? Date.now();
    questionStartRef.current = performance.now();
    hiddenAtRef.current = null;
    lockedRef.current = false;
  }, [config]);

  // Persist in-progress drill draft so OS background termination can recover
  useEffect(() => {
    if (!onDraftChange) return;
    if (finishedSession) {
      onDraftChange(null);
      return;
    }
    if (config.questions.length === 0 || index >= config.questions.length) {
      return;
    }
    onDraftChange({
      mode: config.mode,
      stageName: config.stageName,
      questions: config.questions,
      index,
      records,
      startedAt: sessionStartRef.current,
      savedAt: Date.now(),
    });
  }, [config, finishedSession, index, onDraftChange, records]);

  // Live per-question timer with visibilitychange pause
  useEffect(() => {
    if (finishedSession) return;
    questionStartRef.current = performance.now();
    hiddenAtRef.current =
      typeof document !== 'undefined' && document.hidden
        ? performance.now()
        : null;
    setElapsedMs(0);

    const onVisibilityChange = () => {
      if (document.hidden) {
        hiddenAtRef.current = performance.now();
      } else if (hiddenAtRef.current !== null) {
        const pausedMs = Math.max(0, performance.now() - hiddenAtRef.current);
        questionStartRef.current += pausedMs;
        hiddenAtRef.current = null;
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    const interval = window.setInterval(() => {
      if (!lockedRef.current && (typeof document === 'undefined' || !document.hidden)) {
        setElapsedMs(
          Math.max(0, Math.round(performance.now() - questionStartRef.current))
        );
      }
    }, 50);

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      window.clearInterval(interval);
    };
  }, [index, finishedSession]);

  // Clear transition timeout on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const commitAttempt = useCallback(
    (submittedInput: string, isCorrect: boolean) => {
      if (lockedRef.current || !currentQuestion) return;
      lockedRef.current = true;

      const effectiveNow = hiddenAtRef.current ?? performance.now();
      const durationMs = Math.max(
        120,
        Math.round(effectiveNow - questionStartRef.current)
      );

      const attempt: AttemptRecord = {
        id: `att_${Date.now().toString(36)}_${index}`,
        sessionId: sessionIdRef.current,
        timestamp: Date.now(),
        expression: currentQuestion.expression,
        userInput: submittedInput,
        correctAnswer: currentQuestion.answer,
        isCorrect,
        durationMs,
        level: currentQuestion.level,
        primaryTag: currentQuestion.primaryTag,
        tags: currentQuestion.tags,
      };

      const nextRecords = [...records, attempt];
      setRecords(nextRecords);
      setFeedback(isCorrect ? 'correct' : 'wrong');
      playFeedbackTone(isCorrect ? 'correct' : 'wrong', soundFeedback);
      triggerHaptic(isCorrect ? 'success' : 'error');

      const delay = isCorrect ? 180 : 680;
      timerRef.current = window.setTimeout(() => {
        if (index + 1 >= total) {
          const correctCount = nextRecords.filter((r) => r.isCorrect).length;
          const sumMs = nextRecords.reduce((s, r) => s + r.durationMs, 0);
          const completed: SessionRecord = {
            id: sessionIdRef.current,
            mode: config.mode,
            stageName: config.stageName,
            startedAt: sessionStartRef.current,
            finishedAt: Date.now(),
            totalQuestions: total,
            correctCount,
            accuracy: total > 0 ? correctCount / total : 0,
            avgMs: total > 0 ? Math.round(sumMs / total) : 0,
            records: nextRecords,
          };
          onDraftChange?.(null);
          setFinishedSession(completed);
          onComplete(completed);
        } else {
          setIndex((prev) => prev + 1);
          setInput('');
          setFeedback('idle');
          lockedRef.current = false;
        }
      }, delay);
    },
    [
      config.mode,
      config.stageName,
      currentQuestion,
      index,
      onComplete,
      onDraftChange,
      records,
      soundFeedback,
      total,
    ]
  );

  const handleDigit = useCallback(
    (digit: string) => {
      if (lockedRef.current || !currentQuestion) return;
      if (input.length >= 10) return;

      const next = input === '0' ? digit : `${input}${digit}`;
      setInput(next);
      playFeedbackTone('tap', soundFeedback);
      triggerHaptic('light');

      if (autoJudge && isAnswerExactMatch(next, currentQuestion.answer, 'auto')) {
        commitAttempt(next, true);
      }
    },
    [autoJudge, commitAttempt, currentQuestion, input, soundFeedback]
  );

  const handleDecimal = useCallback(() => {
    if (lockedRef.current || !currentQuestion) return;
    if (input.includes('.')) return;
    if (input.length >= 9) return;
    const next = input === '' ? '0.' : `${input}.`;
    setInput(next);
    playFeedbackTone('tap', soundFeedback);
    triggerHaptic('light');
  }, [currentQuestion, input, soundFeedback]);

  const handleBackspace = useCallback(() => {
    if (lockedRef.current) return;
    if (!input) return;
    setInput((prev) => prev.slice(0, -1));
    playFeedbackTone('tap', soundFeedback);
    triggerHaptic('light');
  }, [input, soundFeedback]);

  const handleClear = useCallback(() => {
    if (lockedRef.current) return;
    setInput('');
    playFeedbackTone('tap', soundFeedback);
    triggerHaptic('light');
  }, [soundFeedback]);

  const handleConfirm = useCallback(() => {
    if (lockedRef.current || !currentQuestion) return;
    const isCorrect = isAnswerExactMatch(input, currentQuestion.answer, 'manual');
    commitAttempt(input, isCorrect);
  }, [commitAttempt, currentQuestion, input]);

  // Support physical desktop keyboard seamlessly while mobile stays 100% custom keypad
  useEffect(() => {
    if (finishedSession) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === '.') {
        e.preventDefault();
        handleDecimal();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClear();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleConfirm();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    finishedSession,
    handleBackspace,
    handleClear,
    handleConfirm,
    handleDecimal,
    handleDigit,
  ]);

  // ────────── Session Summary Screen ──────────
  if (finishedSession) {
    const accuracyPct = Math.round(finishedSession.accuracy * 100);
    const avgSec = (finishedSession.avgMs / 1000).toFixed(2);
    const mistakes = finishedSession.records.filter((r) => !r.isCorrect);

    return (
      <div className="flex flex-col min-h-dvh bg-[#FAFAFA] dark:bg-[#000000] numa-view-in">
        <header className="pt-safe-bar border-b border-[#EAEAEA] dark:border-[#27272A]">
          <div className="flex items-center justify-between px-5 h-14">
            <span className="text-sm font-medium text-[#71717A] dark:text-[#A1A1AA]">
              训练结算
            </span>
            <button
              type="button"
              onClick={onExit}
              className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-[#71717A] hover:text-[#09090B] dark:hover:text-[#FAFAFA] transition-colors"
              aria-label="返回训练主页"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-5 py-6 space-y-5">
          <div>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {finishedSession.stageName}
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
              {accuracyPct >= 90
                ? '节奏稳健，表现出色'
                : accuracyPct >= 75
                  ? '完成本组训练，继续提速'
                  : '已定位薄弱点，建议针对复盘'}
            </h1>
          </div>

          {/* 3-Metric Summary */}
          <div className="grid grid-cols-3 border border-[#EAEAEA] dark:border-[#27272A] rounded-2xl bg-white dark:bg-[#0B0B0D] divide-x divide-[#EAEAEA] dark:divide-[#27272A]">
            <div className="p-4">
              <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">正确率</div>
              <div className="mt-1.5 text-2xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                {accuracyPct}%
              </div>
              <div className="mt-0.5 text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                {finishedSession.correctCount}/{finishedSession.totalQuestions}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">单题均耗</div>
              <div className="mt-1.5 text-2xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                {avgSec}s
              </div>
              <div className="mt-0.5 text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                {finishedSession.avgMs} ms
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">错题数</div>
              <div
                className={`mt-1.5 text-2xl font-semibold font-num tabular-nums ${
                  mistakes.length === 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {mistakes.length}
              </div>
              <div className="mt-0.5 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                {mistakes.length === 0 ? '全对通关' : '已记入错题'}
              </div>
            </div>
          </div>

          {config.mode === 'review' && (
            <div className="p-4 rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D]">
              <div className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                已成功消灭{' '}
                <span className="font-num tabular-nums text-emerald-600 dark:text-emerald-400">
                  {finishedSession.correctCount}
                </span>{' '}
                道错题与卡顿题
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                答对的题目已自动移出待消灭列表，剩余未过关题仍保留在复刷队列中供继续攻克。
              </p>
            </div>
          )}

          {config.mode === 'placement' && (
            <div className="p-4 rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D]">
              <div className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                首次摸底已完成
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                本地引擎已根据你的 L1–L6 答题数据生成初始强化计划，你也可以立即让 AI 教练做深度薄弱点诊断。
              </p>
            </div>
          )}

          {/* Mistakes Review */}
          {mistakes.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                本组错题明细 ({mistakes.length})
              </h2>
              <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] divide-y divide-[#EAEAEA] dark:divide-[#27272A]">
                {mistakes.map((m) => (
                  <div
                    key={m.id}
                    className="px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-base font-medium font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                        {m.expression} ={' '}
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          {m.correctAnswer}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA] truncate">
                        {TAG_CATALOG[m.primaryTag]?.label ?? m.primaryTag} · 你的作答：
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
        </main>

        <footer className="px-5 pt-3 pb-safe border-t border-[#EAEAEA] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#000000] space-y-2.5">
          <button
            type="button"
            onClick={onGoToPlanDiagnosis}
            className="w-full h-12 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2 numa-press"
          >
            <Sparkles className="w-4 h-4" />
            <span>前往 AI 诊断与阶段计划</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onRestart}
              className="h-11 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] flex items-center justify-center gap-1.5 hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] numa-press"
            >
              <RotateCcw className="w-4 h-4" />
              <span>再来一组</span>
            </button>
            <button
              type="button"
              onClick={onExit}
              className="h-11 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] text-sm font-medium text-[#71717A] dark:text-[#A1A1AA] flex items-center justify-center hover:text-[#09090B] dark:hover:text-[#FAFAFA] numa-press"
            >
              返回训练
            </button>
          </div>
        </footer>
      </div>
    );
  }

  // ────────── Active Drill Screen ──────────
  const progressPct = total > 0 ? Math.round((index / total) * 100) : 0;
  const tagInfo = currentQuestion
    ? TAG_CATALOG[currentQuestion.primaryTag]
    : null;

  return (
    <div
      className="flex flex-col h-dvh bg-[#FAFAFA] dark:bg-[#000000] overflow-hidden"
      data-testid="active-drill"
    >
      {/* Top Bar */}
      <header className="shrink-0 pt-safe-bar">
        <div className="flex items-center justify-between px-4 h-13">
          <button
            type="button"
            onClick={onExit}
            className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center text-[#71717A] hover:text-[#09090B] dark:hover:text-[#FAFAFA] transition-colors"
            aria-label="退出本次训练"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex flex-col items-center min-w-0 px-2">
            <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] truncate max-w-[190px]">
              {config.stageName}
            </span>
            <span className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
              {index + 1} / {total}
            </span>
          </div>

          <div
            className="min-w-[56px] text-right text-sm font-medium font-num tabular-nums text-[#52525B] dark:text-[#A1A1AA]"
            aria-label="单题计时"
          >
            {(elapsedMs / 1000).toFixed(1)}s
          </div>
        </div>

        {/* Hairline Progress Bar */}
        <div className="w-full h-[2px] bg-[#EAEAEA] dark:bg-[#27272A]">
          <div
            className="h-full bg-[#2563EB] dark:bg-[#3B82F6] transition-[width] duration-200 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </header>

      {/* Center Question & Input Stage */}
      <main className="flex-1 flex flex-col items-center justify-center px-6 min-h-0">
        {currentQuestion && (
          <div
            key={currentQuestion.id}
            className="w-full flex flex-col items-center numa-question-in"
          >
            {/* Clean Unboxed Metadata Line */}
            <div className="flex items-center gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
              <span className="font-num">{currentQuestion.level}</span>
              <span aria-hidden="true">·</span>
              <span>{tagInfo?.label ?? currentQuestion.primaryTag}</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onToggleAutoJudge}
                className="underline decoration-[#D4D4D8] dark:decoration-[#3F3F46] underline-offset-4 hover:text-[#09090B] dark:hover:text-[#FAFAFA] transition-colors"
              >
                {autoJudge ? '自动判定' : '手动确认'}
              </button>
            </div>

            {/* Giant Tabular Expression */}
            <div
              className="mt-5 text-[42px] sm:text-5xl font-semibold tracking-tight font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA] text-center leading-tight select-none"
              data-testid="drill-expression"
            >
              {currentQuestion.expression}
            </div>

            {/* Answer Display Box (Zero System Keyboard) */}
            <div
              className={`mt-7 w-full max-w-[260px] h-16 rounded-2xl border flex items-center justify-center px-4 transition-[background-color,border-color,color] duration-150 ${
                feedback === 'correct'
                  ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : feedback === 'wrong'
                    ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 numa-shake'
                    : 'border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] text-[#09090B] dark:text-[#FAFAFA]'
              }`}
              role="status"
              aria-live="polite"
              aria-label="当前输入答案"
              data-testid="drill-input"
            >
              {input ? (
                <span className="text-3xl font-semibold font-num tabular-nums tracking-wide">
                  {input}
                </span>
              ) : (
                <span className="flex items-center text-2xl font-num text-[#D4D4D8] dark:text-[#3F3F46]">
                  <span className="w-[2px] h-7 bg-[#2563EB] dark:bg-[#3B82F6] rounded-full numa-caret" />
                </span>
              )}
            </div>

            {/* Accessible Semantic Feedback Slot */}
            <div className="mt-3 h-6 flex items-center justify-center text-xs font-medium">
              {feedback === 'correct' && (
                <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 numa-pop-in">
                  <Check className="w-3.5 h-3.5" />
                  <span>正确</span>
                </span>
              )}
              {feedback === 'wrong' && (
                <span className="flex items-center gap-1 text-rose-600 dark:text-rose-400 font-num tabular-nums numa-pop-in">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>正确答案：{currentQuestion.answer}</span>
                </span>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Anchored Custom Numeric Keypad */}
      <div className="shrink-0">
        <NumericKeypad
          onDigit={handleDigit}
          onDecimal={handleDecimal}
          onBackspace={handleBackspace}
          onClear={handleClear}
          onConfirm={handleConfirm}
          autoJudge={autoJudge}
          disabled={feedback !== 'idle'}
          hasValue={input.length > 0}
        />
      </div>
    </div>
  );
}

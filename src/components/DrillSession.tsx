import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  X,
  Sparkles,
  RotateCcw,
  ArrowRight,
  AlertCircle,
  GraduationCap,
} from 'lucide-react';
import type {
  ActiveDrillDraft,
  AdaptiveSessionState,
  AttemptRecord,
  InputEventKind,
  InputStep,
  Question,
  SessionMode,
  SessionRecord,
  TagId,
} from '../types/numa';
import {
  ADAPTIVE_PHASE_LABELS,
  buildAdaptiveSessionSummary,
  difficultyToEquivalentLevel,
  stepAdaptiveSession,
} from '../engine/adaptiveEngine';
import { isAnswerExactMatch } from '../engine/mathEngine';
import {
  classifyErrorPattern,
  ERROR_PATTERN_LABELS,
  formatInputPathTrace,
  type TagPerformance,
} from '../engine/analytics';
import { TAG_CATALOG } from '../engine/tagCatalog';
import { playFeedbackTone, setAudioKeepAlive } from '../engine/sound';
import { triggerHaptic } from '../engine/haptics';
import { ListPager, usePagination } from './ListPager';
import { NumericKeypad } from './NumericKeypad';
import { PagedViewport } from './PagedViewport';
import { SegmentedPager } from './SegmentedPager';

export interface ActiveDrillConfig {
  mode: SessionMode;
  stageName: string;
  questions: Question[];
  initialIndex?: number;
  initialRecords?: AttemptRecord[];
  initialStartedAt?: number;
  adaptive?: {
    initialState: AdaptiveSessionState;
    tagStats: TagPerformance[];
  };
}

export interface SessionCompleteMeta {
  adaptiveConqueredPeak?: number;
}

interface DrillSessionProps {
  config: ActiveDrillConfig;
  autoJudge: boolean;
  soundFeedback: boolean;
  onToggleAutoJudge: () => void;
  onComplete: (session: SessionRecord, meta?: SessionCompleteMeta) => void;
  onExit: () => void;
  onRestart: () => void;
  onGoToPlanDiagnosis: () => void;
  onOpenCoachForTag?: (tag: TagId) => void;
  onDraftChange?: (draft: ActiveDrillDraft | null) => void;
}

type FeedbackState = 'idle' | 'correct' | 'wrong';
type SummarySubTab = 'summary' | 'mistakes' | 'traces';
const SUMMARY_PAGES: SummarySubTab[] = ['summary', 'mistakes', 'traces'];

export function DrillSession({
  config,
  autoJudge,
  soundFeedback,
  onToggleAutoJudge,
  onComplete,
  onExit,
  onRestart,
  onGoToPlanDiagnosis,
  onOpenCoachForTag,
  onDraftChange,
}: DrillSessionProps) {
  const [questions, setQuestions] = useState<Question[]>(() => config.questions);
  const [adaptiveState, setAdaptiveState] =
    useState<AdaptiveSessionState | null>(
      () => config.adaptive?.initialState ?? null
    );
  const [index, setIndex] = useState(() => config.initialIndex ?? 0);
  const [input, setInput] = useState('');
  const [feedback, setFeedback] = useState<FeedbackState>('idle');
  const [records, setRecords] = useState<AttemptRecord[]>(
    () => config.initialRecords ?? []
  );
  const [finishedSession, setFinishedSession] = useState<SessionRecord | null>(
    null
  );
  const [summaryTab, setSummaryTab] = useState<SummarySubTab>('summary');

  const sessionIdRef = useRef(`sess_${Date.now().toString(36)}`);
  const sessionStartRef = useRef(config.initialStartedAt ?? Date.now());
  const questionStartRef = useRef(performance.now());
  const hiddenAtRef = useRef<number | null>(null);
  const lockedRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const timerDisplayRef = useRef<HTMLDivElement | null>(null);
  const inputStepsRef = useRef<InputStep[]>([]);
  const firstKeyMsRef = useRef<number | null>(null);

  const currentQuestion = questions[index];
  const total = questions.length;

  const questionsRef = useRef(questions);
  questionsRef.current = questions;
  const adaptiveStateRef = useRef(adaptiveState);
  adaptiveStateRef.current = adaptiveState;
  const inputRef = useRef(input);
  inputRef.current = input;
  const recordsRef = useRef(records);
  recordsRef.current = records;
  const indexRef = useRef(index);
  indexRef.current = index;
  const currentQuestionRef = useRef(currentQuestion);
  currentQuestionRef.current = currentQuestion;
  const totalRef = useRef(total);
  totalRef.current = total;
  const autoJudgeRef = useRef(autoJudge);
  autoJudgeRef.current = autoJudge;
  const soundFeedbackRef = useRef(soundFeedback);
  soundFeedbackRef.current = soundFeedback;
  const configRef = useRef(config);
  configRef.current = config;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const onDraftChangeRef = useRef(onDraftChange);
  onDraftChangeRef.current = onDraftChange;

  const summaryMistakes = useMemo(
    () =>
      finishedSession
        ? finishedSession.records.filter((r) => !r.isCorrect)
        : [],
    [finishedSession]
  );
  const mistakesPager = usePagination(
    summaryMistakes,
    4,
    finishedSession?.id ?? 'none'
  );
  const tracesPager = usePagination(
    finishedSession?.records ?? [],
    5,
    finishedSession?.id ?? 'none'
  );

  // Keep mobile Audio HAL warm during active drills when sound feedback is enabled
  useEffect(() => {
    setAudioKeepAlive(!finishedSession && soundFeedback);
    return () => {
      setAudioKeepAlive(false);
    };
  }, [finishedSession, soundFeedback]);

  // Reset or restore state when config changes (e.g. restart or draft hydration)
  useEffect(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setQuestions(config.questions);
    questionsRef.current = config.questions;
    const initAdaptive = config.adaptive?.initialState ?? null;
    setAdaptiveState(initAdaptive);
    adaptiveStateRef.current = initAdaptive;
    setIndex(config.initialIndex ?? 0);
    setInput('');
    setFeedback('idle');
    if (timerDisplayRef.current) {
      timerDisplayRef.current.textContent = '0.0s';
    }
    setRecords(config.initialRecords ?? []);
    setFinishedSession(null);
    setSummaryTab('summary');
    sessionIdRef.current = `sess_${Date.now().toString(36)}`;
    sessionStartRef.current = config.initialStartedAt ?? Date.now();
    questionStartRef.current = performance.now();
    hiddenAtRef.current = null;
    lockedRef.current = false;
    inputStepsRef.current = [];
    firstKeyMsRef.current = null;
  }, [config]);

  // Persist in-progress drill draft so OS background termination can recover
  useEffect(() => {
    if (!onDraftChange) return;
    if (finishedSession) {
      onDraftChange(null);
      return;
    }
    if (questions.length === 0 || index >= questions.length) {
      return;
    }
    onDraftChange({
      mode: config.mode,
      stageName: config.stageName,
      questions,
      index,
      records,
      startedAt: sessionStartRef.current,
      savedAt: Date.now(),
      ...(config.mode === 'adaptive' && adaptiveState ? { adaptiveState } : {}),
    });
  }, [adaptiveState, config.mode, config.stageName, finishedSession, index, onDraftChange, questions, records]);

  // Live per-question timer updated directly via DOM ref (zero React re-renders per tick)
  useEffect(() => {
    if (finishedSession) return;
    questionStartRef.current = performance.now();
    hiddenAtRef.current =
      typeof document !== 'undefined' && document.hidden
        ? performance.now()
        : null;
    inputStepsRef.current = [];
    firstKeyMsRef.current = null;

    let lastRendered = '0.0s';
    if (timerDisplayRef.current) {
      timerDisplayRef.current.textContent = lastRendered;
    }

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
        const ms = Math.max(0, Math.round(performance.now() - questionStartRef.current));
        const formatted = `${(ms / 1000).toFixed(1)}s`;
        if (formatted !== lastRendered && timerDisplayRef.current) {
          lastRendered = formatted;
          timerDisplayRef.current.textContent = formatted;
        }
      }
    }, 50);

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      window.clearInterval(interval);
    };
  }, [config, index, finishedSession]);

  // Clear transition timeout on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const recordStep = useCallback(
    (kind: InputEventKind, key: string, value: string) => {
      const effectiveNow = hiddenAtRef.current ?? performance.now();
      const t = Math.max(0, Math.round(effectiveNow - questionStartRef.current));
      if (
        firstKeyMsRef.current === null &&
        (kind === 'digit' || kind === 'decimal')
      ) {
        firstKeyMsRef.current = t;
      }
      if (inputStepsRef.current.length < 30) {
        inputStepsRef.current.push({ t, kind, key, value });
      }
    },
    []
  );

  const commitAttempt = useCallback(
    (
      submittedInput: string,
      isCorrect: boolean,
      submitMode: 'auto' | 'manual'
    ) => {
      const activeQuestion = currentQuestionRef.current;
      if (lockedRef.current || !activeQuestion) return;
      lockedRef.current = true;

      const effectiveNow = hiddenAtRef.current ?? performance.now();
      const durationMs = Math.max(
        120,
        Math.round(effectiveNow - questionStartRef.current)
      );
      if (submitMode === 'manual') {
        recordStep('submit', '✓', submittedInput);
      }

      const stepsSnapshot = [...inputStepsRef.current];
      const backspaceCount = stepsSnapshot.filter(
        (s) => s.kind === 'backspace'
      ).length;
      const clearCount = stepsSnapshot.filter((s) => s.kind === 'clear').length;
      const hasEdits = backspaceCount > 0 || clearCount > 0;
      const firstKeyMs = firstKeyMsRef.current ?? durationMs;
      const lastStep = stepsSnapshot[stepsSnapshot.length - 1];
      const typingDurationMs = lastStep
        ? Math.max(0, lastStep.t - firstKeyMs)
        : 0;

      const currentIdx = indexRef.current;
      const attempt: AttemptRecord = {
        id: `att_${Date.now().toString(36)}_${currentIdx}`,
        sessionId: sessionIdRef.current,
        timestamp: Date.now(),
        expression: activeQuestion.expression,
        userInput: submittedInput,
        correctAnswer: activeQuestion.answer,
        isCorrect,
        durationMs,
        level: activeQuestion.level,
        primaryTag: activeQuestion.primaryTag,
        tags: activeQuestion.tags,
        inputPath: stepsSnapshot,
        firstKeyMs,
        typingDurationMs,
        backspaceCount,
        clearCount,
        selfCorrected: isCorrect && hasEdits,
        submitMode,
        ...(isCorrect
          ? {}
          : {
              errorPattern: classifyErrorPattern(
                submittedInput,
                activeQuestion.answer,
                activeQuestion.expression
              ),
            }),
        ...(typeof activeQuestion.difficulty === 'number'
          ? { difficulty: activeQuestion.difficulty }
          : {}),
        ...(typeof activeQuestion.intensity === 'number'
          ? { intensity: activeQuestion.intensity }
          : {}),
        ...(activeQuestion.adaptivePhase
          ? { adaptivePhase: activeQuestion.adaptivePhase }
          : {}),
      };

      const isAdaptiveRun =
        configRef.current.mode === 'adaptive' && adaptiveStateRef.current !== null;
      let adaptiveDone = false;
      let nextAdaptiveSummary: SessionRecord['adaptiveSummary'];
      let nextAdaptivePeak: number | undefined;

      if (isAdaptiveRun && adaptiveStateRef.current) {
        const stepRes = stepAdaptiveSession(
          adaptiveStateRef.current,
          attempt,
          configRef.current.adaptive?.tagStats ?? []
        );
        attempt.adaptiveFeeling = stepRes.feeling;
        adaptiveStateRef.current = stepRes.nextState;
        nextAdaptivePeak = stepRes.nextState.sessionConqueredPeak;
        setAdaptiveState(stepRes.nextState);
        if (stepRes.nextQuestion) {
          const appended = [...questionsRef.current, stepRes.nextQuestion];
          questionsRef.current = appended;
          totalRef.current = appended.length;
          setQuestions(appended);
        } else {
          adaptiveDone = true;
          nextAdaptiveSummary = buildAdaptiveSessionSummary(stepRes.nextState);
        }
      }

      const nextRecords = [...recordsRef.current, attempt];
      recordsRef.current = nextRecords;
      setRecords(nextRecords);
      setFeedback(isCorrect ? 'correct' : 'wrong');
      playFeedbackTone(isCorrect ? 'correct' : 'wrong', soundFeedbackRef.current);
      triggerHaptic(isCorrect ? 'success' : 'error');

      const delay = isCorrect ? 150 : 680;
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const shouldFinish = isAdaptiveRun
          ? adaptiveDone
          : currentIdx + 1 >= totalRef.current;
        if (shouldFinish) {
          const totalQuestions = nextRecords.length;
          const correctCount = nextRecords.filter((r) => r.isCorrect).length;
          const sumMs = nextRecords.reduce((s, r) => s + r.durationMs, 0);
          const completed: SessionRecord = {
            id: sessionIdRef.current,
            mode: configRef.current.mode,
            stageName: configRef.current.stageName,
            startedAt: sessionStartRef.current,
            finishedAt: Date.now(),
            totalQuestions,
            correctCount,
            accuracy: totalQuestions > 0 ? correctCount / totalQuestions : 0,
            avgMs: totalQuestions > 0 ? Math.round(sumMs / totalQuestions) : 0,
            records: nextRecords,
            ...(nextAdaptiveSummary
              ? { adaptiveSummary: nextAdaptiveSummary }
              : {}),
          };
          onDraftChangeRef.current?.(null);
          setFinishedSession(completed);
          onCompleteRef.current(
            completed,
            isAdaptiveRun ? { adaptiveConqueredPeak: nextAdaptivePeak } : undefined
          );
        } else {
          inputStepsRef.current = [];
          firstKeyMsRef.current = null;
          inputRef.current = '';
          setIndex((prev) => prev + 1);
          setInput('');
          setFeedback('idle');
          lockedRef.current = false;
        }
      }, delay);
    },
    [recordStep]
  );

  const handleFinishEndless = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const finalRecords = recordsRef.current;
    if (finalRecords.length === 0) {
      onDraftChangeRef.current?.(null);
      onExitRef.current();
      return;
    }
    const totalQuestions = finalRecords.length;
    const correctCount = finalRecords.filter((r) => r.isCorrect).length;
    const sumMs = finalRecords.reduce((s, r) => s + r.durationMs, 0);
    const activeAdaptive = adaptiveStateRef.current;
    const adaptiveSummary = activeAdaptive
      ? buildAdaptiveSessionSummary(activeAdaptive)
      : undefined;
    const completed: SessionRecord = {
      id: sessionIdRef.current,
      mode: configRef.current.mode,
      stageName: configRef.current.stageName,
      startedAt: sessionStartRef.current,
      finishedAt: Date.now(),
      totalQuestions,
      correctCount,
      accuracy: totalQuestions > 0 ? correctCount / totalQuestions : 0,
      avgMs: totalQuestions > 0 ? Math.round(sumMs / totalQuestions) : 0,
      records: finalRecords,
      ...(adaptiveSummary ? { adaptiveSummary } : {}),
    };
    lockedRef.current = false;
    onDraftChangeRef.current?.(null);
    setFinishedSession(completed);
    onCompleteRef.current(
      completed,
      activeAdaptive
        ? { adaptiveConqueredPeak: activeAdaptive.sessionConqueredPeak }
        : undefined
    );
  }, []);

  const handleDigit = useCallback(
    (digit: string) => {
      const activeQuestion = currentQuestionRef.current;
      if (lockedRef.current || !activeQuestion) return;
      const currentInput = inputRef.current;
      if (currentInput.length >= 10) return;

      const next = currentInput === '0' ? digit : `${currentInput}${digit}`;
      inputRef.current = next;
      recordStep('digit', digit, next);
      setInput(next);

      const willAutoCommit =
        autoJudgeRef.current &&
        isAnswerExactMatch(next, activeQuestion.answer, 'auto');
      playFeedbackTone('tap', soundFeedbackRef.current);

      if (willAutoCommit) {
        commitAttempt(next, true, 'auto');
      } else {
        triggerHaptic('light');
      }
    },
    [commitAttempt, recordStep]
  );

  const handleDecimal = useCallback(() => {
    const activeQuestion = currentQuestionRef.current;
    if (lockedRef.current || !activeQuestion) return;
    const currentInput = inputRef.current;
    if (currentInput.includes('.')) return;
    if (currentInput.length >= 9) return;
    const next = currentInput === '' ? '0.' : `${currentInput}.`;
    inputRef.current = next;
    recordStep('decimal', '.', next);
    setInput(next);
    playFeedbackTone('tap', soundFeedbackRef.current);
    triggerHaptic('light');
  }, [recordStep]);

  const handleBackspace = useCallback(() => {
    if (lockedRef.current) return;
    const currentInput = inputRef.current;
    if (!currentInput) return;
    const next = currentInput.slice(0, -1);
    inputRef.current = next;
    recordStep('backspace', '⌫', next);
    setInput(next);
    playFeedbackTone('util', soundFeedbackRef.current);
    triggerHaptic('light');
  }, [recordStep]);

  const handleClear = useCallback(() => {
    if (lockedRef.current) return;
    const currentInput = inputRef.current;
    if (currentInput.length > 0) {
      recordStep('clear', 'C', '');
    }
    inputRef.current = '';
    setInput('');
    playFeedbackTone('util', soundFeedbackRef.current);
    triggerHaptic('light');
  }, [recordStep]);

  const handleConfirm = useCallback(() => {
    const activeQuestion = currentQuestionRef.current;
    if (lockedRef.current || !activeQuestion) return;
    const currentInput = inputRef.current;
    const isCorrect = isAnswerExactMatch(
      currentInput,
      activeQuestion.answer,
      'manual'
    );
    commitAttempt(currentInput, isCorrect, 'manual');
  }, [commitAttempt]);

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

  // ────────── Session Summary Screen (Paginated & Viewport-Locked) ──────────
  if (finishedSession) {
    const accuracyPct = Math.round(finishedSession.accuracy * 100);
    const avgSec = (finishedSession.avgMs / 1000).toFixed(2);
    const mistakes = summaryMistakes;

    const avgFirstKeyMs =
      finishedSession.records.length > 0
        ? Math.round(
            finishedSession.records.reduce(
              (sum, r) => sum + (r.firstKeyMs ?? r.durationMs),
              0
            ) / finishedSession.records.length
          )
        : 0;
    const avgTypingMs =
      finishedSession.records.length > 0
        ? Math.round(
            finishedSession.records.reduce(
              (sum, r) => sum + (r.typingDurationMs ?? 0),
              0
            ) / finishedSession.records.length
          )
        : 0;
    const selfCorrectedCount = finishedSession.records.filter(
      (r) => r.selfCorrected || (r.backspaceCount ?? 0) > 0 || (r.clearCount ?? 0) > 0
    ).length;

    return (
      <div className="flex flex-col h-dvh bg-[#F8F9FB] dark:bg-[#000000] overflow-hidden numa-view-in relative">
        <header className="shrink-0 relative z-10 pt-safe-bar border-b border-[#EAEAEA] dark:border-white/[0.07]">
          <div className="flex items-center justify-between px-5 h-13">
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

        <div className="shrink-0 relative z-10 px-5 pt-3 pb-2">
          <SegmentedPager
            size="sm"
            ariaLabel="训练结算分页切换"
            value={summaryTab}
            onChange={setSummaryTab}
            items={[
              { id: 'summary', label: '总览' },
              {
                id: 'mistakes',
                label: '错题',
                badge: mistakes.length > 0 ? mistakes.length : undefined,
              },
              {
                id: 'traces',
                label: '回放',
                badge: finishedSession.records.length,
              },
            ]}
          />
        </div>

        <PagedViewport
          activeIndex={SUMMARY_PAGES.indexOf(summaryTab)}
          pageCount={SUMMARY_PAGES.length}
          pageKey={summaryTab}
          onChangeIndex={(idx) => setSummaryTab(SUMMARY_PAGES[idx])}
          className="relative z-10"
          contentClassName="px-5 py-2 space-y-3.5"
          pages={[
            {
              key: 'summary',
              render: () => (
                <>
              <div>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  {finishedSession.stageName}
                </p>
                <h1 className="mt-1 text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
                  {accuracyPct >= 90
                    ? '节奏稳健，表现出色'
                    : accuracyPct >= 75
                      ? '完成本组训练，继续提速'
                      : '已定位薄弱点，建议针对复盘'}
                </h1>
              </div>

              {/* 3-Metric Summary */}
              <div className="numa-surface-hero grid grid-cols-3 rounded-2xl divide-x divide-[#EAEAEA]/80 dark:divide-white/[0.06]">
                <div className="p-3.5">
                  <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">正确率</div>
                  <div className="mt-1 text-xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                    {accuracyPct}%
                  </div>
                  <div className="mt-0.5 text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                    {finishedSession.correctCount}/{finishedSession.totalQuestions}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">单题均耗</div>
                  <div className="mt-1 text-xl font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                    {avgSec}s
                  </div>
                  <div className="mt-0.5 text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                    {finishedSession.avgMs} ms
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">错题数</div>
                  <div
                    className={`mt-1 text-xl font-semibold font-num tabular-nums ${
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

              {finishedSession.mode === 'adaptive' &&
                finishedSession.adaptiveSummary && (() => {
                  const s = finishedSession.adaptiveSummary;
                  const pts = finishedSession.records.map((r, i) => ({
                    idx: i,
                    d:
                      typeof r.difficulty === 'number' && Number.isFinite(r.difficulty)
                        ? r.difficulty
                        : s.startRating,
                    ok: r.isCorrect,
                  }));
                  const allVals = [...pts.map((p) => p.d), s.startRating, s.endRating];
                  const minD = Math.max(0, Math.floor(Math.min(...allVals) - 4));
                  const maxD = Math.min(100, Math.ceil(Math.max(...allVals) + 4));
                  const rangeD = Math.max(8, maxD - minD);
                  const w = 280;
                  const h = 68;
                  const padX = 10;
                  const padY = 8;
                  const toX = (i: number) =>
                    pts.length <= 1
                      ? w / 2
                      : padX + (i / (pts.length - 1)) * (w - padX * 2);
                  const toY = (d: number) =>
                    padY + ((maxD - d) / rangeD) * (h - padY * 2);
                  const linePath = pts
                    .map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(p.d).toFixed(1)}`)
                    .join(' ');
                  const baseY = toY(s.startRating).toFixed(1);
                  return (
                    <div className="numa-surface p-3.5 rounded-2xl space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                          心流难度轨迹
                        </span>
                        {s.newHighReached ? (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-500/12 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                            刷新历史新高
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md bg-[#2563EB]/10 dark:bg-[#3B82F6]/18 text-[10.5px] font-semibold font-num text-[#2563EB] dark:text-[#60A5FA]">
                            D{Math.round(s.endRating)} · {difficultyToEquivalentLevel(s.endRating)}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] px-2 py-1.5">
                          <div className="text-[10.5px] text-[#71717A] dark:text-[#A1A1AA]">
                            稳态能力
                          </div>
                          <div className="mt-0.5 text-xs font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                            D{Math.round(s.startRating)}→D{Math.round(s.endRating)}
                          </div>
                        </div>
                        <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] px-2 py-1.5">
                          <div className="text-[10.5px] text-[#71717A] dark:text-[#A1A1AA]">
                            本局峰值
                          </div>
                          <div className="mt-0.5 text-xs font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                            D{Math.round(s.peakDifficulty)}
                          </div>
                        </div>
                        <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] px-2 py-1.5">
                          <div className="text-[10.5px] text-[#71717A] dark:text-[#A1A1AA]">
                            冲高表现
                          </div>
                          <div className="mt-0.5 text-xs font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                            {s.challengeCount > 0
                              ? `${s.challengeCorrect}/${s.challengeCount}`
                              : '蓄力中'}
                          </div>
                        </div>
                      </div>

                      {pts.length > 0 && (
                        <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.03] px-2.5 py-2">
                          <div className="flex items-center justify-between text-[10px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] mb-1">
                            <span>区间 D{minD}–D{maxD}</span>
                            <span>虚线：起步稳态 D{Math.round(s.startRating)}</span>
                          </div>
                          <svg
                            viewBox={`0 0 ${w} ${h}`}
                            className="w-full h-[68px] overflow-visible"
                            role="img"
                            aria-label="本局逐题难度变化曲线"
                          >
                            <line
                              x1={padX}
                              y1={baseY}
                              x2={w - padX}
                              y2={baseY}
                              stroke="currentColor"
                              className="text-[#A1A1AA]/55 dark:text-[#52525B]"
                              strokeDasharray="3 3"
                              strokeWidth="1"
                            />
                            {pts.length > 1 && (
                              <path
                                d={linePath}
                                fill="none"
                                stroke="currentColor"
                                className="text-[#2563EB] dark:text-[#60A5FA]"
                                strokeWidth="1.8"
                                strokeLinejoin="round"
                                strokeLinecap="round"
                              />
                            )}
                            {pts.map((p) => (
                              <circle
                                key={p.idx}
                                cx={toX(p.idx)}
                                cy={toY(p.d)}
                                r={pts.length > 28 ? 2.1 : 2.8}
                                className={
                                  p.ok
                                    ? 'fill-emerald-500'
                                    : 'fill-rose-500'
                                }
                              />
                            ))}
                          </svg>
                        </div>
                      )}
                    </div>
                  );
                })()}

              {/* Input Habit Summary Strip */}
              <div className="numa-surface p-3.5 rounded-2xl space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                    本组计算习惯小结
                  </span>
                  <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    思考期 vs 输入期
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] px-2.5 py-2">
                    <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                      思考首键
                    </div>
                    <div className="mt-0.5 text-sm font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                      {(avgFirstKeyMs / 1000).toFixed(2)}s
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] px-2.5 py-2">
                    <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                      键入耗时
                    </div>
                    <div className="mt-0.5 text-sm font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                      {(avgTypingMs / 1000).toFixed(2)}s
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] px-2.5 py-2">
                    <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                      退格修改
                    </div>
                    <div className="mt-0.5 text-sm font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                      {selfCorrectedCount} 题
                    </div>
                  </div>
                </div>
              </div>

              {config.mode === 'review' && (
                <div className="numa-surface p-3.5 rounded-2xl">
                  <div className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                    已成功消灭{' '}
                    <span className="font-num tabular-nums text-emerald-600 dark:text-emerald-400">
                      {finishedSession.correctCount}
                    </span>{' '}
                    道错题与卡顿题
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                    答对的题目已自动移出待消灭列表，剩余未过关题仍保留在复刷队列中供继续攻克。
                  </p>
                </div>
              )}

              {config.mode === 'placement' && (
                <div className="numa-surface p-3.5 rounded-2xl">
                  <div className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                    首次摸底已完成
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                    本地引擎已根据你的 L1–L6 答题数据生成初始强化计划，你也可以立即让 AI 教练做深度薄弱点诊断。
                  </p>
                </div>
              )}
                </>
              ),
            },
            {
              key: 'mistakes',
              render: () => (
                <section className="numa-surface rounded-2xl p-4 space-y-2.5">
                  {mistakes.length === 0 ? (
                    <div className="py-8 text-center space-y-2">
                      <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mx-auto" />
                      <div className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                        本组全部一次过关，无错题记录
                      </div>
                      <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                        可切换「回放」查看每道题的首键思考与键入耗时分布。
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="divide-y divide-[#EAEAEA] dark:divide-white/[0.06]">
                        {mistakesPager.pageItems.map((m) => {
                          const pattern =
                            m.errorPattern ??
                            classifyErrorPattern(m.userInput, m.correctAnswer);
                          const trace = formatInputPathTrace(m);
                          return (
                            <div key={m.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-base font-medium font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                                    {m.expression} ={' '}
                                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                      {m.correctAnswer}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA] flex items-center flex-wrap gap-1.5">
                                    <span>
                                      {TAG_CATALOG[m.primaryTag]?.label ?? m.primaryTag}
                                    </span>
                                    <span>·</span>
                                    <span>
                                      误作答{' '}
                                      <span className="font-num tabular-nums text-rose-600 dark:text-rose-400">
                                        {m.userInput || '跳过'}
                                      </span>
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-[10px] text-rose-700 dark:text-rose-300">
                                      {ERROR_PATTERN_LABELS[pattern]}
                                    </span>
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
                                      className="inline-flex items-center gap-1 px-2 h-7 rounded-lg bg-[#F4F4F5] dark:bg-white/[0.06] text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] numa-press"
                                    >
                                      <GraduationCap className="w-3 h-3" />
                                      <span>学技巧</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div className="text-[11px] font-num tabular-nums text-[#52525B] dark:text-[#A1A1AA] bg-[#F4F5F8] dark:bg-white/[0.04] rounded-lg px-2.5 py-1.5 break-all">
                                路径：{trace}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <ListPager
                        page={mistakesPager.page}
                        totalPages={mistakesPager.totalPages}
                        onChange={mistakesPager.setPage}
                      />
                    </>
                  )}
                </section>
              ),
            },
            {
              key: 'traces',
              render: () => (
                <section className="numa-surface rounded-2xl p-4 space-y-2">
                  <div className="divide-y divide-[#EAEAEA] dark:divide-white/[0.06]">
                    {tracesPager.pageItems.map((r, rIdx) => {
                      const globalIdx = tracesPager.page * 5 + rIdx + 1;
                      return (
                        <div key={r.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0 font-num tabular-nums">
                              <span className="text-[#A1A1AA] text-[11px]">
                                #{globalIdx}
                              </span>
                              <span className="font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                                {r.expression} = {r.correctAnswer}
                              </span>
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded ${
                                  r.isCorrect
                                    ? r.selfCorrected
                                      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                                      : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                                }`}
                              >
                                {r.isCorrect
                                  ? r.selfCorrected
                                    ? '改对'
                                    : '一次对'
                                  : '错题'}
                              </span>
                            </div>
                            <span className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] shrink-0">
                              首键 {((r.firstKeyMs ?? r.durationMs) / 1000).toFixed(2)}s · 总{' '}
                              {(r.durationMs / 1000).toFixed(2)}s
                            </span>
                          </div>
                          <div className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] break-all">
                            {formatInputPathTrace(r)}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <ListPager
                    page={tracesPager.page}
                    totalPages={tracesPager.totalPages}
                    onChange={tracesPager.setPage}
                  />
                </section>
              ),
            },
          ]}
        />

        <footer className="shrink-0 relative z-10 px-5 pt-3 pb-safe border-t border-[#EAEAEA] dark:border-white/[0.07] bg-[#F8F9FB]/95 dark:bg-[#000000]/95 backdrop-blur-md space-y-2">
          <button
            type="button"
            onClick={onGoToPlanDiagnosis}
            className="numa-btn-primary w-full h-11 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2"
          >
            <Sparkles className="w-4 h-4" />
            <span>前往 AI 累计分析与计划</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onRestart}
              className="numa-surface h-10 rounded-xl text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] flex items-center justify-center gap-1.5 numa-press"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>再来一组</span>
            </button>
            <button
              type="button"
              onClick={onExit}
              className="numa-surface h-10 rounded-xl text-xs font-medium text-[#71717A] dark:text-[#A1A1AA] flex items-center justify-center hover:text-[#09090B] dark:hover:text-[#FAFAFA] numa-press"
            >
              返回训练
            </button>
          </div>
        </footer>
      </div>
    );
  }

  // ────────── Active Drill Screen ──────────
  const isAdaptive = config.mode === 'adaptive' && adaptiveState !== null;
  const isEndless = isAdaptive && adaptiveState.targetCount === null;
  const activePhase = currentQuestion?.adaptivePhase ?? adaptiveState?.phase ?? 'climb';
  const phaseBarColor =
    activePhase === 'challenge'
      ? 'bg-amber-500'
      : activePhase === 'breather' || activePhase === 'recovery' || activePhase === 'finish'
        ? 'bg-emerald-500'
        : 'bg-[#2563EB] dark:bg-[#3B82F6]';
  const phaseTextColor =
    activePhase === 'challenge'
      ? 'text-amber-600 dark:text-amber-400'
      : activePhase === 'breather' || activePhase === 'recovery' || activePhase === 'finish'
        ? 'text-emerald-600 dark:text-emerald-400'
        : 'text-[#2563EB] dark:text-[#60A5FA]';
  const progressPct = isAdaptive
    ? Math.round(
        Math.max(
          4,
          Math.min(100, currentQuestion?.difficulty ?? adaptiveState.currentTargetD)
        )
      )
    : total > 0
      ? Math.round((index / total) * 100)
      : 0;
  const displayTotal =
    isAdaptive && adaptiveState.targetCount !== null
      ? adaptiveState.targetCount
      : total;
  const tagInfo = currentQuestion
    ? TAG_CATALOG[currentQuestion.primaryTag]
    : null;

  return (
    <div
      className="flex flex-col h-dvh bg-[#F8F9FB] dark:bg-[#000000] overflow-hidden relative"
      data-testid="active-drill"
    >
      {/* Top Bar */}
      <header className="shrink-0 relative z-10 pt-safe-bar">
        <div className="flex items-center justify-between px-4 h-13">
          {isEndless && records.length > 0 ? (
            <button
              type="button"
              onClick={handleFinishEndless}
              className="min-h-[34px] px-2.5 -ml-1 rounded-lg border border-[#E4E4E7] dark:border-white/[0.1] bg-white/90 dark:bg-[#141418] text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] flex items-center justify-center numa-press shrink-0"
              aria-label="结束无尽训练并查看结算"
            >
              结束结算
            </button>
          ) : (
            <button
              type="button"
              onClick={onExit}
              className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center text-[#71717A] hover:text-[#09090B] dark:hover:text-[#FAFAFA] transition-colors"
              aria-label="退出本次训练"
            >
              <X className="w-5 h-5" />
            </button>
          )}

          <div className="flex flex-col items-center min-w-0 px-2">
            <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] truncate max-w-[190px]">
              {config.stageName}
            </span>
            <span className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
              {isEndless
                ? `第 ${index + 1} 题 · 已答 ${records.length}`
                : `${index + 1} / ${displayTotal}`}
            </span>
          </div>

          <div
            ref={timerDisplayRef}
            className="min-w-[56px] text-right text-sm font-medium font-num tabular-nums text-[#52525B] dark:text-[#A1A1AA]"
            aria-label="单题计时"
          >
            0.0s
          </div>
        </div>

        {/* Luminous Hairline Progress / Adaptive Intensity Bar */}
        <div className="w-full h-[2px] bg-[#E4E4E7] dark:bg-white/[0.08]">
          <div
            className={`numa-progress-fill h-full ${isAdaptive ? phaseBarColor : 'bg-[#2563EB] dark:bg-[#3B82F6]'}`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </header>

      {/* Center Question & Input Stage */}
      <main className="flex-1 flex flex-col items-center justify-center px-6 min-h-0 relative">
        {currentQuestion && (
          <div
            key={currentQuestion.id}
            className="relative z-10 w-full flex flex-col items-center numa-question-in"
          >
            {/* Clean Unboxed Metadata Line */}
            <div className="flex items-center flex-wrap justify-center gap-x-2 gap-y-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
              <span className="font-num">{currentQuestion.level}</span>
              <span aria-hidden="true">·</span>
              <span>{tagInfo?.label ?? currentQuestion.primaryTag}</span>
              {isAdaptive && typeof currentQuestion.difficulty === 'number' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className={`font-medium font-num tabular-nums ${phaseTextColor}`}>
                    D{Math.round(currentQuestion.difficulty)} · {ADAPTIVE_PHASE_LABELS[activePhase]}
                  </span>
                </>
              )}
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

            {/* Clean Answer Display Box (Zero System Keyboard) */}
            <div
              className={`mt-7 w-full max-w-[260px] h-16 rounded-2xl border flex items-center justify-center px-4 transition-[background-color,border-color,color] duration-150 ${
                feedback === 'correct'
                  ? 'border-emerald-500 bg-emerald-50/90 dark:bg-emerald-950/45 text-emerald-700 dark:text-emerald-300'
                  : feedback === 'wrong'
                    ? 'border-rose-500 bg-rose-50/90 dark:bg-rose-950/45 text-rose-700 dark:text-rose-300 numa-shake'
                    : 'border-[#E4E4E7] dark:border-white/[0.1] bg-white dark:bg-[#0E0E12] text-[#09090B] dark:text-[#FAFAFA] shadow-xs'
              }`}
              role="status"
              aria-live="polite"
              aria-label="当前输入答案"
              data-testid="drill-input"
            >
              {input ? (
                <span
                  key={input}
                  className="text-3xl font-semibold font-num tabular-nums tracking-wide numa-digit-pop"
                >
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
      <div className="shrink-0 relative z-10">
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

import Decimal from 'decimal.js';
import type {
  AIDiagnosisResult,
  AIStagePlan,
  AttemptRecord,
  ErrorPatternId,
  LevelId,
  Question,
  ReviewItem,
  SessionRecord,
  TagId,
  TagWeight,
} from '../types/numa';
import { LEVEL_CATALOG, TAG_CATALOG } from './tagCatalog';
import { normalizeWeights } from './mathEngine';

export const LEVEL_EXPECTED_MS: Record<LevelId, number> = {
  L1: 1800,
  L2: 2600,
  L3: 2200,
  L4: 4200,
  L5: 3800,
  L6: 5400,
};

export const ERROR_PATTERN_LABELS: Record<ErrorPatternId, string> = {
  carry_borrow_10: '进退位/借一偏差',
  ones_digit_slip: '尾数或口诀微差',
  decimal_shift: '小数点错位',
  digit_transposition: '数字顺位写反',
  incomplete_input: '未输完/直接跳过',
  other_calc_error: '分步运算偏差',
};

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * Math.max(0, Math.min(1, p));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const weight = idx - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

export function classifyErrorPattern(
  userInput: string,
  correctAnswer: string
): ErrorPatternId {
  const u = userInput.trim();
  const c = correctAnswer.trim();

  if (!u || u === '.' || u === '-' || !/^-?\d*(\.\d+)?$/.test(u)) {
    return 'incomplete_input';
  }

  try {
    const du = new Decimal(u);
    const dc = new Decimal(c);
    if (du.equals(dc)) return 'other_calc_error';

    // Decimal shift (×10 / ÷10 / ×100 / ÷100)
    if (!du.isZero() && !dc.isZero()) {
      const ratio = dc.div(du);
      if (
        ratio.equals(10) ||
        ratio.equals('0.1') ||
        ratio.equals(100) ||
        ratio.equals('0.01')
      ) {
        return 'decimal_shift';
      }
    }

    const diff = du.minus(dc).abs();
    const hasDecimal = c.includes('.') || u.includes('.');

    // Carry / borrow off by 10, 20, 100 (or 1.0 on decimals)
    if (
      diff.equals(10) ||
      diff.equals(20) ||
      diff.equals(100) ||
      (hasDecimal && diff.equals(1))
    ) {
      return 'carry_borrow_10';
    }

    // Digit transposition (e.g. "45" vs "54")
    const ud = u.replace(/[.-]/g, '');
    const cd = c.replace(/[.-]/g, '');
    if (
      ud.length >= 2 &&
      ud.length === cd.length &&
      ud !== cd &&
      ud.split('').sort().join('') === cd.split('').sort().join('')
    ) {
      return 'digit_transposition';
    }

    // Minor tail slip (±1..2 on ints, ±0.1..0.3 on decimals)
    if (
      (hasDecimal && diff.lessThanOrEqualTo('0.3')) ||
      (!hasDecimal && diff.lessThanOrEqualTo(2))
    ) {
      return 'ones_digit_slip';
    }

    // Prefix truncated before completing multi-digit answer
    if (c.startsWith(u) && u.length < c.length) {
      return 'incomplete_input';
    }
  } catch {
    return 'incomplete_input';
  }

  return 'other_calc_error';
}

export function formatInputPathTrace(
  attempt: Pick<AttemptRecord, 'inputPath' | 'userInput' | 'isCorrect'>
): string {
  const suffix = attempt.isCorrect ? ' ✓' : ' ✗';
  if (!attempt.inputPath || attempt.inputPath.length === 0) {
    return `${attempt.userInput || '(跳过)'}${suffix}`;
  }

  const tokens: string[] = [];
  for (const step of attempt.inputPath) {
    if (step.kind === 'submit') continue;
    if (step.kind === 'backspace') {
      tokens.push(step.value ? `⌫${step.value}` : '⌫(空)');
    } else if (step.kind === 'clear') {
      tokens.push('C(清空)');
    } else if (step.value) {
      tokens.push(step.value);
    }
  }

  if (tokens.length === 0) {
    return `${attempt.userInput || '(跳过)'}${suffix}`;
  }
  return `${tokens.join(' → ')}${suffix}`;
}

export interface TagPerformance {
  tag: TagId;
  level: LevelId;
  label: string;
  total: number;
  correct: number;
  accuracy: number; // 0..1
  avgMs: number;
  weaknessScore: number; // Higher means weaker
  recentAccuracy: number; // 0..1 over last up to 5 attempts
  p50Ms: number;
  p90Ms: number;
  avgFirstKeyMs: number;
  hesitationRate: number; // 0..1 rate of backspace/clear/selfCorrected
  masteryScore: number; // 0..100
  trend: 'improving' | 'steady' | 'declining';
}

export interface DailyTrendPoint {
  dateKey: string;
  label: string;
  count: number;
  accuracyPct: number;
  avgSec: number;
}

export interface TodayProgress {
  completedQuestions: number;
  dailyTarget: number;
  accuracy: number;
  avgMs: number;
  volumeMet: boolean;
  accuracyMet: boolean;
  speedMet: boolean;
  isStageGoalMet: boolean;
}

export function flattenAttempts(sessions: SessionRecord[]): AttemptRecord[] {
  const all: AttemptRecord[] = [];
  for (const s of sessions) {
    for (const r of s.records) {
      all.push(r);
    }
  }
  return all;
}

export function computeTagStats(records: AttemptRecord[]): TagPerformance[] {
  const buckets = new Map<TagId, AttemptRecord[]>();

  for (const rec of records) {
    const tag = rec.primaryTag;
    if (!(tag in TAG_CATALOG)) continue;
    const list = buckets.get(tag);
    if (list) {
      list.push(rec);
    } else {
      buckets.set(tag, [rec]);
    }
  }

  const results: TagPerformance[] = [];
  for (const [tag, rawList] of buckets.entries()) {
    const info = TAG_CATALOG[tag];
    const sorted = [...rawList].sort((a, b) => a.timestamp - b.timestamp);
    const total = sorted.length;
    const correct = sorted.filter((r) => r.isCorrect).length;
    const accuracy = total > 0 ? correct / total : 0;
    const sumMs = sorted.reduce((acc, r) => acc + r.durationMs, 0);
    const avgMs = total > 0 ? Math.round(sumMs / total) : 0;

    // Exponential recency-decayed Empirical Bayes accuracy
    let weightedCorrect = 0;
    let weightedTotal = 0;
    for (let i = 0; i < total; i += 1) {
      const decay = Math.pow(0.9, total - 1 - i);
      weightedTotal += decay;
      if (sorted[i].isCorrect) weightedCorrect += decay;
    }
    const priorWeight = 1.5;
    const priorMean = 0.85;
    const bayesianAcc =
      (weightedCorrect + priorWeight * priorMean) /
      (weightedTotal + priorWeight);

    const recentSlice = sorted.slice(-5);
    const recentAccuracy =
      recentSlice.length > 0
        ? recentSlice.filter((r) => r.isCorrect).length / recentSlice.length
        : accuracy;

    const durations = sorted.map((r) => r.durationMs).sort((a, b) => a - b);
    const p50Ms = Math.round(percentile(durations, 0.5));
    const p75Ms = percentile(durations, 0.75);
    const p90Ms = Math.round(percentile(durations, 0.9));

    const firstKeys = sorted
      .map((r) => r.firstKeyMs)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const avgFirstKeyMs =
      firstKeys.length > 0
        ? Math.round(firstKeys.reduce((s, v) => s + v, 0) / firstKeys.length)
        : 0;

    const hesitationCount = sorted.filter(
      (r) =>
        r.selfCorrected ||
        (r.backspaceCount ?? 0) > 0 ||
        (r.clearCount ?? 0) > 0
    ).length;
    const hesitationRate = total > 0 ? hesitationCount / total : 0;

    const expectedMs = LEVEL_EXPECTED_MS[info.level] ?? 3200;
    const normLatency = Math.min(2.0, p75Ms / expectedMs);
    const weaknessScore = Number(
      (
        (1 - bayesianAcc) * 100 +
        normLatency * 22 +
        hesitationRate * 12
      ).toFixed(2)
    );
    const masteryScore = Math.max(
      0,
      Math.min(
        100,
        Math.round(bayesianAcc * 75 + Math.max(0, 1 - normLatency * 0.45) * 25)
      )
    );

    let trend: TagPerformance['trend'] = 'steady';
    if (total >= 4) {
      const mid = Math.floor(total / 2);
      const firstHalf = sorted.slice(0, mid);
      const secondHalf = sorted.slice(mid);
      const acc1 =
        firstHalf.filter((r) => r.isCorrect).length / firstHalf.length;
      const acc2 =
        secondHalf.filter((r) => r.isCorrect).length / secondHalf.length;
      const ms1 =
        firstHalf.reduce((s, r) => s + r.durationMs, 0) / firstHalf.length;
      const ms2 =
        secondHalf.reduce((s, r) => s + r.durationMs, 0) / secondHalf.length;
      const accDelta = acc2 - acc1;
      const speedGain = ms1 - ms2;
      if (accDelta >= 0.08 || (accDelta >= -0.02 && speedGain >= 350)) {
        trend = 'improving';
      } else if (accDelta <= -0.08 || speedGain <= -450) {
        trend = 'declining';
      }
    }

    results.push({
      tag,
      level: info.level,
      label: info.label,
      total,
      correct,
      accuracy,
      avgMs,
      weaknessScore,
      recentAccuracy,
      p50Ms,
      p90Ms,
      avgFirstKeyMs,
      hesitationRate,
      masteryScore,
      trend,
    });
  }

  return results.sort((a, b) => b.weaknessScore - a.weaknessScore);
}

export function formatDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeDailyTrends(
  sessions: SessionRecord[],
  maxPoints = 10
): DailyTrendPoint[] {
  if (sessions.length === 0) return [];

  // Group by date, or if all on same day show per-session progression for clear chart visibility
  const byDay = new Map<
    string,
    { count: number; correct: number; totalMs: number; label: string }
  >();

  const sorted = [...sessions].sort((a, b) => a.finishedAt - b.finishedAt);
  for (const s of sorted) {
    const key = formatDateKey(s.finishedAt);
    const prev = byDay.get(key) ?? {
      count: 0,
      correct: 0,
      totalMs: 0,
      label: key.slice(5),
    };
    prev.count += s.totalQuestions;
    prev.correct += s.correctCount;
    prev.totalMs += s.avgMs * s.totalQuestions;
    byDay.set(key, prev);
  }

  if (byDay.size >= 3) {
    return Array.from(byDay.entries())
      .slice(-maxPoints)
      .map(([dateKey, d]) => ({
        dateKey,
        label: d.label,
        count: d.count,
        accuracyPct: Math.round((d.correct / Math.max(1, d.count)) * 100),
        avgSec: Number((d.totalMs / Math.max(1, d.count) / 1000).toFixed(2)),
      }));
  }

  // When only 1-2 distinct days exist, plot each recent session so trends are immediately visible
  return sorted.slice(-maxPoints).map((s, idx) => ({
    dateKey: s.id,
    label: `第${idx + 1}次`,
    count: s.totalQuestions,
    accuracyPct: Math.round(s.accuracy * 100),
    avgSec: Number((s.avgMs / 1000).toFixed(2)),
  }));
}

export function computeTodayProgress(
  sessions: SessionRecord[],
  plan: AIStagePlan,
  nowTs: number = Date.now()
): TodayProgress {
  const todayKey = formatDateKey(nowTs);
  const todaySessions = sessions.filter(
    (s) => formatDateKey(s.finishedAt) === todayKey
  );

  let completedQuestions = 0;
  let correctCount = 0;
  let totalMs = 0;

  for (const s of todaySessions) {
    completedQuestions += s.totalQuestions;
    correctCount += s.correctCount;
    totalMs += s.avgMs * s.totalQuestions;
  }

  const accuracy = completedQuestions > 0 ? correctCount / completedQuestions : 0;
  const avgMs =
    completedQuestions > 0 ? Math.round(totalMs / completedQuestions) : 0;

  const volumeMet = completedQuestions >= plan.daily_questions;
  const accuracyMet =
    completedQuestions > 0 && accuracy >= plan.target_accuracy;
  const speedMet = completedQuestions > 0 && avgMs <= plan.target_avg_ms;

  return {
    completedQuestions,
    dailyTarget: plan.daily_questions,
    accuracy,
    avgMs,
    volumeMet,
    accuracyMet,
    speedMet,
    isStageGoalMet: volumeMet && accuracyMet && speedMet,
  };
}

/**
 * Offline placement recommendation right after completing the 20-question Placement Test.
 * Allows immediate personalized starter plan even before user connects an AI key.
 */
export function computePlacementRecommendation(records: AttemptRecord[]): {
  estimatedLevel: LevelId;
  recommendedPlan: AIStagePlan;
} {
  const levelScores = LEVEL_CATALOG.map((lvl) => {
    const subset = records.filter((r) => r.level === lvl.id);
    const total = subset.length;
    const correct = subset.filter((r) => r.isCorrect).length;
    const accuracy = total > 0 ? correct / total : 0;
    const avgMs =
      total > 0
        ? subset.reduce((sum, r) => sum + r.durationMs, 0) / total
        : 9999;
    return { level: lvl.id, accuracy, avgMs, total };
  });

  // Find the first level where accuracy < 85% or avgMs > 4500ms
  let targetLevel: LevelId = 'L6';
  for (const ls of levelScores) {
    if (ls.total > 0 && (ls.accuracy < 0.85 || ls.avgMs > 4500)) {
      targetLevel = ls.level;
      break;
    }
  }

  const tagStats = computeTagStats(records);
  const weakestTags = tagStats.slice(0, 4);
  let weights: TagWeight[];

  if (weakestTags.length >= 2) {
    const raw: TagWeight[] = weakestTags.map((t, idx) => ({
      tag: t.tag,
      weight: Math.max(0.15, 0.4 - idx * 0.08),
    }));
    weights = normalizeWeights(raw);
  } else {
    const lvlInfo =
      LEVEL_CATALOG.find((l) => l.id === targetLevel) ?? LEVEL_CATALOG[0];
    weights = normalizeWeights(
      lvlInfo.tags.map((tag) => ({ tag, weight: 1 / lvlInfo.tags.length }))
    );
  }

  const lvlTitle =
    LEVEL_CATALOG.find((l) => l.id === targetLevel)?.title ?? '核心口算夯实';

  return {
    estimatedLevel: targetLevel,
    recommendedPlan: {
      stage_name: `${targetLevel} · ${lvlTitle}专项强化`,
      daily_questions: 25,
      target_accuracy: 0.92,
      target_avg_ms: targetLevel === 'L1' || targetLevel === 'L2' ? 2800 : 4200,
      weights,
    },
  };
}

export interface ErrorPatternBreakdownItem {
  pattern: ErrorPatternId;
  label: string;
  count: number;
  sharePct: number;
  sampleExpression: string;
  sampleTrace: string;
}

export interface MultiSessionReview {
  sessionCount: number;
  totalQuestions: number;
  overallAccuracyPct: number;
  overallAvgMs: number;
  earlierAccuracyPct: number;
  recentAccuracyPct: number;
  accuracyDeltaPct: number;
  earlierAvgMs: number;
  recentAvgMs: number;
  speedDeltaMs: number; // Negative means faster in recent practice
  p50Ms: number;
  p90Ms: number;
  stabilityRatio: number;
  avgFirstKeyMs: number;
  avgTypingMs: number;
  thinkSharePct: number;
  backspaceRatePct: number;
  selfCorrectedCount: number;
  autoJudgeRatePct: number;
  fatigueAccuracyDeltaPct: number;
  fatigueMsDelta: number;
  speedAccuracyStyle: 'impulsive' | 'hesitant' | 'steady';
  wrongAvgMs: number;
  correctAvgMs: number;
  errorBreakdown: ErrorPatternBreakdownItem[];
  insights: string[];
}

export function computeMultiSessionReview(
  sessions: SessionRecord[]
): MultiSessionReview {
  const sortedSessions = [...sessions].sort(
    (a, b) => a.finishedAt - b.finishedAt
  );
  const attempts = flattenAttempts(sortedSessions);
  const totalQuestions = attempts.length;

  if (totalQuestions === 0) {
    return {
      sessionCount: 0,
      totalQuestions: 0,
      overallAccuracyPct: 0,
      overallAvgMs: 0,
      earlierAccuracyPct: 0,
      recentAccuracyPct: 0,
      accuracyDeltaPct: 0,
      earlierAvgMs: 0,
      recentAvgMs: 0,
      speedDeltaMs: 0,
      p50Ms: 0,
      p90Ms: 0,
      stabilityRatio: 1,
      avgFirstKeyMs: 0,
      avgTypingMs: 0,
      thinkSharePct: 0,
      backspaceRatePct: 0,
      selfCorrectedCount: 0,
      autoJudgeRatePct: 0,
      fatigueAccuracyDeltaPct: 0,
      fatigueMsDelta: 0,
      speedAccuracyStyle: 'steady',
      wrongAvgMs: 0,
      correctAvgMs: 0,
      errorBreakdown: [],
      insights: [],
    };
  }

  const totalCorrect = attempts.filter((r) => r.isCorrect).length;
  const overallAccuracyPct = Math.round((totalCorrect / totalQuestions) * 100);
  const overallAvgMs = Math.round(
    attempts.reduce((s, r) => s + r.durationMs, 0) / totalQuestions
  );

  // Split chronologically into earlier vs recent cohorts
  let earlierRecords: AttemptRecord[] = [];
  let recentRecords: AttemptRecord[] = [];
  if (sortedSessions.length >= 2) {
    const mid = Math.max(1, Math.floor(sortedSessions.length / 2));
    earlierRecords = flattenAttempts(sortedSessions.slice(0, mid));
    recentRecords = flattenAttempts(sortedSessions.slice(mid));
  } else {
    const mid = Math.max(1, Math.floor(attempts.length / 2));
    earlierRecords = attempts.slice(0, mid);
    recentRecords = attempts.slice(mid);
  }
  if (recentRecords.length === 0) recentRecords = earlierRecords;

  const calcStats = (list: AttemptRecord[]) => {
    const acc =
      list.length > 0
        ? Math.round(
            (list.filter((r) => r.isCorrect).length / list.length) * 100
          )
        : 0;
    const ms =
      list.length > 0
        ? Math.round(list.reduce((s, r) => s + r.durationMs, 0) / list.length)
        : 0;
    return { acc, ms };
  };

  const earlierStats = calcStats(earlierRecords);
  const recentStats = calcStats(recentRecords);
  const accuracyDeltaPct = recentStats.acc - earlierStats.acc;
  const speedDeltaMs = recentStats.ms - earlierStats.ms;

  const durations = attempts.map((r) => r.durationMs).sort((a, b) => a - b);
  const p50Ms = Math.round(percentile(durations, 0.5));
  const p90Ms = Math.round(percentile(durations, 0.9));
  const stabilityRatio =
    p50Ms > 0 ? Number((p90Ms / p50Ms).toFixed(2)) : 1;

  // Think vs typing split across records with keystroke timing
  const timedRecords = attempts.filter(
    (r) => typeof r.firstKeyMs === 'number' && Number.isFinite(r.firstKeyMs)
  );
  let avgFirstKeyMs = 0;
  let avgTypingMs = 0;
  let thinkSharePct = 0;
  if (timedRecords.length > 0) {
    avgFirstKeyMs = Math.round(
      timedRecords.reduce((s, r) => s + (r.firstKeyMs ?? 0), 0) /
        timedRecords.length
    );
    avgTypingMs = Math.round(
      timedRecords.reduce(
        (s, r) =>
          s +
          (r.typingDurationMs ??
            Math.max(0, r.durationMs - (r.firstKeyMs ?? 0))),
        0
      ) / timedRecords.length
    );
    const totalPhaseMs = avgFirstKeyMs + avgTypingMs;
    thinkSharePct =
      totalPhaseMs > 0 ? Math.round((avgFirstKeyMs / totalPhaseMs) * 100) : 0;
  }

  const editedCount = attempts.filter(
    (r) =>
      r.selfCorrected ||
      (r.backspaceCount ?? 0) > 0 ||
      (r.clearCount ?? 0) > 0
  ).length;
  const backspaceRatePct = Math.round((editedCount / totalQuestions) * 100);
  const selfCorrectedCount = attempts.filter(
    (r) =>
      r.isCorrect &&
      (r.selfCorrected || (r.backspaceCount ?? 0) > 0 || (r.clearCount ?? 0) > 0)
  ).length;
  const autoJudgeCount = attempts.filter((r) => r.submitMode === 'auto').length;
  const autoJudgeRatePct =
    timedRecords.length > 0
      ? Math.round((autoJudgeCount / timedRecords.length) * 100)
      : 0;

  // Within-session endurance (first 30% vs last 30% of each session >= 6 Qs)
  const startBuckets: AttemptRecord[] = [];
  const endBuckets: AttemptRecord[] = [];
  for (const s of sortedSessions) {
    if (s.records.length < 6) continue;
    const chunk = Math.max(2, Math.floor(s.records.length * 0.3));
    startBuckets.push(...s.records.slice(0, chunk));
    endBuckets.push(...s.records.slice(-chunk));
  }
  const startPerf = calcStats(startBuckets);
  const endPerf = calcStats(endBuckets);
  const fatigueAccuracyDeltaPct =
    startBuckets.length > 0 ? endPerf.acc - startPerf.acc : 0;
  const fatigueMsDelta =
    startBuckets.length > 0 ? endPerf.ms - startPerf.ms : 0;

  // Wrong vs correct speed profile
  const correctList = attempts.filter((r) => r.isCorrect);
  const wrongList = attempts.filter((r) => !r.isCorrect);
  const correctAvgMs =
    correctList.length > 0
      ? Math.round(
          correctList.reduce((s, r) => s + r.durationMs, 0) / correctList.length
        )
      : overallAvgMs;
  const wrongAvgMs =
    wrongList.length > 0
      ? Math.round(
          wrongList.reduce((s, r) => s + r.durationMs, 0) / wrongList.length
        )
      : 0;

  let speedAccuracyStyle: MultiSessionReview['speedAccuracyStyle'] = 'steady';
  if (
    wrongList.length >= 2 &&
    correctAvgMs > 0 &&
    ((wrongAvgMs > 0 && wrongAvgMs < correctAvgMs * 0.85) ||
      (overallAccuracyPct < 85 &&
        backspaceRatePct < 10 &&
        avgFirstKeyMs > 0 &&
        avgFirstKeyMs < 950))
  ) {
    speedAccuracyStyle = 'impulsive';
  } else if (
    backspaceRatePct >= 18 ||
    selfCorrectedCount >= Math.max(2, totalQuestions * 0.12) ||
    stabilityRatio >= 2.2
  ) {
    speedAccuracyStyle = 'hesitant';
  }

  // Error pattern distribution
  const errBuckets = new Map<
    ErrorPatternId,
    { count: number; sample: AttemptRecord }
  >();
  for (const w of wrongList) {
    const pattern =
      w.errorPattern ?? classifyErrorPattern(w.userInput, w.correctAnswer);
    const prev = errBuckets.get(pattern);
    if (!prev) {
      errBuckets.set(pattern, { count: 1, sample: w });
    } else {
      prev.count += 1;
      prev.sample = w; // keep latest representative sample
    }
  }
  const errorBreakdown: ErrorPatternBreakdownItem[] = Array.from(
    errBuckets.entries()
  )
    .map(([pattern, data]) => ({
      pattern,
      label: ERROR_PATTERN_LABELS[pattern],
      count: data.count,
      sharePct: Math.round((data.count / Math.max(1, wrongList.length)) * 100),
      sampleExpression: data.sample.expression,
      sampleTrace: formatInputPathTrace(data.sample),
    }))
    .sort((a, b) => b.count - a.count);

  // Actionable Chinese retrospective insights
  const insights: string[] = [];
  if (sortedSessions.length >= 2) {
    const accSign = accuracyDeltaPct >= 0 ? `+${accuracyDeltaPct}` : `${accuracyDeltaPct}`;
    const spdStr =
      speedDeltaMs <= -100
        ? `提速 ${(Math.abs(speedDeltaMs) / 1000).toFixed(2)}s/题`
        : speedDeltaMs >= 100
          ? `放慢 ${(speedDeltaMs / 1000).toFixed(2)}s/题`
          : '速度基本持平';
    insights.push(
      `跨 ${sortedSessions.length} 次对比：近期正确率 ${recentStats.acc}%（较前期 ${accSign}%），平均反应 ${spdStr}，P90/P50 波动比 ${stabilityRatio}×。`
    );
  } else {
    insights.push(
      `本次共作答 ${totalQuestions} 题，正确率 ${overallAccuracyPct}%，中位耗时 ${(p50Ms / 1000).toFixed(2)}s（P90 ${(p90Ms / 1000).toFixed(2)}s）。`
    );
  }

  if (speedAccuracyStyle === 'impulsive') {
    insights.push(
      `错题平均耗时 ${(wrongAvgMs / 1000).toFixed(2)}s 低于做对题 ${(correctAvgMs / 1000).toFixed(2)}s，属于「抢答冲动型」失误，建议首键先确认进退位/小数点再落键。`
    );
  } else if (speedAccuracyStyle === 'hesitant') {
    insights.push(
      `修改/卡顿特征明显（退格修正率 ${backspaceRatePct}%，自纠成功 ${selfCorrectedCount} 题），建议先在脑中算定十位再依次按键。`
    );
  } else if (avgFirstKeyMs > 0) {
    insights.push(
      `心算节奏稳健：平均先思考 ${(avgFirstKeyMs / 1000).toFixed(2)}s（占 ${thinkSharePct}%）再连贯键入 ${(avgTypingMs / 1000).toFixed(2)}s，失误率低。`
    );
  }

  if (errorBreakdown.length > 0) {
    const top = errorBreakdown[0];
    insights.push(
      `首要错因是「${top.label}」（占 ${top.sharePct}%，如 ${top.sampleExpression} → ${top.sampleTrace}），可优先针对该模式学习速算口诀。`
    );
  }

  if (fatigueAccuracyDeltaPct <= -10 || fatigueMsDelta >= 450) {
    insights.push(
      `单组后半程耐力波动：后 30% 题正确率变化 ${fatigueAccuracyDeltaPct}%、耗时增加 ${(fatigueMsDelta / 1000).toFixed(2)}s，建议控制单组 10–15 题并保持节奏。`
    );
  }

  return {
    sessionCount: sortedSessions.length,
    totalQuestions,
    overallAccuracyPct,
    overallAvgMs,
    earlierAccuracyPct: earlierStats.acc,
    recentAccuracyPct: recentStats.acc,
    accuracyDeltaPct,
    earlierAvgMs: earlierStats.ms,
    recentAvgMs: recentStats.ms,
    speedDeltaMs,
    p50Ms,
    p90Ms,
    stabilityRatio,
    avgFirstKeyMs,
    avgTypingMs,
    thinkSharePct,
    backspaceRatePct,
    selfCorrectedCount,
    autoJudgeRatePct,
    fatigueAccuracyDeltaPct,
    fatigueMsDelta,
    speedAccuracyStyle,
    wrongAvgMs,
    correctAvgMs,
    errorBreakdown,
    insights,
  };
}

export function buildDiagnosisPayload(
  sessions: SessionRecord[],
  currentPlan: AIStagePlan
) {
  const recentSessions = sessions.slice(-15);
  const records = flattenAttempts(recentSessions);
  const tagStats = computeTagStats(records);
  const multiReview = computeMultiSessionReview(sessions);

  const mistakes = records
    .filter((r) => !r.isCorrect)
    .slice(-15)
    .map((m) => {
      const pattern =
        m.errorPattern ?? classifyErrorPattern(m.userInput, m.correctAnswer);
      return {
        expression: m.expression,
        userInput: m.userInput || '(未作答)',
        correctAnswer: m.correctAnswer,
        durationMs: m.durationMs,
        firstKeyMs: m.firstKeyMs,
        backspaceCount: m.backspaceCount ?? 0,
        inputPathTrace: formatInputPathTrace(m),
        errorPattern: ERROR_PATTERN_LABELS[pattern],
        tag: m.primaryTag,
        tagLabel: TAG_CATALOG[m.primaryTag]?.label ?? m.primaryTag,
      };
    });

  const selfCorrectedExamples = records
    .filter(
      (r) =>
        r.isCorrect &&
        (r.selfCorrected ||
          (r.backspaceCount ?? 0) > 0 ||
          (r.clearCount ?? 0) > 0)
    )
    .slice(-6)
    .map((r) => ({
      expression: r.expression,
      durationMs: r.durationMs,
      firstKeyMs: r.firstKeyMs,
      inputPathTrace: formatInputPathTrace(r),
      tagLabel: TAG_CATALOG[r.primaryTag]?.label ?? r.primaryTag,
    }));

  const slowCorrect = records
    .filter((r) => r.isCorrect)
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, 8)
    .map((m) => ({
      expression: m.expression,
      durationMs: m.durationMs,
      firstKeyMs: m.firstKeyMs,
      inputPathTrace: formatInputPathTrace(m),
      tag: m.primaryTag,
      tagLabel: TAG_CATALOG[m.primaryTag]?.label ?? m.primaryTag,
    }));

  const perSessionHistory = recentSessions.slice(-10).map((s) => {
    const edited = s.records.filter(
      (r) => r.selfCorrected || (r.backspaceCount ?? 0) > 0
    ).length;
    return {
      date: formatDateKey(s.finishedAt),
      mode: s.mode,
      count: s.totalQuestions,
      accuracy: Number(s.accuracy.toFixed(3)),
      avgMs: s.avgMs,
      backspaceRatePct:
        s.records.length > 0 ? Math.round((edited / s.records.length) * 100) : 0,
    };
  });

  const totalAttempts = records.length;
  const totalCorrect = records.filter((r) => r.isCorrect).length;
  const overallAccuracy =
    totalAttempts > 0 ? Number((totalCorrect / totalAttempts).toFixed(3)) : 0;
  const overallAvgMs =
    totalAttempts > 0
      ? Math.round(
          records.reduce((acc, r) => acc + r.durationMs, 0) / totalAttempts
        )
      : 0;

  return {
    current_stage: currentPlan.stage_name,
    summary: {
      sessions_analyzed: recentSessions.length,
      total_questions: totalAttempts,
      overall_accuracy: overallAccuracy,
      overall_avg_ms: overallAvgMs,
    },
    multi_session_retrospective: {
      sessionCount: multiReview.sessionCount,
      earlierAccuracyPct: multiReview.earlierAccuracyPct,
      recentAccuracyPct: multiReview.recentAccuracyPct,
      accuracyDeltaPct: multiReview.accuracyDeltaPct,
      earlierAvgMs: multiReview.earlierAvgMs,
      recentAvgMs: multiReview.recentAvgMs,
      speedDeltaMs: multiReview.speedDeltaMs,
      p50Ms: multiReview.p50Ms,
      p90Ms: multiReview.p90Ms,
      stabilityRatio: multiReview.stabilityRatio,
      fatigueAccuracyDeltaPct: multiReview.fatigueAccuracyDeltaPct,
      insights: multiReview.insights,
    },
    input_habit_profile: {
      speedAccuracyStyle: multiReview.speedAccuracyStyle,
      avgFirstKeyMs: multiReview.avgFirstKeyMs,
      avgTypingMs: multiReview.avgTypingMs,
      thinkSharePct: multiReview.thinkSharePct,
      backspaceRatePct: multiReview.backspaceRatePct,
      selfCorrectedCount: multiReview.selfCorrectedCount,
      wrongAvgMs: multiReview.wrongAvgMs,
      correctAvgMs: multiReview.correctAvgMs,
    },
    error_cause_breakdown: multiReview.errorBreakdown,
    per_session_history: perSessionHistory,
    tag_stats: tagStats.map((t) => ({
      tag: t.tag,
      label: t.label,
      level: t.level,
      count: t.total,
      accuracy: Number(t.accuracy.toFixed(3)),
      recent_accuracy: Number(t.recentAccuracy.toFixed(3)),
      avg_ms: t.avgMs,
      p50_ms: t.p50Ms,
      hesitation_rate: Number(t.hesitationRate.toFixed(2)),
      trend: t.trend,
    })),
    typical_mistakes: mistakes,
    self_corrected_examples: selfCorrectedExamples,
    slowest_correct: slowCorrect,
  };
}

/**
 * Extract deduplicated pending review items from local history using median latency
 * per tag (mean if <3 samples) and spaced-repetition priority scoring.
 * Items mastered later (lastTimestamp <= resolvedReviewMap[expression]) are automatically removed.
 */
export function extractReviewQueue(
  sessions: SessionRecord[],
  resolvedReviewMap: Record<string, number> = {}
): ReviewItem[] {
  const attempts = flattenAttempts(sessions);
  if (attempts.length === 0) return [];

  // Compute median (or mean for 2 samples) duration per primaryTag
  const tagDurations = new Map<TagId, number[]>();
  for (const a of attempts) {
    const arr = tagDurations.get(a.primaryTag);
    if (arr) {
      arr.push(a.durationMs);
    } else {
      tagDurations.set(a.primaryTag, [a.durationMs]);
    }
  }

  const tagAvgMap = new Map<TagId, { baselineMs: number; count: number }>();
  for (const [tag, list] of tagDurations.entries()) {
    const sortedDur = [...list].sort((x, y) => x - y);
    const baselineMs =
      sortedDur.length >= 3
        ? Math.round(percentile(sortedDur, 0.5))
        : Math.round(
            sortedDur.reduce((sum, v) => sum + v, 0) / sortedDur.length
          );
    tagAvgMap.set(tag, {
      baselineMs,
      count: sortedDur.length,
    });
  }

  const itemMap = new Map<string, ReviewItem>();
  // Walk chronologically so latest attempts update timestamps & paths cleanly
  const sorted = [...attempts].sort((a, b) => a.timestamp - b.timestamp);
  const referenceNow = sorted[sorted.length - 1]?.timestamp ?? Date.now();

  for (const a of sorted) {
    const tagStat = tagAvgMap.get(a.primaryTag);
    const baselineMs = tagStat?.baselineMs ?? a.durationMs;
    const isWrong = !a.isCorrect;
    const isSlow =
      (tagStat?.count ?? 0) >= 2 &&
      baselineMs > 0 &&
      a.durationMs > baselineMs * 1.5;

    if (!isWrong && !isSlow) continue;

    const resolvedAt = resolvedReviewMap[a.expression] ?? 0;
    if (a.timestamp <= resolvedAt) continue;

    const errPattern = isWrong
      ? a.errorPattern ?? classifyErrorPattern(a.userInput, a.correctAnswer)
      : undefined;
    const hasHesitation = Boolean(
      a.selfCorrected || (a.backspaceCount ?? 0) > 0 || (a.clearCount ?? 0) > 0
    );

    const existing = itemMap.get(a.expression);
    if (!existing) {
      itemMap.set(a.expression, {
        expression: a.expression,
        correctAnswer: a.correctAnswer,
        level: a.level,
        primaryTag: a.primaryTag,
        tags: a.tags,
        reason: isWrong && isSlow ? 'both' : isWrong ? 'wrong' : 'slow',
        lastTimestamp: a.timestamp,
        lastDurationMs: a.durationMs,
        tagAvgMs: baselineMs,
        lastUserInput: isWrong ? a.userInput : undefined,
        missCount: isWrong ? 1 : 0,
        selfCorrected: hasHesitation,
        lastInputPath: a.inputPath,
        lastErrorPattern: errPattern,
      });
    } else {
      let nextReason = existing.reason;
      if (
        (isWrong && existing.reason === 'slow') ||
        (isSlow && existing.reason === 'wrong') ||
        (isWrong && isSlow)
      ) {
        nextReason = 'both';
      }
      itemMap.set(a.expression, {
        ...existing,
        reason: nextReason,
        lastTimestamp: Math.max(existing.lastTimestamp, a.timestamp),
        lastDurationMs: Math.max(existing.lastDurationMs, a.durationMs),
        tagAvgMs: baselineMs,
        lastUserInput: isWrong ? a.userInput : existing.lastUserInput,
        missCount: (existing.missCount ?? 0) + (isWrong ? 1 : 0),
        selfCorrected: existing.selfCorrected || hasHesitation,
        lastInputPath: a.inputPath ?? existing.lastInputPath,
        lastErrorPattern: errPattern ?? existing.lastErrorPattern,
      });
    }
  }

  const items = Array.from(itemMap.values()).map((item) => {
    const baseReason =
      item.reason === 'both' ? 120 : item.reason === 'wrong' ? 80 : 30;
    const missBonus = (item.missCount ?? 0) * 18;
    const ratio = item.tagAvgMs > 0 ? item.lastDurationMs / item.tagAvgMs : 1;
    const slowBonus = Math.min(25, Math.max(0, (ratio - 1) * 12));
    const hesBonus = item.selfCorrected ? 10 : 0;
    const hoursAgo = Math.max(0, (referenceNow - item.lastTimestamp) / 3600000);
    const forgettingFactor = 1 + 0.12 * Math.log2(1 + hoursAgo);
    return {
      ...item,
      priorityScore: Number(
        (
          (baseReason + missBonus + slowBonus + hesBonus) *
          forgettingFactor
        ).toFixed(2)
      ),
    };
  });

  return items.sort((a, b) => {
    const rank = (r: ReviewItem['reason']) =>
      r === 'both' ? 3 : r === 'wrong' ? 2 : 1;
    const diff = rank(b.reason) - rank(a.reason);
    if (diff !== 0) return diff;
    const pDiff = (b.priorityScore ?? 0) - (a.priorityScore ?? 0);
    if (Math.abs(pDiff) > 0.01) return pDiff;
    return b.lastTimestamp - a.lastTimestamp;
  });
}

/**
 * Convert up to maxCount (default 15) pending ReviewItems into Question objects
 * for targeted elimination training.
 */
export function buildReviewQuestions(
  queue: ReviewItem[],
  maxCount = 15
): Question[] {
  return queue.slice(0, maxCount).map((item, idx) => ({
    id: `rev_${Date.now().toString(36)}_${idx}`,
    expression: item.expression,
    answer: item.correctAnswer,
    level: item.level,
    primaryTag: item.primaryTag,
    tags: item.tags,
    hasDecimal: item.expression.includes('.') || item.correctAnswer.includes('.'),
  }));
}

export interface DiagnosisEligibility {
  canGenerateNew: boolean;
  canOverwrite: boolean;
  reason: 'no_sessions' | 'first_diagnosis' | 'has_new_practice' | 'no_new_practice';
  newSessionsCount: number;
  newQuestionsCount: number;
  totalSessions: number;
  totalQuestions: number;
  latestSessionAt: number;
  hint: string;
}

export function computeDiagnosisEligibility(
  sessions: SessionRecord[],
  latestDiagnosis: AIDiagnosisResult | null
): DiagnosisEligibility {
  const totalSessions = sessions.length;
  const totalQuestions = sessions.reduce(
    (sum, s) => sum + (s.totalQuestions || s.records.length || 0),
    0
  );
  const latestSessionAt = sessions.reduce(
    (max, s) => Math.max(max, s.finishedAt || s.startedAt || 0),
    0
  );

  if (totalSessions === 0) {
    return {
      canGenerateNew: false,
      canOverwrite: false,
      reason: 'no_sessions',
      newSessionsCount: 0,
      newQuestionsCount: 0,
      totalSessions: 0,
      totalQuestions: 0,
      latestSessionAt: 0,
      hint: '尚未完成任何训练或测评。请先完成至少 1 组心算练习，再生成 AI 深度诊断。',
    };
  }

  if (!latestDiagnosis) {
    return {
      canGenerateNew: true,
      canOverwrite: false,
      reason: 'first_diagnosis',
      newSessionsCount: totalSessions,
      newQuestionsCount: totalQuestions,
      totalSessions,
      totalQuestions,
      latestSessionAt,
      hint: `已累计 ${totalSessions} 组练习（${totalQuestions} 题），可生成首份 AI 深度诊断档案。`,
    };
  }

  const baselineTime =
    latestDiagnosis.sourceLastSessionAt ?? latestDiagnosis.createdAt;
  const newSessions = sessions.filter(
    (s) => (s.finishedAt || s.startedAt || 0) > baselineTime
  );

  let newSessionsCount = newSessions.length;
  let newQuestionsCount = newSessions.reduce(
    (sum, s) => sum + (s.totalQuestions || s.records.length || 0),
    0
  );

  if (
    newSessionsCount === 0 &&
    typeof latestDiagnosis.sourceSessionCount === 'number' &&
    totalSessions > latestDiagnosis.sourceSessionCount
  ) {
    newSessionsCount = totalSessions - latestDiagnosis.sourceSessionCount;
    if (typeof latestDiagnosis.sourceTotalQuestions === 'number') {
      newQuestionsCount = Math.max(
        0,
        totalQuestions - latestDiagnosis.sourceTotalQuestions
      );
    }
  }

  if (newSessionsCount > 0) {
    return {
      canGenerateNew: true,
      canOverwrite: false,
      reason: 'has_new_practice',
      newSessionsCount,
      newQuestionsCount,
      totalSessions,
      totalQuestions,
      latestSessionAt,
      hint: `上次诊断后新增 ${newSessionsCount} 组练习${
        newQuestionsCount > 0 ? `（${newQuestionsCount} 题）` : ''
      }，可生成新一期阶段诊断。`,
    };
  }

  return {
    canGenerateNew: false,
    canOverwrite: true,
    reason: 'no_new_practice',
    newSessionsCount: 0,
    newQuestionsCount: 0,
    totalSessions,
    totalQuestions,
    latestSessionAt,
    hint: '自上次诊断后尚无新的训练记录，为避免生成重复档案已暂停新建；完成新练习即可再次归档，或使用“覆盖重算”刷新当前档案。',
  };
}


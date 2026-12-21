import Decimal from 'decimal.js';
import type {
  AIDiagnosisResult,
  AIStagePlan,
  AttemptRecord,
  CoachRecommendationState,
  CoachTagRecommendation,
  DailyCheckinRecord,
  DiagnosisScope,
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

export const TAG_EXPECTED_MS: Record<TagId, number> = {
  add_20_no_carry: 1400,
  add_20_carry: 2000,
  sub_20_no_borrow: 1500,
  sub_20_borrow: 2200,
  add_100_no_carry: 2000,
  add_100_carry: 2900,
  sub_100_no_borrow: 2100,
  sub_100_borrow: 3200,
  mul_table: 1800,
  div_table: 2100,
  mul_tens: 2400,
  div_tens: 2600,
  mul_2x1: 3500,
  add_sub_3digit: 4200,
  mul_2x2: 5800,
  div_multi: 4400,
  dec_add_sub_1dp: 3000,
  dec_mul_int: 3600,
  dec_mul_dec_1dp: 4600,
  dec_div_exact: 3800,
  mixed_int_dec_add_sub: 4400,
  mixed_int_dec_mul_div: 4800,
  mixed_two_step: 6200,
};

export const TAG_PREREQUISITES: Partial<Record<TagId, TagId[]>> = {
  add_100_carry: ['add_20_carry'],
  sub_100_borrow: ['sub_20_borrow'],
  add_sub_3digit: ['add_100_carry', 'sub_100_borrow'],
  mul_2x1: ['mul_table', 'add_100_carry'],
  mul_2x2: ['mul_2x1', 'add_sub_3digit'],
  div_multi: ['div_table', 'sub_100_borrow'],
  dec_add_sub_1dp: ['add_100_carry', 'sub_100_borrow'],
  dec_mul_int: ['mul_2x1', 'mul_table'],
  dec_mul_dec_1dp: ['dec_mul_int'],
  dec_div_exact: ['div_table', 'div_tens'],
  mixed_int_dec_add_sub: ['dec_add_sub_1dp'],
  mixed_int_dec_mul_div: ['dec_mul_int', 'dec_div_exact'],
  mixed_two_step: ['mixed_int_dec_add_sub', 'mixed_int_dec_mul_div'],
};

export const ERROR_PATTERN_LABELS: Record<ErrorPatternId, string> = {
  carry_borrow_10: '进退位/借一偏差',
  ones_digit_slip: '尾数或口诀微差',
  decimal_shift: '小数点错位',
  digit_transposition: '数字顺位写反',
  incomplete_input: '未输完/直接跳过',
  other_calc_error: '分步运算偏差',
};

export const ERROR_PATTERN_SHORT_CODES: Record<ErrorPatternId, string> = {
  carry_borrow_10: 'cb10',
  ones_digit_slip: 'ones',
  decimal_shift: 'dec',
  digit_transposition: 'swap',
  incomplete_input: 'inc',
  other_calc_error: 'calc',
};

export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  let cjkCount = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkCount += 1;
    }
  }
  const otherCount = text.length - cjkCount;
  return Math.max(1, Math.ceil(cjkCount * 1.35 + otherCount * 0.32));
}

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
  correctAnswer: string,
  expression?: string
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

    // Multiplication table slip off by one factor (e.g. 7 × 8 -> 48 or 64)
    if (expression && !hasDecimal) {
      const mulMatch = expression.match(/^(\d+)\s*×\s*(\d+)$/);
      if (mulMatch) {
        const fa = Number(mulMatch[1]);
        const fb = Number(mulMatch[2]);
        if (diff.equals(fa) || diff.equals(fb)) {
          return 'ones_digit_slip';
        }
      }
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

export function formatCompactAttemptRecord(rec: AttemptRecord): string {
  const dur = `${(Math.max(0, rec.durationMs) / 1000).toFixed(1)}s`;
  const fk =
    typeof rec.firstKeyMs === 'number' && Number.isFinite(rec.firstKeyMs)
      ? `|fk${(Math.max(0, rec.firstKeyMs) / 1000).toFixed(1)}`
      : '';
  const del =
    typeof rec.backspaceCount === 'number' && rec.backspaceCount > 0
      ? `|del${rec.backspaceCount}`
      : '';

  if (rec.isCorrect) {
    return `${rec.primaryTag}|${rec.expression}=${rec.correctAnswer}|${dur}${fk}${del}`;
  }

  const pattern =
    rec.errorPattern ??
    classifyErrorPattern(rec.userInput, rec.correctAnswer, rec.expression);
  const code = ERROR_PATTERN_SHORT_CODES[pattern] ?? 'calc';
  const input = rec.userInput.trim() || '_';
  return `${rec.primaryTag}|${rec.expression}=${rec.correctAnswer}≠${input}|${dur}${fk}${del}|${code}`;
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
  expectedMs: number;
  speedRatio: number;
  stabilityRatio: number;
  confidence: 'low' | 'medium' | 'high';
  errorCount: number;
  dominantErrorPattern?: ErrorPatternId;
  daysSinceLastPractice: number;
  priorityReason: string;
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

export function getExpectedMsForTag(tag: TagId): number {
  const info = TAG_CATALOG[tag];
  return TAG_EXPECTED_MS[tag] ?? LEVEL_EXPECTED_MS[info?.level ?? 'L2'] ?? 3200;
}

export function getWinsorizedDurationMs(
  durationMs: number,
  tag: TagId
): number {
  const expectedMs = getExpectedMsForTag(tag);
  const cap = Math.max(15000, Math.round(expectedMs * 4.5));
  return Math.min(Math.max(120, durationMs), cap);
}

export function computeTagStats(
  records: AttemptRecord[],
  referenceNow?: number
): TagPerformance[] {
  const buckets = new Map<TagId, AttemptRecord[]>();
  let latestGlobalTs = 0;

  for (const rec of records) {
    const tag = rec.primaryTag;
    if (!(tag in TAG_CATALOG)) continue;
    if (rec.timestamp > latestGlobalTs) latestGlobalTs = rec.timestamp;
    const list = buckets.get(tag);
    if (list) {
      list.push(rec);
    } else {
      buckets.set(tag, [rec]);
    }
  }

  const anchorTs =
    typeof referenceNow === 'number' && Number.isFinite(referenceNow)
      ? Math.max(referenceNow, latestGlobalTs)
      : latestGlobalTs;

  const results: TagPerformance[] = [];
  for (const [tag, rawList] of buckets.entries()) {
    const info = TAG_CATALOG[tag];
    const sorted = [...rawList].sort((a, b) => a.timestamp - b.timestamp);
    const total = sorted.length;
    const correct = sorted.filter((r) => r.isCorrect).length;
    const errorCount = total - correct;
    const accuracy = total > 0 ? correct / total : 0;

    const expectedMs = getExpectedMsForTag(tag);
    const winsorized = sorted.map((r) => getWinsorizedDurationMs(r.durationMs, tag));
    const sumMs = winsorized.reduce((acc, ms) => acc + ms, 0);
    const avgMs = total > 0 ? Math.round(sumMs / total) : 0;

    // Dual-decay (sequence + 7-day half-life time decay) Empirical Bayes accuracy
    let weightedCorrect = 0;
    let weightedTotal = 0;
    for (let i = 0; i < total; i += 1) {
      const ageDays = Math.max(0, (anchorTs - sorted[i].timestamp) / 86400000);
      const seqDecay = Math.pow(0.92, total - 1 - i);
      const timeDecay = Math.pow(0.5, ageDays / 7);
      const weight = seqDecay * timeDecay;
      weightedTotal += weight;
      if (sorted[i].isCorrect) weightedCorrect += weight;
    }
    const priorWeight = 1.8;
    const priorMean = 0.85;
    const bayesianAcc =
      (weightedCorrect + priorWeight * priorMean) /
      (weightedTotal + priorWeight);

    const recentSlice = sorted.slice(-5);
    const recentAccuracy =
      recentSlice.length > 0
        ? recentSlice.filter((r) => r.isCorrect).length / recentSlice.length
        : accuracy;

    const durations = [...winsorized].sort((a, b) => a - b);
    const p50Ms = Math.round(percentile(durations, 0.5));
    const p75Ms = percentile(durations, 0.75);
    const p90Ms = Math.round(percentile(durations, 0.9));

    const firstKeys = sorted
      .map((r) => r.firstKeyMs)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const avgFirstKeyMs =
      firstKeys.length > 0
        ? Math.round(
            firstKeys.reduce(
              (s, v) => s + Math.min(v, Math.max(15000, expectedMs * 4.5)),
              0
            ) / firstKeys.length
          )
        : 0;

    const hesitationCount = sorted.filter(
      (r) =>
        r.selfCorrected ||
        (r.backspaceCount ?? 0) > 0 ||
        (r.clearCount ?? 0) > 0
    ).length;
    const hesitationRate = total > 0 ? hesitationCount / total : 0;

    const speedRatio =
      expectedMs > 0 ? Number((p50Ms / expectedMs).toFixed(2)) : 1;
    const stabilityRatio =
      p50Ms > 0 ? Number((p90Ms / p50Ms).toFixed(2)) : 1;
    const normLatency = Math.min(2.2, p75Ms / expectedMs);
    const confidence: TagPerformance['confidence'] =
      total < 3 ? 'low' : total < 8 ? 'medium' : 'high';

    const errCounts = new Map<ErrorPatternId, number>();
    for (const r of sorted) {
      if (r.isCorrect) continue;
      const pattern =
        r.errorPattern ??
        classifyErrorPattern(r.userInput, r.correctAnswer, r.expression);
      errCounts.set(pattern, (errCounts.get(pattern) ?? 0) + 1);
    }
    let dominantErrorPattern: ErrorPatternId | undefined;
    let maxErrCount = 0;
    for (const [pattern, cnt] of errCounts.entries()) {
      if (cnt > maxErrCount) {
        maxErrCount = cnt;
        dominantErrorPattern = pattern;
      }
    }

    const daysSinceLastPractice =
      total > 0
        ? Math.max(
            0,
            Number(((anchorTs - sorted[total - 1].timestamp) / 86400000).toFixed(1))
          )
        : 0;

    let trend: TagPerformance['trend'] = 'steady';
    if (total >= 4) {
      const mid = Math.floor(total / 2);
      const firstHalf = sorted.slice(0, mid);
      const secondHalf = sorted.slice(mid);
      const firstWinsor = winsorized.slice(0, mid);
      const secondWinsor = winsorized.slice(mid);
      const acc1 =
        firstHalf.filter((r) => r.isCorrect).length / firstHalf.length;
      const acc2 =
        secondHalf.filter((r) => r.isCorrect).length / secondHalf.length;
      const ms1 =
        firstWinsor.reduce((s, ms) => s + ms, 0) / firstWinsor.length;
      const ms2 =
        secondWinsor.reduce((s, ms) => s + ms, 0) / secondWinsor.length;
      const accDelta = acc2 - acc1;
      const speedGain = ms1 - ms2;
      const gainThreshold = Math.max(250, expectedMs * 0.12);
      if (accDelta >= 0.08 || (accDelta >= -0.02 && speedGain >= gainThreshold)) {
        trend = 'improving';
      } else if (accDelta <= -0.08 || speedGain <= -gainThreshold * 1.25) {
        trend = 'declining';
      }
    }

    const trendAdj = trend === 'declining' ? 6 : trend === 'improving' ? -4 : 0;
    const rawWeakness =
      (1 - bayesianAcc) * 100 +
      Math.max(0, normLatency - 0.85) * 26 +
      hesitationRate * 14 +
      Math.max(0, Math.min(2.5, stabilityRatio) - 1.5) * 8 +
      trendAdj;
    const sampleDampening = total === 1 && correct === 0 ? 0.85 : 1;
    const weaknessScore = Number(
      Math.max(0, rawWeakness * sampleDampening).toFixed(2)
    );

    const fluencyScore = Math.max(0, Math.min(1, 1.35 - normLatency * 0.45));
    const cleanBonus = Math.max(0, 1 - hesitationRate) * 8;
    let rawMastery = bayesianAcc * 70 + fluencyScore * 22 + cleanBonus;
    if (total < 3) {
      rawMastery = Math.min(rawMastery, 78 + total * 5);
    }
    const masteryScore = Math.max(0, Math.min(100, Math.round(rawMastery)));

    const accPct = Math.round(accuracy * 100);
    let priorityReason: string;
    if (errorCount > 0 && accuracy < 0.85) {
      priorityReason = dominantErrorPattern
        ? `正确率 ${accPct}%，「${ERROR_PATTERN_LABELS[dominantErrorPattern]}」最集中`
        : `正确率 ${accPct}%，错题相对偏多，需优先夯实准确度`;
    } else if (speedRatio >= 1.35) {
      priorityReason = `中位耗时达基线 ${speedRatio}×，适合用速算拆解提速`;
    } else if (hesitationRate >= 0.25) {
      priorityReason = `退格犹豫率 ${Math.round(hesitationRate * 100)}%，需稳定高位心算节奏`;
    } else if (trend === 'declining') {
      priorityReason = '近期发挥有所波动，建议专项巩固稳住手感';
    } else if (stabilityRatio >= 1.85) {
      priorityReason = `长尾耗时波动偏大（P90/P50=${stabilityRatio}×），消除临界卡点`;
    } else {
      priorityReason = `当前正确率 ${accPct}%，可继续压缩至 ${(expectedMs / 1000).toFixed(1)}s 内条件反射`;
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
      expectedMs,
      speedRatio,
      stabilityRatio,
      confidence,
      errorCount,
      ...(dominantErrorPattern ? { dominantErrorPattern } : {}),
      daysSinceLastPractice,
      priorityReason,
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
        ? subset.reduce(
            (sum, r) => sum + getWinsorizedDurationMs(r.durationMs, r.primaryTag),
            0
          ) / total
        : 9999;
    const expectedLevelMs = LEVEL_EXPECTED_MS[lvl.id] ?? 3200;
    return { level: lvl.id, accuracy, avgMs, expectedLevelMs, total };
  });

  // Find the first level where accuracy < 85% or avgMs exceeds 1.45× level baseline
  let targetLevel: LevelId = 'L6';
  for (const ls of levelScores) {
    if (
      ls.total > 0 &&
      (ls.accuracy < 0.85 || ls.avgMs > ls.expectedLevelMs * 1.45)
    ) {
      targetLevel = ls.level;
      break;
    }
  }

  const tagStats = computeTagStats(records);
  const weakestTags = tagStats.slice(0, 4);
  let weights: TagWeight[];

  if (weakestTags.length >= 2) {
    const raw: TagWeight[] = weakestTags.map((t) => ({
      tag: t.tag,
      weight: Math.max(5, t.weaknessScore),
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

  const weightedExpected = weights.reduce(
    (sum, w) => sum + getExpectedMsForTag(w.tag) * w.weight,
    0
  );
  const targetAvgMs = Math.max(
    1800,
    Math.min(5200, Math.round(weightedExpected * 1.12))
  );

  return {
    estimatedLevel: targetLevel,
    recommendedPlan: {
      stage_name: `${targetLevel} · ${lvlTitle}专项强化`,
      daily_questions: 25,
      target_accuracy: 0.92,
      target_avg_ms: targetAvgMs,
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
  earlierSpeedRatio: number;
  recentSpeedRatio: number;
  normalizedSpeedDeltaPct: number; // Negative means faster relative to tag difficulty baseline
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
      earlierSpeedRatio: 1,
      recentSpeedRatio: 1,
      normalizedSpeedDeltaPct: 0,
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

  const effectiveDurations = attempts.map((r) =>
    getWinsorizedDurationMs(r.durationMs, r.primaryTag)
  );
  const totalCorrect = attempts.filter((r) => r.isCorrect).length;
  const overallAccuracyPct = Math.round((totalCorrect / totalQuestions) * 100);
  const overallAvgMs = Math.round(
    effectiveDurations.reduce((s, ms) => s + ms, 0) / totalQuestions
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
        ? Math.round(
            list.reduce(
              (s, r) => s + getWinsorizedDurationMs(r.durationMs, r.primaryTag),
              0
            ) / list.length
          )
        : 0;
    const speedRatio =
      list.length > 0
        ? Number(
            (
              list.reduce(
                (s, r) =>
                  s +
                  getWinsorizedDurationMs(r.durationMs, r.primaryTag) /
                    getExpectedMsForTag(r.primaryTag),
                0
              ) / list.length
            ).toFixed(2)
          )
        : 1;
    return { acc, ms, speedRatio };
  };

  const earlierStats = calcStats(earlierRecords);
  const recentStats = calcStats(recentRecords);
  const accuracyDeltaPct = recentStats.acc - earlierStats.acc;
  const speedDeltaMs = recentStats.ms - earlierStats.ms;
  const normalizedSpeedDeltaPct =
    earlierStats.speedRatio > 0
      ? Math.round(
          ((recentStats.speedRatio - earlierStats.speedRatio) /
            earlierStats.speedRatio) *
            100
        )
      : 0;

  const durations = [...effectiveDurations].sort((a, b) => a - b);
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
      timedRecords.reduce(
        (s, r) =>
          s +
          Math.min(
            r.firstKeyMs ?? 0,
            getWinsorizedDurationMs(r.durationMs, r.primaryTag)
          ),
        0
      ) / timedRecords.length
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
          correctList.reduce(
            (s, r) => s + getWinsorizedDurationMs(r.durationMs, r.primaryTag),
            0
          ) / correctList.length
        )
      : overallAvgMs;
  const wrongAvgMs =
    wrongList.length > 0
      ? Math.round(
          wrongList.reduce(
            (s, r) => s + getWinsorizedDurationMs(r.durationMs, r.primaryTag),
            0
          ) / wrongList.length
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
      w.errorPattern ??
      classifyErrorPattern(w.userInput, w.correctAnswer, w.expression);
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
    const accSign =
      accuracyDeltaPct >= 0 ? `+${accuracyDeltaPct}` : `${accuracyDeltaPct}`;
    let spdStr: string;
    if (speedDeltaMs <= -100) {
      spdStr = `提速 ${(Math.abs(speedDeltaMs) / 1000).toFixed(2)}s/题`;
    } else if (speedDeltaMs >= 100 && normalizedSpeedDeltaPct <= -5) {
      spdStr = `进阶高难度后相对基线提速 ${Math.abs(normalizedSpeedDeltaPct)}%`;
    } else if (speedDeltaMs >= 100) {
      spdStr = `放慢 ${(speedDeltaMs / 1000).toFixed(2)}s/题`;
    } else {
      spdStr = '速度基本持平';
    }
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
    earlierSpeedRatio: earlierStats.speedRatio,
    recentSpeedRatio: recentStats.speedRatio,
    normalizedSpeedDeltaPct,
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

export interface DiagnosticLevelSummary {
  level: LevelId;
  title: string;
  total: number;
  accuracyPct: number;
  avgMasteryScore: number;
  avgSpeedRatio: number;
  status: 'untested' | 'weak' | 'practicing' | 'mastered';
}

export interface PrerequisiteBottleneck {
  targetTag: TagId;
  targetLabel: string;
  prereqTag: TagId;
  prereqLabel: string;
  reason: string;
}

export interface CandidateFocusTag {
  tag: TagId;
  priority: 'high' | 'medium' | 'consolidate';
  reason: string;
  masteryScore: number;
  accuracyPct: number;
  speedRatio: number;
}

export interface DiagnosticBaseline {
  levelMastery: DiagnosticLevelSummary[];
  prerequisiteBottlenecks: PrerequisiteBottleneck[];
  zpdFrontier: {
    focusLevel: LevelId;
    stretchLevel: LevelId | null;
    stretchTags: TagId[];
    readyForAdvance: boolean;
  };
  baselineWeights: TagWeight[];
  normalizedSpeedTrend: {
    earlierSpeedRatio: number;
    recentSpeedRatio: number;
    normalizedSpeedDeltaPct: number;
  };
  candidateFocusTags: CandidateFocusTag[];
}

export function computeDiagnosticBaseline(
  sessions: SessionRecord[],
  currentPlan: AIStagePlan
): DiagnosticBaseline {
  const allRecords = flattenAttempts(sessions);
  const tagStats = computeTagStats(allRecords);
  const tagStatMap = new Map(tagStats.map((t) => [t.tag, t]));
  const multiReview = computeMultiSessionReview(sessions);

  const levelMastery: DiagnosticLevelSummary[] = LEVEL_CATALOG.map((lvl) => {
    const subset = allRecords.filter((r) => r.level === lvl.id);
    const total = subset.length;
    if (total === 0) {
      return {
        level: lvl.id,
        title: lvl.title,
        total: 0,
        accuracyPct: 0,
        avgMasteryScore: 0,
        avgSpeedRatio: 1,
        status: 'untested',
      };
    }

    const correct = subset.filter((r) => r.isCorrect).length;
    const accuracyPct = Math.round((correct / total) * 100);
    const lvlTags = tagStats.filter((t) => t.level === lvl.id);
    const avgMasteryScore =
      lvlTags.length > 0
        ? Math.round(
            lvlTags.reduce((s, t) => s + t.masteryScore, 0) / lvlTags.length
          )
        : accuracyPct;
    const avgSpeedRatio = Number(
      (
        subset.reduce(
          (s, r) =>
            s +
            getWinsorizedDurationMs(r.durationMs, r.primaryTag) /
              getExpectedMsForTag(r.primaryTag),
          0
        ) / total
      ).toFixed(2)
    );

    let status: DiagnosticLevelSummary['status'] = 'practicing';
    if (accuracyPct < 85 || avgSpeedRatio > 1.35 || avgMasteryScore < 68) {
      status = 'weak';
    } else if (
      accuracyPct >= 92 &&
      avgSpeedRatio <= 1.15 &&
      avgMasteryScore >= 82 &&
      total >= 4
    ) {
      status = 'mastered';
    }

    return {
      level: lvl.id,
      title: lvl.title,
      total,
      accuracyPct,
      avgMasteryScore,
      avgSpeedRatio,
      status,
    };
  });

  // Detect prerequisite bottlenecks (higher tag weak while underlying prerequisite is also shaky)
  const prerequisiteBottlenecks: PrerequisiteBottleneck[] = [];
  const seenPrereq = new Set<TagId>();
  for (const t of tagStats) {
    if (t.accuracy >= 0.88 && t.speedRatio <= 1.3 && t.masteryScore >= 72) {
      continue;
    }
    const prereqs = TAG_PREREQUISITES[t.tag] ?? [];
    for (const pTag of prereqs) {
      if (seenPrereq.has(pTag)) continue;
      const pStat = tagStatMap.get(pTag);
      if (
        pStat &&
        (pStat.accuracy < 0.88 ||
          pStat.speedRatio > 1.3 ||
          pStat.masteryScore < 72)
      ) {
        seenPrereq.add(pTag);
        prerequisiteBottlenecks.push({
          targetTag: t.tag,
          targetLabel: t.label,
          prereqTag: pTag,
          prereqLabel: pStat.label,
          reason: `${t.label}依赖前置「${pStat.label}」（正确率 ${Math.round(
            pStat.accuracy * 100
          )}%，耗时 ${pStat.speedRatio}×基线），先补地基提速更明显`,
        });
      }
    }
  }

  // Zone of Proximal Development (ZPD) frontier detection
  const weakLevel = levelMastery.find((l) => l.status === 'weak');
  const practicingLevel = levelMastery.find((l) => l.status === 'practicing');
  let lastMasteredIdx = -1;
  for (let i = 0; i < levelMastery.length; i += 1) {
    if (levelMastery[i].status === 'mastered') lastMasteredIdx = i;
  }
  const untestedNext =
    lastMasteredIdx >= 0 &&
    lastMasteredIdx + 1 < levelMastery.length &&
    levelMastery[lastMasteredIdx + 1].status === 'untested'
      ? levelMastery[lastMasteredIdx + 1].level
      : null;

  const focusLevel: LevelId =
    weakLevel?.level ?? practicingLevel?.level ?? untestedNext ?? 'L6';
  const focusIdx = LEVEL_CATALOG.findIndex((l) => l.id === focusLevel);
  const focusSummary = levelMastery[focusIdx];
  const readyForAdvance = Boolean(
    focusSummary &&
      focusSummary.status !== 'weak' &&
      focusSummary.accuracyPct >= 88 &&
      focusSummary.total >= 3
  );
  const stretchLevel =
    focusIdx >= 0 && focusIdx + 1 < LEVEL_CATALOG.length
      ? LEVEL_CATALOG[focusIdx + 1].id
      : null;
  const stretchTags = stretchLevel
    ? (LEVEL_CATALOG.find((l) => l.id === stretchLevel)?.tags.slice(0, 2) ?? [])
    : [];

  // Algorithmic baseline weights
  let baselineWeights: TagWeight[];
  if (tagStats.length === 0) {
    baselineWeights = normalizeWeights(currentPlan.weights);
  } else {
    const scoreMap = new Map<TagId, number>();
    for (const t of tagStats.slice(0, 4)) {
      scoreMap.set(t.tag, Math.max(8, t.weaknessScore));
    }
    for (const b of prerequisiteBottlenecks.slice(0, 2)) {
      scoreMap.set(b.prereqTag, (scoreMap.get(b.prereqTag) ?? 12) + 15);
    }
    if (readyForAdvance && stretchTags.length > 0 && !scoreMap.has(stretchTags[0])) {
      const currentTotal = Array.from(scoreMap.values()).reduce((s, v) => s + v, 0);
      scoreMap.set(stretchTags[0], Math.max(10, currentTotal * 0.22));
    }
    const rawWeights = Array.from(scoreMap.entries())
      .map(([tag, weight]) => ({ tag, weight }))
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 5);
    baselineWeights = normalizeWeights(rawWeights);
  }

  // Candidate focus tags (Top 3-4)
  const candidateFocusTags: CandidateFocusTag[] = [];
  const addedTags = new Set<TagId>();
  const bottleneckReasonByPrereq = new Map(
    prerequisiteBottlenecks.map((b) => [b.prereqTag, b.reason])
  );

  // Boost any prerequisite bottleneck first if its weakness is substantial
  for (const b of prerequisiteBottlenecks) {
    if (candidateFocusTags.length >= 2) break;
    const stat = tagStatMap.get(b.prereqTag);
    if (!stat) continue;
    addedTags.add(b.prereqTag);
    candidateFocusTags.push({
      tag: b.prereqTag,
      priority: 'high',
      reason: b.reason,
      masteryScore: stat.masteryScore,
      accuracyPct: Math.round(stat.accuracy * 100),
      speedRatio: stat.speedRatio,
    });
  }

  for (const stat of tagStats) {
    if (candidateFocusTags.length >= 4) break;
    if (addedTags.has(stat.tag)) continue;
    addedTags.add(stat.tag);
    const accPct = Math.round(stat.accuracy * 100);
    const priority: CandidateFocusTag['priority'] =
      candidateFocusTags.length === 0 ||
      stat.accuracy < 0.85 ||
      stat.speedRatio >= 1.35
        ? 'high'
        : stat.weaknessScore >= 18 || stat.accuracy < 0.92
          ? 'medium'
          : 'consolidate';
    candidateFocusTags.push({
      tag: stat.tag,
      priority,
      reason: bottleneckReasonByPrereq.get(stat.tag) ?? stat.priorityReason,
      masteryScore: stat.masteryScore,
      accuracyPct: accPct,
      speedRatio: stat.speedRatio,
    });
  }

  if (candidateFocusTags.length < 3) {
    for (const w of currentPlan.weights) {
      if (candidateFocusTags.length >= 3) break;
      if (addedTags.has(w.tag)) continue;
      addedTags.add(w.tag);
      const stat = tagStatMap.get(w.tag);
      candidateFocusTags.push({
        tag: w.tag,
        priority: candidateFocusTags.length === 0 ? 'high' : 'medium',
        reason: stat
          ? stat.priorityReason
          : `当前训练阶段重点题型（配比 ${Math.round(w.weight * 100)}%）`,
        masteryScore: stat?.masteryScore ?? 0,
        accuracyPct: stat ? Math.round(stat.accuracy * 100) : 0,
        speedRatio: stat?.speedRatio ?? 1,
      });
    }
  }

  return {
    levelMastery,
    prerequisiteBottlenecks,
    zpdFrontier: {
      focusLevel,
      stretchLevel,
      stretchTags,
      readyForAdvance,
    },
    baselineWeights,
    normalizedSpeedTrend: {
      earlierSpeedRatio: multiReview.earlierSpeedRatio,
      recentSpeedRatio: multiReview.recentSpeedRatio,
      normalizedSpeedDeltaPct: multiReview.normalizedSpeedDeltaPct,
    },
    candidateFocusTags,
  };
}

export function computeRecommendedFocusTags(
  sessions: SessionRecord[],
  currentPlan: AIStagePlan,
  latestDiagnosis?: AIDiagnosisResult | null,
  coachRecommendations?: CoachRecommendationState | null
): {
  source: 'ai_coach' | 'ai_diagnosis' | 'algorithm';
  summary?: string;
  updatedAt?: number;
  items: CoachTagRecommendation[];
} {
  if (coachRecommendations && coachRecommendations.items.length > 0) {
    return {
      source: 'ai_coach',
      summary: coachRecommendations.summary,
      updatedAt: coachRecommendations.updatedAt,
      items: coachRecommendations.items.slice(0, 4).map((item) => ({
        ...item,
        source: 'ai_coach',
      })),
    };
  }

  if (
    latestDiagnosis?.recommended_focus_tags &&
    latestDiagnosis.recommended_focus_tags.length > 0
  ) {
    return {
      source: 'ai_diagnosis',
      summary: latestDiagnosis.diagnosis_summary,
      updatedAt: latestDiagnosis.createdAt,
      items: latestDiagnosis.recommended_focus_tags.slice(0, 4).map((item) => ({
        ...item,
        source: 'ai_diagnosis',
      })),
    };
  }

  const allRecords = flattenAttempts(sessions);
  const tagStatMap = new Map(
    computeTagStats(allRecords).map((t) => [t.tag, t])
  );

  if (
    latestDiagnosis?.next_stage?.weights &&
    latestDiagnosis.next_stage.weights.length > 0
  ) {
    const sortedWeights = [...latestDiagnosis.next_stage.weights]
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 3);
    return {
      source: 'ai_diagnosis',
      summary: latestDiagnosis.diagnosis_summary,
      updatedAt: latestDiagnosis.createdAt,
      items: sortedWeights.map((w, idx) => {
        const stat = tagStatMap.get(w.tag);
        return {
          tag: w.tag,
          priority:
            idx === 0 ? 'high' : idx === 1 ? 'medium' : 'consolidate',
          reason:
            stat?.priorityReason ??
            `AI 阶段计划重点题型（配比 ${Math.round(w.weight * 100)}%）`,
          source: 'ai_diagnosis',
        };
      }),
    };
  }

  const baseline = computeDiagnosticBaseline(sessions, currentPlan);
  return {
    source: 'algorithm',
    items: baseline.candidateFocusTags.slice(0, 3).map((c) => ({
      tag: c.tag,
      priority: c.priority,
      reason: c.reason,
      source: 'algorithm',
    })),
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
  const baseline = computeDiagnosticBaseline(sessions, currentPlan);

  const mistakes = records
    .filter((r) => !r.isCorrect)
    .slice(-15)
    .map((m) => {
      const pattern =
        m.errorPattern ??
        classifyErrorPattern(m.userInput, m.correctAnswer, m.expression);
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
          records.reduce(
            (acc, r) => acc + getWinsorizedDurationMs(r.durationMs, r.primaryTag),
            0
          ) / totalAttempts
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
      earlierSpeedRatio: multiReview.earlierSpeedRatio,
      recentSpeedRatio: multiReview.recentSpeedRatio,
      normalizedSpeedDeltaPct: multiReview.normalizedSpeedDeltaPct,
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
      expected_ms: t.expectedMs,
      speed_ratio: t.speedRatio,
      stability_ratio: t.stabilityRatio,
      mastery_score: t.masteryScore,
      confidence: t.confidence,
      hesitation_rate: Number(t.hesitationRate.toFixed(2)),
      dominant_error: t.dominantErrorPattern
        ? ERROR_PATTERN_LABELS[t.dominantErrorPattern]
        : undefined,
      trend: t.trend,
    })),
    algorithmic_baseline: {
      level_mastery: baseline.levelMastery.filter((l) => l.total > 0),
      prerequisite_bottlenecks: baseline.prerequisiteBottlenecks,
      zpd_frontier: baseline.zpdFrontier,
      normalized_speed_trend: baseline.normalizedSpeedTrend,
      candidate_focus_tags: baseline.candidateFocusTags,
      suggested_weights: baseline.baselineWeights,
    },
    typical_mistakes: mistakes,
    self_corrected_examples: selfCorrectedExamples,
    slowest_correct: slowCorrect,
  };
}

export interface CompressedDiagnosisPayloadResult {
  scope: DiagnosisScope;
  sessionId?: string;
  sessionIds?: string[];
  sessionsAnalyzed: number;
  totalQuestions: number;
  overallAvgMs: number;
  payload: Record<string, unknown>;
}

const STYLE_SHORT_CODES: Record<MultiSessionReview['speedAccuracyStyle'], string> = {
  impulsive: 'imp',
  hesitant: 'hes',
  steady: 'bal',
};

function dedupCompactMistakes(
  records: AttemptRecord[],
  limit = 5
): string[] {
  const seenCluster = new Set<string>();
  const chosen: AttemptRecord[] = [];
  const extras: AttemptRecord[] = [];
  const wrong = records.filter((r) => !r.isCorrect);

  for (let i = wrong.length - 1; i >= 0; i -= 1) {
    const r = wrong[i];
    const pat =
      r.errorPattern ??
      classifyErrorPattern(r.userInput, r.correctAnswer, r.expression);
    const key = `${r.primaryTag}::${pat}`;
    if (!seenCluster.has(key)) {
      seenCluster.add(key);
      chosen.push(r);
      if (chosen.length >= limit) break;
    } else {
      extras.push(r);
    }
  }
  while (chosen.length < limit && extras.length > 0) {
    const item = extras.shift();
    if (item) chosen.push(item);
  }
  return chosen.map(formatCompactAttemptRecord);
}

function pickSlowExemplars(records: AttemptRecord[], limit = 2): string[] {
  return records
    .filter((r) => r.isCorrect)
    .map((r) => {
      const expected = getExpectedMsForTag(r.primaryTag);
      const eff = getWinsorizedDurationMs(r.durationMs, r.primaryTag);
      const hesBoost =
        r.selfCorrected ||
        (r.backspaceCount ?? 0) > 0 ||
        (r.clearCount ?? 0) > 0
          ? 0.65
          : 0;
      return { r, score: eff / expected + hesBoost };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => formatCompactAttemptRecord(x.r));
}

function summarizeEpochBucket(
  key: 'early' | 'mid' | 'recent',
  bucket: SessionRecord[]
) {
  const recs = flattenAttempts(bucket);
  const rev = computeMultiSessionReview(bucket);
  const acc =
    recs.length > 0
      ? Math.round(
          (recs.filter((r) => r.isCorrect).length / recs.length) * 100
        )
      : 0;
  const sr =
    recs.length > 0
      ? Number(
          (
            recs.reduce(
              (sum, r) =>
                sum +
                getWinsorizedDurationMs(r.durationMs, r.primaryTag) /
                  getExpectedMsForTag(r.primaryTag),
              0
            ) / recs.length
          ).toFixed(2)
        )
      : 1;
  return {
    k: key,
    sc: bucket.length,
    q: recs.length,
    a: acc,
    sr,
    p50: rev.p50Ms,
    p90: rev.p90Ms,
    br: rev.backspaceRatePct,
  };
}

/**
 * Token-optimized dual-mode diagnosis payload builder:
 * - 'single' (accumulated incremental batch): analyzes all accumulated pending sessions (or provided targetSessions)
 *   plus a compact delta vs prior history before the batch.
 * - 'summary': compresses ALL historical sessions into O(1) bounded epochs, level mastery matrix, and Top-K tags.
 */
export function buildCompressedDiagnosisPayload(
  sessions: SessionRecord[],
  currentPlan: AIStagePlan,
  scope: DiagnosisScope = 'single',
  options?: {
    targetSessions?: SessionRecord[];
  }
): CompressedDiagnosisPayloadResult {
  const sorted = [...sessions].sort(
    (a, b) => (a.finishedAt || a.startedAt) - (b.finishedAt || b.startedAt)
  );
  const compactPlan = {
    stg: currentPlan.stage_name,
    dq: currentPlan.daily_questions,
    ta: currentPlan.target_accuracy,
    tm: currentPlan.target_avg_ms,
    w: currentPlan.weights
      .slice(0, 5)
      .map((w) => `${w.tag}:${Math.round(w.weight * 100)}`),
  };

  if (sorted.length === 0) {
    return {
      scope,
      sessionsAnalyzed: 0,
      totalQuestions: 0,
      overallAvgMs: currentPlan.target_avg_ms,
      payload: { m: scope === 'single' ? 's' : 'sum', pl: compactPlan },
    };
  }

  if (scope === 'single') {
    const batchSessions =
      options?.targetSessions && options.targetSessions.length > 0
        ? [...options.targetSessions].sort(
            (a, b) => (a.finishedAt || a.startedAt) - (b.finishedAt || b.startedAt)
          )
        : [sorted[sorted.length - 1]];
    const latest = batchSessions[batchSessions.length - 1];
    const batchIdSet = new Set(batchSessions.map((s) => s.id));
    const records = flattenAttempts(batchSessions);
    const totalQ = records.length;
    const correctQ = records.filter((r) => r.isCorrect).length;
    const accPct = totalQ > 0 ? Math.round((correctQ / totalQ) * 100) : 0;
    const overallAvgMs =
      totalQ > 0
        ? Math.round(
            records.reduce(
              (acc, r) => acc + getWinsorizedDurationMs(r.durationMs, r.primaryTag),
              0
            ) / totalQ
          )
        : latest.avgMs;
    const speedRatio =
      totalQ > 0
        ? Number(
            (
              records.reduce(
                (acc, r) =>
                  acc +
                  getWinsorizedDurationMs(r.durationMs, r.primaryTag) /
                    getExpectedMsForTag(r.primaryTag),
                0
              ) / totalQ
            ).toFixed(2)
          )
        : 1;

    const batchReview = computeMultiSessionReview(batchSessions);
    const batchTags = computeTagStats(records);
    const baseline = computeDiagnosticBaseline(batchSessions, currentPlan);

    const earliestBatchTs = batchSessions[0].finishedAt || batchSessions[0].startedAt || 0;
    const priorSessions = sorted.filter(
      (s) =>
        !batchIdSet.has(s.id) &&
        (s.finishedAt || s.startedAt || 0) <= earliestBatchTs
    );

    let deltaVsPrior:
      | { pn: number; da: number; dsr: number }
      | undefined;
    if (priorSessions.length > 0) {
      const priorRecords = flattenAttempts(priorSessions);
      if (priorRecords.length > 0) {
        const priorAcc = Math.round(
          (priorRecords.filter((r) => r.isCorrect).length / priorRecords.length) *
            100
        );
        const priorSr =
          priorRecords.reduce(
            (sum, r) =>
              sum +
              getWinsorizedDurationMs(r.durationMs, r.primaryTag) /
                getExpectedMsForTag(r.primaryTag),
            0
          ) / priorRecords.length;
        deltaVsPrior = {
          pn: priorSessions.length,
          da: accPct - priorAcc,
          dsr: Number((speedRatio - priorSr).toFixed(2)),
        };
      }
    }

    return {
      scope: 'single',
      sessionId: latest.id,
      sessionIds: batchSessions.map((s) => s.id),
      sessionsAnalyzed: batchSessions.length,
      totalQuestions: totalQ,
      overallAvgMs,
      payload: {
        m: 's',
        s: {
          sc: batchSessions.length,
          mode: latest.mode,
          stg: latest.stageName,
          q: totalQ,
          a: totalQ > 0 ? Number((correctQ / totalQ).toFixed(3)) : 0,
          ms: overallAvgMs,
          sr: speedRatio,
          p50: batchReview.p50Ms,
          p90: batchReview.p90Ms,
          ...(deltaVsPrior ? { d: deltaVsPrior } : {}),
        },
        hb: {
          st: STYLE_SHORT_CODES[batchReview.speedAccuracyStyle],
          fk: batchReview.avgFirstKeyMs,
          tp: batchReview.avgTypingMs,
          br: batchReview.backspaceRatePct,
          sc: batchReview.selfCorrectedCount,
          fat: batchReview.fatigueAccuracyDeltaPct,
        },
        tg: batchTags.slice(0, 6).map((t) => ({
          t: t.tag,
          n: t.total,
          a: Number(t.accuracy.toFixed(2)),
          ms: t.avgMs,
          sr: t.speedRatio,
          h: Number(t.hesitationRate.toFixed(2)),
          ...(t.dominantErrorPattern
            ? { e: ERROR_PATTERN_SHORT_CODES[t.dominantErrorPattern] }
            : {}),
        })),
        err: batchReview.errorBreakdown
          .slice(0, 3)
          .map(
            (e) =>
              `${ERROR_PATTERN_SHORT_CODES[e.pattern] ?? e.pattern}:${e.sharePct}%`
          ),
        bad: dedupCompactMistakes(records, batchSessions.length > 1 ? 6 : 5),
        slow: pickSlowExemplars(records, batchSessions.length > 1 ? 3 : 2),
        pl: compactPlan,
        bs: {
          bn: baseline.prerequisiteBottlenecks
            .slice(0, 2)
            .map((b) => `${b.prereqTag}->${b.targetTag}`),
          zpd: {
            fl: baseline.zpdFrontier.focusLevel,
            sl: baseline.zpdFrontier.stretchLevel,
            adv: baseline.zpdFrontier.readyForAdvance,
          },
          rec: baseline.candidateFocusTags
            .slice(0, 3)
            .map((c) => `${c.tag}:${c.priority}`),
        },
      },
    };
  }

  // Full-history compressed summary mode (O(1) bounded size regardless of session count)
  const allAttempts = flattenAttempts(sorted);
  const totalQ = allAttempts.length;
  const correctQ = allAttempts.filter((r) => r.isCorrect).length;
  const overallAvgMs =
    totalQ > 0
      ? Math.round(
          allAttempts.reduce(
            (acc, r) => acc + getWinsorizedDurationMs(r.durationMs, r.primaryTag),
            0
          ) / totalQ
        )
      : 0;

  const multiReview = computeMultiSessionReview(sorted);
  const allTagStats = computeTagStats(allAttempts);
  const baseline = computeDiagnosticBaseline(sorted, currentPlan);

  const epochs = (() => {
    if (sorted.length === 1) {
      return [summarizeEpochBucket('recent', sorted)];
    }
    if (sorted.length <= 5) {
      const mid = Math.max(1, Math.floor(sorted.length / 2));
      return [
        summarizeEpochBucket('early', sorted.slice(0, mid)),
        summarizeEpochBucket('recent', sorted.slice(mid)),
      ];
    }
    const c1 = Math.max(1, Math.floor(sorted.length / 3));
    const c2 = Math.max(c1 + 1, Math.floor((sorted.length * 2) / 3));
    return [
      summarizeEpochBucket('early', sorted.slice(0, c1)),
      summarizeEpochBucket('mid', sorted.slice(c1, c2)),
      summarizeEpochBucket('recent', sorted.slice(c2)),
    ];
  })();

  const weakTags = allTagStats.slice(0, 5);
  const anchorTags = allTagStats
    .slice(5)
    .sort((a, b) => b.masteryScore - a.masteryScore)
    .slice(0, 2);
  const salientTags = [...weakTags, ...anchorTags];

  const recentWindowRecords = flattenAttempts(sorted.slice(-10));
  const bad = dedupCompactMistakes(
    recentWindowRecords.length > 0 ? recentWindowRecords : allAttempts,
    5
  );
  const slow = pickSlowExemplars(
    recentWindowRecords.length > 0 ? recentWindowRecords : allAttempts,
    2
  );

  return {
    scope: 'summary',
    sessionsAnalyzed: sorted.length,
    totalQuestions: totalQ,
    overallAvgMs,
    payload: {
      m: 'sum',
      ov: {
        sc: sorted.length,
        q: totalQ,
        a: totalQ > 0 ? Number((correctQ / totalQ).toFixed(3)) : 0,
        ms: overallAvgMs,
        p50: multiReview.p50Ms,
        p90: multiReview.p90Ms,
        dsrPct: multiReview.normalizedSpeedDeltaPct,
      },
      ep: epochs,
      lv: baseline.levelMastery
        .filter((l) => l.total > 0)
        .map(
          (l) =>
            `${l.level}:${l.status[0].toUpperCase()}(${l.accuracyPct}%,${l.avgSpeedRatio}x)`
        ),
      hb: {
        st: STYLE_SHORT_CODES[multiReview.speedAccuracyStyle],
        fk: multiReview.avgFirstKeyMs,
        tp: multiReview.avgTypingMs,
        br: multiReview.backspaceRatePct,
        sc: multiReview.selfCorrectedCount,
        fat: multiReview.fatigueAccuracyDeltaPct,
      },
      tg: salientTags.map((t) => ({
        t: t.tag,
        n: t.total,
        a: Number(t.accuracy.toFixed(2)),
        ra: Number(t.recentAccuracy.toFixed(2)),
        sr: t.speedRatio,
        m: t.masteryScore,
        tr: t.trend[0],
        ...(t.dominantErrorPattern
          ? { e: ERROR_PATTERN_SHORT_CODES[t.dominantErrorPattern] }
          : {}),
      })),
      err: multiReview.errorBreakdown
        .slice(0, 3)
        .map(
          (e) =>
            `${ERROR_PATTERN_SHORT_CODES[e.pattern] ?? e.pattern}:${e.sharePct}%`
        ),
      bad,
      slow,
      pl: compactPlan,
      bs: {
        bn: baseline.prerequisiteBottlenecks
          .slice(0, 3)
          .map((b) => `${b.prereqTag}->${b.targetTag}`),
        zpd: {
          fl: baseline.zpdFrontier.focusLevel,
          sl: baseline.zpdFrontier.stretchLevel,
          adv: baseline.zpdFrontier.readyForAdvance,
        },
        rec: baseline.candidateFocusTags
          .slice(0, 3)
          .map((c) => `${c.tag}:${c.priority}`),
        bw: baseline.baselineWeights
          .slice(0, 5)
          .map((w) => `${w.tag}:${Math.round(w.weight * 100)}`),
      },
    },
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
  scope: DiagnosisScope;
  targetSessionId?: string;
  targetSessionQuestions?: number;
  pendingSessionIds?: string[];
  newSessionsCount: number;
  newQuestionsCount: number;
  totalSessions: number;
  totalQuestions: number;
  latestSessionAt: number;
  hint: string;
}

/**
 * Select all completed sessions that have accumulated since the last incremental ('single') diagnosis.
 * Every finished training group continues accumulating until the user explicitly triggers analysis.
 */
export function selectPendingIncrementalSessions(
  sessions: SessionRecord[],
  diagnosisInput: AIDiagnosisResult | AIDiagnosisResult[] | null
): SessionRecord[] {
  if (sessions.length === 0) return [];
  const sorted = [...sessions].sort(
    (a, b) => (a.finishedAt || a.startedAt || 0) - (b.finishedAt || b.startedAt || 0)
  );
  const historyList = Array.isArray(diagnosisInput)
    ? diagnosisInput
    : diagnosisInput
      ? [diagnosisInput]
      : [];
  const latestIncremental =
    historyList
      .filter((d) => d.scope === 'single')
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] ?? null;

  if (!latestIncremental) {
    return sorted;
  }

  const coveredIds = new Set<string>();
  if (Array.isArray(latestIncremental.sourceSessionIds)) {
    for (const id of latestIncremental.sourceSessionIds) {
      if (id) coveredIds.add(id);
    }
  }
  if (latestIncremental.sourceSessionId) {
    coveredIds.add(latestIncremental.sourceSessionId);
  }

  const baselineTime =
    latestIncremental.sourceLastSessionAt ?? latestIncremental.createdAt;

  return sorted.filter((s) => {
    if (coveredIds.has(s.id)) return false;
    const ts = s.finishedAt || s.startedAt || 0;
    return ts > baselineTime;
  });
}

/**
 * Select the sessions covered by the most recent incremental diagnosis so "overwrite recompute"
 * re-analyzes that exact accumulated batch.
 */
export function selectSessionsForOverwriteSingle(
  sessions: SessionRecord[],
  diagnosisInput: AIDiagnosisResult | AIDiagnosisResult[] | null
): SessionRecord[] {
  if (sessions.length === 0) return [];
  const sorted = [...sessions].sort(
    (a, b) => (a.finishedAt || a.startedAt || 0) - (b.finishedAt || b.startedAt || 0)
  );
  const historyList = Array.isArray(diagnosisInput)
    ? diagnosisInput
    : diagnosisInput
      ? [diagnosisInput]
      : [];
  const latestIncremental =
    historyList
      .filter((d) => d.scope === 'single')
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] ?? null;

  if (latestIncremental?.sourceSessionIds?.length) {
    const idSet = new Set(latestIncremental.sourceSessionIds);
    const matched = sorted.filter((s) => idSet.has(s.id));
    if (matched.length > 0) return matched;
  }
  if (latestIncremental?.sourceSessionId) {
    const matched = sorted.filter((s) => s.id === latestIncremental.sourceSessionId);
    if (matched.length > 0) return matched;
  }
  return [sorted[sorted.length - 1]];
}

export function computeDiagnosisEligibility(
  sessions: SessionRecord[],
  diagnosisInput: AIDiagnosisResult | AIDiagnosisResult[] | null,
  scope: DiagnosisScope = 'summary'
): DiagnosisEligibility {
  const totalSessions = sessions.length;
  const totalQuestions = sessions.reduce(
    (sum, s) => sum + (s.totalQuestions || s.records.length || 0),
    0
  );

  let latestSession: SessionRecord | null = null;
  let latestSessionAt = 0;
  for (const s of sessions) {
    const ts = s.finishedAt || s.startedAt || 0;
    if (!latestSession || ts >= latestSessionAt) {
      latestSession = s;
      latestSessionAt = ts;
    }
  }

  const latestQuestions = latestSession
    ? latestSession.totalQuestions || latestSession.records.length || 0
    : 0;

  if (totalSessions === 0 || !latestSession) {
    return {
      canGenerateNew: false,
      canOverwrite: false,
      reason: 'no_sessions',
      scope,
      pendingSessionIds: [],
      newSessionsCount: 0,
      newQuestionsCount: 0,
      totalSessions: 0,
      totalQuestions: 0,
      latestSessionAt: 0,
      hint: '尚未完成任何训练或测评。请先完成至少 1 组心算练习，再生成 AI 分析。',
    };
  }

  const historyList = Array.isArray(diagnosisInput)
    ? diagnosisInput
    : diagnosisInput
      ? [diagnosisInput]
      : [];

  const matchingLatest =
    historyList
      .filter((d) =>
        scope === 'single'
          ? d.scope === 'single'
          : (d.scope ?? 'summary') === 'summary'
      )
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] ?? null;

  if (scope === 'single') {
    const pendingSessions = selectPendingIncrementalSessions(
      sessions,
      historyList
    );
    const pendingQuestions = pendingSessions.reduce(
      (sum, s) => sum + (s.totalQuestions || s.records.length || 0),
      0
    );
    const pendingIds = pendingSessions.map((s) => s.id);
    const newestPending = pendingSessions[pendingSessions.length - 1];

    if (pendingSessions.length > 0 && newestPending) {
      return {
        canGenerateNew: true,
        canOverwrite: false,
        reason: matchingLatest ? 'has_new_practice' : 'first_diagnosis',
        scope,
        targetSessionId: newestPending.id,
        targetSessionQuestions: pendingQuestions,
        pendingSessionIds: pendingIds,
        newSessionsCount: pendingSessions.length,
        newQuestionsCount: pendingQuestions,
        totalSessions,
        totalQuestions,
        latestSessionAt,
        hint: `已累计 ${pendingSessions.length} 组未分析训练（共 ${pendingQuestions} 题）。每完成新的一组会继续自动积累，点击下方按钮后再统一发起 AI 诊断。`,
      };
    }

    return {
      canGenerateNew: false,
      canOverwrite: true,
      reason: 'no_new_practice',
      scope,
      targetSessionId: latestSession.id,
      targetSessionQuestions: latestQuestions,
      pendingSessionIds: [],
      newSessionsCount: 0,
      newQuestionsCount: 0,
      totalSessions,
      totalQuestions,
      latestSessionAt,
      hint: '当前已完成的训练均已纳入累计分析；继续完成下一组练习后将开始新一轮积累，或使用“覆盖重算”刷新上次累计分析。',
    };
  }

  if (!matchingLatest) {
    return {
      canGenerateNew: true,
      canOverwrite: false,
      reason: 'first_diagnosis',
      scope,
      newSessionsCount: totalSessions,
      newQuestionsCount: totalQuestions,
      totalSessions,
      totalQuestions,
      latestSessionAt,
      hint: `已累计 ${totalSessions} 组练习（${totalQuestions} 题），将通过分期压缩生成全周期总结复盘档案。`,
    };
  }

  const baselineTime =
    matchingLatest.sourceLastSessionAt ?? matchingLatest.createdAt;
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
    typeof matchingLatest.sourceSessionCount === 'number' &&
    totalSessions > matchingLatest.sourceSessionCount
  ) {
    newSessionsCount = totalSessions - matchingLatest.sourceSessionCount;
    if (typeof matchingLatest.sourceTotalQuestions === 'number') {
      newQuestionsCount = Math.max(
        0,
        totalQuestions - matchingLatest.sourceTotalQuestions
      );
    }
  }

  if (newSessionsCount > 0) {
    return {
      canGenerateNew: true,
      canOverwrite: false,
      reason: 'has_new_practice',
      scope,
      newSessionsCount,
      newQuestionsCount,
      totalSessions,
      totalQuestions,
      latestSessionAt,
      hint: `上次全部复盘后新增 ${newSessionsCount} 组练习${
        newQuestionsCount > 0 ? `（${newQuestionsCount} 题）` : ''
      }，可生成新一期压缩总结复盘。`,
    };
  }

  return {
    canGenerateNew: false,
    canOverwrite: true,
    reason: 'no_new_practice',
    scope,
    newSessionsCount: 0,
    newQuestionsCount: 0,
    totalSessions,
    totalQuestions,
    latestSessionAt,
    hint: '自上次全部复盘后尚无新的训练记录；完成新练习后可再次归档，或使用“覆盖重算”刷新总结。',
  };
}

// ---------------------------------------------------------------------------
// Daily Practice Check-in Engine (Pure & Deterministic)
// ---------------------------------------------------------------------------

export type CheckinDayStatus = 'none' | 'practiced' | 'checked_in' | 'goal_met';

export interface CheckinDaySummary {
  dateKey: string;
  sessions: SessionRecord[];
  sessionsCount: number;
  questions: number;
  correctCount: number;
  accuracyPct: number;
  avgMs: number;
  dailyTarget: number;
  isGoalMet: boolean;
  isCheckedIn: boolean;
  status: CheckinDayStatus;
  checkedInAt?: number;
  note?: string;
}

export interface CalendarDayCell {
  dateKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isFuture: boolean;
  summary: CheckinDaySummary;
}

export interface CheckinSummary {
  todayKey: string;
  today: CheckinDaySummary;
  currentStreak: number;
  longestStreak: number;
  totalCheckinDays: number;
  totalPracticeDays: number;
  dayMap: Record<string, CheckinDaySummary>;
  recent7Days: CheckinDaySummary[];
}

export function toLocalDateKey(input: number | Date): string {
  const d = typeof input === 'number' ? new Date(input) : input;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays, 12, 0, 0, 0);
  return toLocalDateKey(dt);
}

function createEmptyDaySummary(
  dateKey: string,
  dailyTarget: number
): CheckinDaySummary {
  return {
    dateKey,
    sessions: [],
    sessionsCount: 0,
    questions: 0,
    correctCount: 0,
    accuracyPct: 0,
    avgMs: 0,
    dailyTarget,
    isGoalMet: false,
    isCheckedIn: false,
    status: 'none',
  };
}

/**
 * Compute daily practice check-in summaries, current streak, longest streak, and 7-day strip.
 * A day counts as checked in if the user met the daily question target OR explicitly checked in.
 */
export function computeCheckinSummary(
  sessions: SessionRecord[],
  checkins: Record<string, DailyCheckinRecord> = {},
  dailyTarget = 20,
  nowMs = Date.now()
): CheckinSummary {
  const safeTarget = Math.max(1, Math.round(dailyTarget || 20));
  const todayKey = toLocalDateKey(nowMs);

  const groupedSessions = new Map<string, SessionRecord[]>();
  for (const s of sessions) {
    const key = toLocalDateKey(s.finishedAt || s.startedAt || nowMs);
    const list = groupedSessions.get(key);
    if (list) {
      list.push(s);
    } else {
      groupedSessions.set(key, [s]);
    }
  }

  const allKeys = new Set<string>([
    todayKey,
    ...groupedSessions.keys(),
    ...Object.keys(checkins),
  ]);

  const dayMap: Record<string, CheckinDaySummary> = {};
  for (const key of allKeys) {
    const daySessions = [...(groupedSessions.get(key) ?? [])].sort(
      (a, b) => (b.finishedAt || b.startedAt) - (a.finishedAt || a.startedAt)
    );
    const questions = daySessions.reduce(
      (sum, s) => sum + (s.totalQuestions || s.records.length || 0),
      0
    );
    const correctCount = daySessions.reduce(
      (sum, s) => sum + (s.correctCount || 0),
      0
    );
    const totalDuration = daySessions.reduce(
      (sum, s) =>
        sum +
        (s.records.length > 0
          ? s.records.reduce((rSum, r) => rSum + r.durationMs, 0)
          : s.avgMs * (s.totalQuestions || 0)),
      0
    );
    const accuracyPct =
      questions > 0 ? Math.round((correctCount / questions) * 100) : 0;
    const avgMs = questions > 0 ? Math.round(totalDuration / questions) : 0;
    const manual = checkins[key];
    const isGoalMet = questions >= safeTarget;
    const isCheckedIn = isGoalMet || Boolean(manual);

    let status: CheckinDayStatus = 'none';
    if (isGoalMet) status = 'goal_met';
    else if (manual) status = 'checked_in';
    else if (questions > 0) status = 'practiced';

    dayMap[key] = {
      dateKey: key,
      sessions: daySessions,
      sessionsCount: daySessions.length,
      questions,
      correctCount,
      accuracyPct,
      avgMs,
      dailyTarget: safeTarget,
      isGoalMet,
      isCheckedIn,
      status,
      ...(manual?.checkedInAt
        ? { checkedInAt: manual.checkedInAt }
        : isGoalMet && daySessions[0]
          ? { checkedInAt: daySessions[0].finishedAt || daySessions[0].startedAt }
          : {}),
      ...(manual?.note ? { note: manual.note } : {}),
    };
  }

  const checkedInKeys = Object.values(dayMap)
    .filter((d) => d.isCheckedIn)
    .map((d) => d.dateKey)
    .sort();
  const checkedInSet = new Set(checkedInKeys);

  // Current streak: count backward from today if checked in today, else from yesterday
  let currentStreak = 0;
  let cursor = checkedInSet.has(todayKey)
    ? todayKey
    : shiftLocalDateKey(todayKey, -1);
  while (checkedInSet.has(cursor)) {
    currentStreak += 1;
    cursor = shiftLocalDateKey(cursor, -1);
  }

  // Longest streak across all checked-in dates
  let longestStreak = 0;
  let run = 0;
  let prevKey: string | null = null;
  for (const key of checkedInKeys) {
    if (prevKey && shiftLocalDateKey(prevKey, 1) === key) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevKey = key;
  }

  const totalCheckinDays = checkedInKeys.length;
  const totalPracticeDays = Object.values(dayMap).filter(
    (d) => d.questions > 0
  ).length;

  const recent7Days: CheckinDaySummary[] = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    const key = shiftLocalDateKey(todayKey, offset);
    recent7Days.push(dayMap[key] ?? createEmptyDaySummary(key, safeTarget));
  }

  return {
    todayKey,
    today: dayMap[todayKey] ?? createEmptyDaySummary(todayKey, safeTarget),
    currentStreak,
    longestStreak,
    totalCheckinDays,
    totalPracticeDays,
    dayMap,
    recent7Days,
  };
}

/**
 * Build a Monday-first calendar grid for a given year & 0-based month index.
 */
export function buildMonthlyCalendar(
  year: number,
  monthIndex0: number,
  dayMap: Record<string, CheckinDaySummary>,
  todayKey: string,
  dailyTarget = 20
): CalendarDayCell[] {
  const firstDay = new Date(year, monthIndex0, 1, 12, 0, 0, 0);
  const daysInMonth = new Date(year, monthIndex0 + 1, 0, 12, 0, 0, 0).getDate();
  // Monday-first offset: Sun(0) -> 6, Mon(1) -> 0, ... Sat(6) -> 5
  const startOffset = (firstDay.getDay() + 6) % 7;
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const dt = new Date(year, monthIndex0, 1 - startOffset + i, 12, 0, 0, 0);
    const dateKey = toLocalDateKey(dt);
    const inCurrentMonth =
      dt.getFullYear() === year && dt.getMonth() === monthIndex0;
    const summary = dayMap[dateKey] ?? createEmptyDaySummary(dateKey, dailyTarget);

    cells.push({
      dateKey,
      dayNumber: dt.getDate(),
      inCurrentMonth,
      isToday: dateKey === todayKey,
      isFuture: dateKey > todayKey,
      summary,
    });
  }

  return cells;
}

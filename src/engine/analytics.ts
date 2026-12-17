import type {
  AIDiagnosisResult,
  AIStagePlan,
  AttemptRecord,
  LevelId,
  Question,
  ReviewItem,
  SessionRecord,
  TagId,
  TagWeight,
} from '../types/numa';
import { LEVEL_CATALOG, TAG_CATALOG } from './tagCatalog';
import { normalizeWeights } from './mathEngine';

export interface TagPerformance {
  tag: TagId;
  level: LevelId;
  label: string;
  total: number;
  correct: number;
  accuracy: number; // 0..1
  avgMs: number;
  weaknessScore: number; // Higher means weaker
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
  const buckets = new Map<
    TagId,
    { total: number; correct: number; totalMs: number }
  >();

  for (const rec of records) {
    const tag = rec.primaryTag;
    if (!(tag in TAG_CATALOG)) continue;
    const prev = buckets.get(tag) ?? { total: 0, correct: 0, totalMs: 0 };
    prev.total += 1;
    if (rec.isCorrect) prev.correct += 1;
    prev.totalMs += rec.durationMs;
    buckets.set(tag, prev);
  }

  const results: TagPerformance[] = [];
  for (const [tag, stat] of buckets.entries()) {
    const info = TAG_CATALOG[tag];
    const accuracy = stat.total > 0 ? stat.correct / stat.total : 0;
    const avgMs = stat.total > 0 ? Math.round(stat.totalMs / stat.total) : 0;
    // Weakness prioritizes low accuracy heavily, then high latency
    const errorRate = 1 - accuracy;
    const latencyPenalty = Math.min(1.5, avgMs / 6000);
    const weaknessScore = Number((errorRate * 100 + latencyPenalty * 25).toFixed(2));
    results.push({
      tag,
      level: info.level,
      label: info.label,
      total: stat.total,
      correct: stat.correct,
      accuracy,
      avgMs,
      weaknessScore,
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

export function buildDiagnosisPayload(
  sessions: SessionRecord[],
  currentPlan: AIStagePlan
) {
  const recentSessions = sessions.slice(-15);
  const records = flattenAttempts(recentSessions);
  const tagStats = computeTagStats(records);
  const mistakes = records
    .filter((r) => !r.isCorrect)
    .slice(-15)
    .map((m) => ({
      expression: m.expression,
      userInput: m.userInput || '(未作答)',
      correctAnswer: m.correctAnswer,
      durationMs: m.durationMs,
      tag: m.primaryTag,
      tagLabel: TAG_CATALOG[m.primaryTag]?.label ?? m.primaryTag,
    }));

  const slowCorrect = records
    .filter((r) => r.isCorrect)
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, 8)
    .map((m) => ({
      expression: m.expression,
      durationMs: m.durationMs,
      tag: m.primaryTag,
      tagLabel: TAG_CATALOG[m.primaryTag]?.label ?? m.primaryTag,
    }));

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
    tag_stats: tagStats.map((t) => ({
      tag: t.tag,
      label: t.label,
      level: t.level,
      count: t.total,
      accuracy: Number(t.accuracy.toFixed(3)),
      avg_ms: t.avgMs,
    })),
    typical_mistakes: mistakes,
    slowest_correct: slowCorrect,
  };
}

/**
 * Extract deduplicated pending review items from local history:
 * 1) Any question ever answered wrong.
 * 2) Any slow ("卡顿") question whose durationMs > tagAvgMs * 1.5 (when tag has >= 2 attempts).
 * Items mastered later (lastTimestamp <= resolvedReviewMap[expression]) are automatically removed.
 */
export function extractReviewQueue(
  sessions: SessionRecord[],
  resolvedReviewMap: Record<string, number> = {}
): ReviewItem[] {
  const attempts = flattenAttempts(sessions);
  if (attempts.length === 0) return [];

  // Compute average duration per primaryTag
  const tagTotals = new Map<TagId, { sumMs: number; count: number }>();
  for (const a of attempts) {
    const prev = tagTotals.get(a.primaryTag) ?? { sumMs: 0, count: 0 };
    prev.sumMs += a.durationMs;
    prev.count += 1;
    tagTotals.set(a.primaryTag, prev);
  }

  const tagAvgMap = new Map<TagId, { avgMs: number; count: number }>();
  for (const [tag, stat] of tagTotals.entries()) {
    tagAvgMap.set(tag, {
      avgMs: stat.count > 0 ? Math.round(stat.sumMs / stat.count) : 0,
      count: stat.count,
    });
  }

  const itemMap = new Map<string, ReviewItem>();
  // Walk chronologically so latest attempts update timestamps cleanly
  const sorted = [...attempts].sort((a, b) => a.timestamp - b.timestamp);

  for (const a of sorted) {
    const tagStat = tagAvgMap.get(a.primaryTag);
    const avgMs = tagStat?.avgMs ?? a.durationMs;
    const isWrong = !a.isCorrect;
    const isSlow =
      (tagStat?.count ?? 0) >= 2 && avgMs > 0 && a.durationMs > avgMs * 1.5;

    if (!isWrong && !isSlow) continue;

    const resolvedAt = resolvedReviewMap[a.expression] ?? 0;
    if (a.timestamp <= resolvedAt) continue;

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
        tagAvgMs: avgMs,
        lastUserInput: isWrong ? a.userInput : undefined,
      });
    } else {
      let nextReason = existing.reason;
      if ((isWrong && existing.reason === 'slow') || (isSlow && existing.reason === 'wrong') || (isWrong && isSlow)) {
        nextReason = 'both';
      }
      itemMap.set(a.expression, {
        ...existing,
        reason: nextReason,
        lastTimestamp: Math.max(existing.lastTimestamp, a.timestamp),
        lastDurationMs: Math.max(existing.lastDurationMs, a.durationMs),
        tagAvgMs: avgMs,
        lastUserInput: isWrong ? a.userInput : existing.lastUserInput,
      });
    }
  }

  return Array.from(itemMap.values()).sort((a, b) => {
    // Prioritize wrong/both before slow-only, then highest slowdown ratio, then newest
    const rank = (r: ReviewItem['reason']) => (r === 'both' ? 3 : r === 'wrong' ? 2 : 1);
    const diff = rank(b.reason) - rank(a.reason);
    if (diff !== 0) return diff;
    const ratioA = a.tagAvgMs > 0 ? a.lastDurationMs / a.tagAvgMs : 1;
    const ratioB = b.tagAvgMs > 0 ? b.lastDurationMs / b.tagAvgMs : 1;
    if (Math.abs(ratioB - ratioA) > 0.15) return ratioB - ratioA;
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


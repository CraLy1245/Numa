import type {
  AdaptiveAttemptFeeling,
  AdaptivePace,
  AdaptivePhase,
  AdaptivePreferences,
  AdaptiveProfile,
  AdaptiveScope,
  AdaptiveSessionState,
  AdaptiveSessionSummary,
  AttemptRecord,
  LevelId,
  Question,
  SessionRecord,
  TagId,
} from '../types/numa';
import {
  computeTagStats,
  flattenAttempts,
  getWinsorizedDurationMs,
  TAG_EXPECTED_MS,
  TAG_PREREQUISITES,
  type TagPerformance,
} from './analytics';
import {
  canonicalExpressionKey,
  generateQuestionByTag,
  type Rng,
} from './mathEngine';
import { ALL_TAG_IDS, TAG_CATALOG } from './tagCatalog';

export interface TagDifficultyProfile {
  minD: number;
  baseD: number;
  maxD: number;
}

/**
 * Continuous difficulty scale [0, 100] interleaving L1–L6 tags by actual
 * cognitive load (e.g. mul_table sits near L2 carry/borrow; dec_add_sub_1dp
 * sits near L4 mul_2x1/add_sub_3digit).
 */
export const TAG_DIFFICULTY_PROFILES: Record<TagId, TagDifficultyProfile> = {
  // L1
  add_20_no_carry: { minD: 2, baseD: 6, maxD: 13 },
  sub_20_no_borrow: { minD: 5, baseD: 9, maxD: 16 },
  add_20_carry: { minD: 12, baseD: 17, maxD: 24 },
  sub_20_borrow: { minD: 15, baseD: 21, maxD: 28 },
  // L2 & L3 interleaved
  add_100_no_carry: { minD: 18, baseD: 24, maxD: 31 },
  sub_100_no_borrow: { minD: 20, baseD: 26, maxD: 33 },
  mul_table: { minD: 21, baseD: 28, maxD: 36 },
  div_table: { minD: 24, baseD: 31, maxD: 39 },
  mul_tens: { minD: 28, baseD: 35, maxD: 43 },
  div_tens: { minD: 30, baseD: 38, maxD: 46 },
  add_100_carry: { minD: 31, baseD: 39, maxD: 47 },
  sub_100_borrow: { minD: 34, baseD: 42, maxD: 50 },
  // L4 & L5 interleaved
  mul_2x1: { minD: 45, baseD: 53, maxD: 62 },
  dec_add_sub_1dp: { minD: 48, baseD: 56, maxD: 65 },
  add_sub_3digit: { minD: 51, baseD: 59, maxD: 68 },
  div_multi: { minD: 54, baseD: 63, maxD: 72 },
  dec_mul_int: { minD: 56, baseD: 65, maxD: 74 },
  dec_div_exact: { minD: 60, baseD: 69, maxD: 78 },
  mul_2x2: { minD: 65, baseD: 74, maxD: 84 },
  dec_mul_dec_1dp: { minD: 67, baseD: 76, maxD: 85 },
  // L6
  mixed_int_dec_add_sub: { minD: 72, baseD: 80, maxD: 89 },
  mixed_int_dec_mul_div: { minD: 76, baseD: 84, maxD: 93 },
  mixed_two_step: { minD: 83, baseD: 92, maxD: 100 },
};

export interface AdaptivePaceConfig {
  id: AdaptivePace;
  label: string;
  shortDesc: string;
  warmupOffset: number;
  climbStepUp: number;
  breezyBonus: number;
  climbStepDown: number;
  challengeBoostMin: number;
  challengeBoostMax: number;
  maxChallengeStreak: number;
  challengeTriggerEasy: number;
  challengeTriggerBreezy: number;
  breatherOffset: number;
  breatherQuestionsOnHit: number;
  breatherQuestionsOnMiss: number;
  recoveryDrop: number;
  recoveryClearStreak: number;
  skillUpRate: number;
  skillDownRate: number;
  waveLiftMax: number;
  finishOffset: number;
}

export const ADAPTIVE_PACE_CONFIG: Record<AdaptivePace, AdaptivePaceConfig> = {
  gentle: {
    id: 'gentle',
    label: '温和护心',
    shortDesc: '慢升快降、单题浅试探，优先保住顺畅自信感',
    warmupOffset: -7,
    climbStepUp: 1.8,
    breezyBonus: 1.4,
    climbStepDown: 3.4,
    challengeBoostMin: 5.5,
    challengeBoostMax: 9.0,
    maxChallengeStreak: 1,
    challengeTriggerEasy: 4,
    challengeTriggerBreezy: 3,
    breatherOffset: -5.5,
    breatherQuestionsOnHit: 2,
    breatherQuestionsOnMiss: 2,
    recoveryDrop: 8.5,
    recoveryClearStreak: 2,
    skillUpRate: 1.35,
    skillDownRate: 1.05,
    waveLiftMax: 5.5,
    finishOffset: -4.0,
  },
  balanced: {
    id: 'balanced',
    label: '标准心流',
    shortDesc: '波浪式爬坡与喘息交替，稳步挑战新高不打击信心',
    warmupOffset: -6,
    climbStepUp: 2.5,
    breezyBonus: 2.0,
    climbStepDown: 3.0,
    challengeBoostMin: 7.5,
    challengeBoostMax: 12.0,
    maxChallengeStreak: 2,
    challengeTriggerEasy: 3,
    challengeTriggerBreezy: 2,
    breatherOffset: -4.5,
    breatherQuestionsOnHit: 1,
    breatherQuestionsOnMiss: 2,
    recoveryDrop: 7.2,
    recoveryClearStreak: 2,
    skillUpRate: 1.9,
    skillDownRate: 1.15,
    waveLiftMax: 7.5,
    finishOffset: -3.0,
  },
  ambitious: {
    id: 'ambitious',
    label: '积极冲高',
    shortDesc: '更快探向高强度区间，适合手感好时突破上限',
    warmupOffset: -4,
    climbStepUp: 3.5,
    breezyBonus: 2.5,
    climbStepDown: 2.6,
    challengeBoostMin: 9.5,
    challengeBoostMax: 14.8,
    maxChallengeStreak: 2,
    challengeTriggerEasy: 2,
    challengeTriggerBreezy: 2,
    breatherOffset: -3.5,
    breatherQuestionsOnHit: 1,
    breatherQuestionsOnMiss: 1,
    recoveryDrop: 6.2,
    recoveryClearStreak: 2,
    skillUpRate: 2.55,
    skillDownRate: 1.05,
    waveLiftMax: 10.0,
    finishOffset: -2.0,
  },
};

export const ADAPTIVE_SCOPE_META: Record<
  AdaptiveScope,
  { id: AdaptiveScope; label: string; shortLabel: string; rangeText: string }
> = {
  all: {
    id: 'all',
    label: '全范围',
    shortLabel: '全范围',
    rangeText: 'L1–L6',
  },
  integer: {
    id: 'integer',
    label: '仅整数',
    shortLabel: '仅整数',
    rangeText: 'L1–L4',
  },
  decimal_plus: {
    id: 'decimal_plus',
    label: '含小数',
    shortLabel: '含小数',
    rangeText: 'L4–L6',
  },
};

export const ADAPTIVE_PHASE_LABELS: Record<AdaptivePhase, string> = {
  warmup: '热身找感',
  climb: '稳步爬坡',
  challenge: '挑战新高',
  breather: '巩固喘息',
  recovery: '温柔降压',
  finish: '自信收尾',
};

const LEVEL_DEFAULT_RATING: Record<LevelId, number> = {
  L1: 14,
  L2: 28,
  L3: 36,
  L4: 54,
  L5: 64,
  L6: 78,
};

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function round1(val: number): number {
  return Number(val.toFixed(1));
}

export function getScopeAllowedTags(scope: AdaptiveScope): TagId[] {
  if (scope === 'integer') {
    return ALL_TAG_IDS.filter((tag) => {
      const lvl = TAG_CATALOG[tag].level;
      return lvl === 'L1' || lvl === 'L2' || lvl === 'L3' || lvl === 'L4';
    });
  }
  if (scope === 'decimal_plus') {
    return ALL_TAG_IDS.filter((tag) => {
      const lvl = TAG_CATALOG[tag].level;
      return lvl === 'L4' || lvl === 'L5' || lvl === 'L6';
    });
  }
  return [...ALL_TAG_IDS];
}

export function getScopeDifficultyBounds(scope: AdaptiveScope): {
  min: number;
  max: number;
} {
  const tags = getScopeAllowedTags(scope);
  let min = 100;
  let max = 0;
  for (const tag of tags) {
    const p = TAG_DIFFICULTY_PROFILES[tag];
    if (p.minD < min) min = p.minD;
    if (p.maxD > max) max = p.maxD;
  }
  return { min, max };
}

export function difficultyToEquivalentLevel(d: number): LevelId {
  if (d < 20) return 'L1';
  if (d < 34) return 'L2';
  if (d < 48) return 'L3';
  if (d < 64) return 'L4';
  if (d < 80) return 'L5';
  return 'L6';
}

export function getAdaptiveExpectedMs(tag: TagId, intensity = 0.5): number {
  const base = TAG_EXPECTED_MS[tag] ?? 3200;
  return Math.round(base * (0.86 + clamp(intensity, 0, 1) * 0.3));
}

export function resolveAdaptiveProfile(
  existing: AdaptiveProfile | undefined,
  sessions: SessionRecord[],
  estimatedLevel: LevelId
): AdaptiveProfile {
  if (
    existing &&
    Number.isFinite(existing.skillRating) &&
    existing.totalQuestions > 0
  ) {
    const skillRating = round1(clamp(existing.skillRating, 2, 100));
    const peakRating = round1(
      clamp(Math.max(existing.peakRating ?? skillRating, skillRating), 2, 100)
    );
    return {
      skillRating,
      uncertainty: round1(clamp(existing.uncertainty ?? 8, 4, 16)),
      peakRating,
      totalQuestions: Math.max(0, Math.round(existing.totalQuestions)),
      sessionCount: Math.max(0, Math.round(existing.sessionCount)),
      updatedAt: Number.isFinite(existing.updatedAt) ? existing.updatedAt : Date.now(),
    };
  }

  const attempts = flattenAttempts(sessions);
  const tagStats = computeTagStats(attempts);
  if (tagStats.length === 0) {
    const base = LEVEL_DEFAULT_RATING[estimatedLevel] ?? 22;
    return {
      skillRating: base,
      uncertainty: 14,
      peakRating: base,
      totalQuestions: 0,
      sessionCount: 0,
      updatedAt: Date.now(),
    };
  }

  // Infer starting steady-state anchor from practiced tags weighted by sample confidence & mastery
  let weightedSum = 0;
  let totalWeight = 0;
  for (const stat of tagStats) {
    const p = TAG_DIFFICULTY_PROFILES[stat.tag];
    if (!p) continue;
    const sampleW = Math.min(8, Math.max(1, stat.total));
    const masteryNorm = clamp(stat.masteryScore / 100, 0, 1);
    const estTagD =
      masteryNorm >= 0.8
        ? p.baseD + (p.maxD - p.baseD) * ((masteryNorm - 0.8) / 0.2) * 0.6
        : masteryNorm >= 0.6
          ? p.minD + (p.baseD - p.minD) * ((masteryNorm - 0.6) / 0.2)
          : p.minD - (0.6 - masteryNorm) * 14;
    const reliability = stat.total >= 5 ? 1.2 : 0.85;
    const w = sampleW * reliability * (0.55 + masteryNorm * 0.7);
    weightedSum += clamp(estTagD, 4, 96) * w;
    totalWeight += w;
  }

  const inferred =
    totalWeight > 0
      ? weightedSum / totalWeight
      : LEVEL_DEFAULT_RATING[estimatedLevel] ?? 24;
  const levelHint = LEVEL_DEFAULT_RATING[estimatedLevel] ?? inferred;
  const blended = clamp(inferred * 0.72 + levelHint * 0.28, 6, 94);
  const rating = round1(blended);
  const uncertainty = round1(clamp(14 - Math.min(8, attempts.length / 20), 6, 14));

  return {
    skillRating: rating,
    uncertainty,
    peakRating: rating,
    totalQuestions: 0,
    sessionCount: 0,
    updatedAt: Date.now(),
  };
}

export interface AdaptiveAttemptEvaluation {
  feeling: AdaptiveAttemptFeeling;
  perf: number; // -1..1
  speedRatio: number;
}

export function evaluateAdaptiveAttempt(
  attempt: Pick<
    AttemptRecord,
    | 'isCorrect'
    | 'durationMs'
    | 'primaryTag'
    | 'selfCorrected'
    | 'backspaceCount'
    | 'clearCount'
    | 'errorPattern'
    | 'intensity'
  >,
  expectedMsOverride?: number
): AdaptiveAttemptEvaluation {
  const expectedMs = Math.max(
    800,
    expectedMsOverride ??
      getAdaptiveExpectedMs(attempt.primaryTag, attempt.intensity ?? 0.5)
  );
  const winsorMs = getWinsorizedDurationMs(attempt.durationMs, attempt.primaryTag);
  const speedRatio = Number((winsorMs / expectedMs).toFixed(2));
  const edits = (attempt.backspaceCount ?? 0) + (attempt.clearCount ?? 0);
  const heavyEdits = (attempt.backspaceCount ?? 0) >= 2 || (attempt.clearCount ?? 0) >= 1;

  if (!attempt.isCorrect) {
    // Fast minor slip (tail slip or digit swap) drops gently instead of crashing difficulty
    const isLikelyCarelessSlip =
      speedRatio < 0.65 &&
      (attempt.errorPattern === 'ones_digit_slip' ||
        attempt.errorPattern === 'digit_transposition');
    if (isLikelyCarelessSlip) {
      return { feeling: 'struggling', perf: -0.55, speedRatio };
    }
    const slowPenalty = speedRatio > 1.45 ? -0.1 : 0;
    return {
      feeling: 'struggling',
      perf: Number(clamp(-0.9 + slowPenalty, -1, -0.82).toFixed(2)),
      speedRatio,
    };
  }

  if (speedRatio <= 0.8 && !attempt.selfCorrected && edits === 0) {
    const perf = clamp(0.72 + ((0.8 - speedRatio) / 0.55) * 0.28, 0.72, 1);
    return { feeling: 'breezy', perf: Number(perf.toFixed(2)), speedRatio };
  }

  if (speedRatio > 1.25 || heavyEdits) {
    const overtime = Math.max(0, speedRatio - 1.25);
    const perf = clamp(-0.14 - overtime * 0.24 - (heavyEdits ? 0.12 : 0), -0.48, -0.1);
    return { feeling: 'strained', perf: Number(perf.toFixed(2)), speedRatio };
  }

  const flowScore = clamp(
    0.46 - ((speedRatio - 0.8) / 0.45) * 0.26 - (attempt.selfCorrected ? 0.1 : 0),
    0.12,
    0.48
  );
  return { feeling: 'flow', perf: Number(flowScore.toFixed(2)), speedRatio };
}

function getTagStatMap(tagStats: TagPerformance[]): Map<TagId, TagPerformance> {
  return new Map(tagStats.map((s) => [s.tag, s]));
}

function hasWeakPrerequisite(
  tag: TagId,
  statMap: Map<TagId, TagPerformance>
): boolean {
  const prereqs = TAG_PREREQUISITES[tag] ?? [];
  for (const pTag of prereqs) {
    const pStat = statMap.get(pTag);
    if (
      pStat &&
      pStat.total >= 2 &&
      (pStat.accuracy < 0.78 || pStat.masteryScore < 62)
    ) {
      return true;
    }
  }
  return false;
}

function pickAdaptiveQuestion(
  targetD: number,
  scope: AdaptiveScope,
  phase: AdaptivePhase,
  tagStats: TagPerformance[],
  recentTags: TagId[],
  recentCanonicalKeys: string[],
  rng: Rng
): { question: Question; difficulty: number; intensity: number } {
  const allowedTags = getScopeAllowedTags(scope);
  const statMap = getTagStatMap(tagStats);
  const prevTag = recentTags[recentTags.length - 1];
  const prev2Tag = recentTags[recentTags.length - 2];

  const scored = allowedTags.map((tag) => {
    const p = TAG_DIFFICULTY_PROFILES[tag];
    const inRangeDist =
      targetD < p.minD ? p.minD - targetD : targetD > p.maxD ? targetD - p.maxD : 0;
    const baseDist = Math.abs(targetD - p.baseD);
    // Gaussian affinity around tag's comfortable range
    let w = Math.exp(-Math.pow(baseDist / 9.5, 2));
    if (inRangeDist > 0) {
      w *= Math.exp(-Math.pow(inRangeDist / 3.8, 2));
    }

    const stat = statMap.get(tag);
    if (phase === 'climb' || phase === 'challenge') {
      if (hasWeakPrerequisite(tag, statMap)) {
        w *= 0.35;
      }
      if (stat) {
        // Gently favor slightly weak tags inside the same difficulty band during climb
        if (phase === 'climb' && stat.weaknessScore >= 24) {
          w *= 1.18 + Math.min(0.28, (stat.weaknessScore - 24) / 80);
        }
        // In challenge probes, welcome untested/less-practiced tags near frontier
        if (phase === 'challenge' && stat.total < 3) {
          w *= 1.2;
        }
      } else if (phase === 'challenge') {
        w *= 1.22;
      }
    } else {
      // warmup / breather / recovery / finish: favor high-mastery familiar tags to rebuild confidence
      if (stat) {
        const masteryBoost = 0.72 + clamp(stat.masteryScore / 100, 0, 1) * 0.78;
        w *= masteryBoost;
      } else {
        w *= 0.82;
      }
    }

    // Anti-clump cooldown
    if (tag === prevTag) {
      w *= 0.03;
    } else if (tag === prev2Tag) {
      w *= 0.32;
    }

    return { tag, weight: Math.max(0.0001, w), dist: inRangeDist * 2 + baseDist };
  });

  // Strictly exclude immediate previous tag if any other valid option exists
  let candidates = scored.filter((c) => c.tag !== prevTag);
  if (candidates.length === 0) candidates = scored;

  // Keep closest candidates so targetD isn't diluted by far-away tags
  candidates.sort((a, b) => b.weight - a.weight);
  const pool = candidates.slice(0, Math.min(6, candidates.length));
  const totalW = pool.reduce((sum, item) => sum + item.weight, 0);

  let chosen = pool[0];
  let r = rng() * totalW;
  for (const item of pool) {
    r -= item.weight;
    if (r <= 0) {
      chosen = item;
      break;
    }
  }

  const profile = TAG_DIFFICULTY_PROFILES[chosen.tag];
  const span = Math.max(1, profile.maxD - profile.minD);
  const rawIntensity = (targetD - profile.minD) / span;
  const jitter = (rng() - 0.5) * 0.12;
  const intensity = Number(clamp(rawIntensity + jitter, 0, 1).toFixed(2));
  const actualDifficulty = round1(
    clamp(profile.minD + intensity * span, profile.minD, profile.maxD)
  );

  let question = generateQuestionByTag(chosen.tag, rng, intensity);
  let canon = canonicalExpressionKey(question.expression);
  let guard = 0;
  while (recentCanonicalKeys.includes(canon) && guard < 12) {
    question = generateQuestionByTag(chosen.tag, rng, intensity);
    canon = canonicalExpressionKey(question.expression);
    guard += 1;
  }

  return {
    question: {
      ...question,
      difficulty: actualDifficulty,
      intensity,
      adaptivePhase: phase,
    },
    difficulty: actualDifficulty,
    intensity,
  };
}

export function createAdaptiveSession(
  profile: AdaptiveProfile,
  preferences: AdaptivePreferences,
  tagStats: TagPerformance[] = [],
  rng: Rng = Math.random
): { state: AdaptiveSessionState; firstQuestion: Question } {
  const cfg = ADAPTIVE_PACE_CONFIG[preferences.pace] ?? ADAPTIVE_PACE_CONFIG.balanced;
  const scope = preferences.scope ?? 'all';
  const bounds = getScopeDifficultyBounds(scope);
  const startRating = round1(clamp(profile.skillRating, bounds.min + 1, bounds.max));
  const previousPeakRating = round1(
    clamp(Math.max(profile.peakRating, startRating), bounds.min, bounds.max)
  );
  const targetCount =
    preferences.sessionLength === 'endless' ? null : preferences.sessionLength;

  const warmupTargetD = round1(
    clamp(startRating + cfg.warmupOffset, bounds.min, bounds.max)
  );

  const picked = pickAdaptiveQuestion(
    warmupTargetD,
    scope,
    'warmup',
    tagStats,
    [],
    [],
    rng
  );

  const canon = canonicalExpressionKey(picked.question.expression);
  const state: AdaptiveSessionState = {
    scope,
    pace: cfg.id,
    targetCount,
    startRating,
    skillRating: startRating,
    uncertainty: round1(clamp(profile.uncertainty, 4, 16)),
    previousPeakRating,
    sessionPeakDifficulty: 0,
    sessionConqueredPeak: 0,
    currentTargetD: picked.difficulty,
    currentIntensity: picked.intensity,
    phase: 'warmup',
    phaseStep: 0,
    waveIndex: 0,
    momentum: 0,
    consecutiveEasy: 0,
    consecutiveBreezy: 0,
    consecutiveStruggle: 0,
    breatherRemaining: 0,
    recentFeelings: [],
    recentTags: [picked.question.primaryTag],
    recentCanonicalKeys: [canon],
    questionsAnswered: 0,
    challengeCount: 0,
    challengeCorrect: 0,
    recoveryCount: 0,
    lastAdjustmentLabel: '热身找感',
  };

  return { state, firstQuestion: picked.question };
}

export interface AdaptiveStepResult {
  nextState: AdaptiveSessionState;
  nextQuestion: Question | null;
  feeling: AdaptiveAttemptFeeling;
}

export function stepAdaptiveSession(
  state: AdaptiveSessionState,
  lastAttempt: AttemptRecord,
  tagStats: TagPerformance[] = [],
  rng: Rng = Math.random
): AdaptiveStepResult {
  const cfg = ADAPTIVE_PACE_CONFIG[state.pace] ?? ADAPTIVE_PACE_CONFIG.balanced;
  const bounds = getScopeDifficultyBounds(state.scope);

  const expectedMs = getAdaptiveExpectedMs(
    lastAttempt.primaryTag,
    lastAttempt.intensity ?? state.currentIntensity
  );
  const evalRes = evaluateAdaptiveAttempt(lastAttempt, expectedMs);
  const { feeling, perf } = evalRes;
  const itemD =
    typeof lastAttempt.difficulty === 'number' && Number.isFinite(lastAttempt.difficulty)
      ? lastAttempt.difficulty
      : state.currentTargetD;

  // Update smoothed momentum & streaks
  const momentum = Number(clamp(state.momentum * 0.58 + perf * 0.42, -1, 1).toFixed(3));
  const recentFeelings = [...state.recentFeelings, feeling].slice(-6);
  const last3 = recentFeelings.slice(-3);
  const recentStruggleCount = last3.filter(
    (f) => f === 'struggling' || f === 'strained'
  ).length;

  let consecutiveEasy =
    feeling === 'breezy' || feeling === 'flow' ? state.consecutiveEasy + 1 : 0;
  let consecutiveBreezy = feeling === 'breezy' ? state.consecutiveBreezy + 1 : 0;
  const consecutiveStruggle =
    feeling === 'struggling' ? state.consecutiveStruggle + 1 : 0;

  // Conservative steady-state skill rating update
  const uncertaintyFactor = 1 + clamp(state.uncertainty - 4, 0, 12) / 14;
  const rawGap = itemD - state.skillRating;
  let skillDelta = 0;

  if (lastAttempt.isCorrect) {
    if (feeling === 'breezy') {
      const gapFactor =
        rawGap >= 0 ? 0.55 + Math.min(1.35, rawGap / 10) : Math.max(0.22, 0.48 + rawGap / 30);
      skillDelta = gapFactor * cfg.skillUpRate * uncertaintyFactor;
    } else if (feeling === 'flow') {
      const gapFactor =
        rawGap >= 0 ? 0.35 + Math.min(1.15, rawGap / 12) : Math.max(0.1, 0.25 + rawGap / 35);
      skillDelta = gapFactor * cfg.skillUpRate * uncertaintyFactor;
    } else {
      // Strained correct: only tiny nudge if above baseline
      skillDelta = rawGap >= 4 ? 0.14 * cfg.skillUpRate : 0;
    }
    if (state.phase === 'challenge' && feeling !== 'strained') {
      skillDelta += 0.35;
    }
    skillDelta = Math.min(4.4, skillDelta);
  } else {
    let shield = 1;
    // Shield steady-state rating during challenge probes so reaching high feels safe
    if (state.phase === 'challenge') shield *= 0.4;
    // Careless fast slip drops gentler than genuine struggle
    if (perf === -0.55) shield *= 0.55;
    if (rawGap > 6) shield *= 0.72;
    skillDelta =
      -cfg.skillDownRate * Math.min(1.35, uncertaintyFactor) * shield * 1.15;
    skillDelta = Math.max(-3.6, skillDelta);
  }

  const nextSkillRating = round1(
    clamp(state.skillRating + skillDelta, bounds.min, bounds.max)
  );
  const nextUncertainty = round1(
    clamp(
      state.uncertainty * 0.94 +
        (lastAttempt.isCorrect && feeling !== 'strained' ? -0.14 : 0.12),
      4,
      16
    )
  );

  const sessionPeakDifficulty = round1(
    Math.max(state.sessionPeakDifficulty, itemD)
  );
  const sessionConqueredPeak =
    lastAttempt.isCorrect && (feeling === 'breezy' || feeling === 'flow')
      ? round1(Math.max(state.sessionConqueredPeak, itemD))
      : state.sessionConqueredPeak;

  const challengeCount =
    state.phase === 'challenge' ? state.challengeCount + 1 : state.challengeCount;
  const challengeCorrect =
    state.phase === 'challenge' && lastAttempt.isCorrect
      ? state.challengeCorrect + 1
      : state.challengeCorrect;

  const questionsAnswered = state.questionsAnswered + 1;

  // Fixed-length drill completed
  if (state.targetCount !== null && questionsAnswered >= state.targetCount) {
    const doneState: AdaptiveSessionState = {
      ...state,
      skillRating: nextSkillRating,
      uncertainty: nextUncertainty,
      sessionPeakDifficulty,
      sessionConqueredPeak,
      momentum,
      consecutiveEasy,
      consecutiveBreezy,
      consecutiveStruggle,
      recentFeelings,
      questionsAnswered,
      challengeCount,
      challengeCorrect,
    };
    return { nextState: doneState, nextQuestion: null, feeling };
  }

  // Wave pacing state machine
  let nextPhase: AdaptivePhase = state.phase;
  let nextPhaseStep = state.phaseStep + 1;
  let nextWaveIndex = state.waveIndex;
  let nextBreatherRemaining = state.breatherRemaining;
  let nextRecoveryCount = state.recoveryCount;
  let nextTargetD = state.currentTargetD;
  let adjustmentLabel = ADAPTIVE_PHASE_LABELS[state.phase];

  const isFinalFixedQuestion =
    state.targetCount !== null && questionsAnswered === state.targetCount - 1;

  if (isFinalFixedQuestion) {
    // Peak-end confident finish
    nextPhase = 'finish';
    nextPhaseStep = 0;
    const extraEase = feeling === 'struggling' || feeling === 'strained' ? -2.5 : 0;
    nextTargetD = nextSkillRating + cfg.finishOffset + extraEase;
    adjustmentLabel = '自信收尾';
  } else if (state.phase === 'challenge') {
    if (!lastAttempt.isCorrect || feeling === 'strained') {
      // Immediate confidence-saving breather after a tough challenge probe
      nextPhase = 'breather';
      nextPhaseStep = 0;
      nextWaveIndex += 1;
      nextBreatherRemaining = cfg.breatherQuestionsOnMiss;
      consecutiveEasy = 0;
      consecutiveBreezy = 0;
      nextTargetD = nextSkillRating + cfg.breatherOffset - 1;
      adjustmentLabel = '回落巩固';
    } else if (
      state.phaseStep + 1 >= cfg.maxChallengeStreak ||
      feeling !== 'breezy'
    ) {
      // Mandatory wave breather even on success so sessions never stay grinding at peak
      nextPhase = 'breather';
      nextPhaseStep = 0;
      nextWaveIndex += 1;
      nextBreatherRemaining = cfg.breatherQuestionsOnHit;
      consecutiveEasy = 0;
      consecutiveBreezy = 0;
      nextTargetD = nextSkillRating + cfg.breatherOffset;
      adjustmentLabel = '巩固喘息';
    } else {
      // Second probe on a breezy streak
      nextPhase = 'challenge';
      nextTargetD = nextSkillRating + cfg.challengeBoostMax;
      adjustmentLabel = '继续冲高';
    }
  } else if (state.phase === 'breather') {
    if (feeling === 'struggling' && consecutiveStruggle >= 2) {
      nextPhase = 'recovery';
      nextPhaseStep = 0;
      nextRecoveryCount += 1;
      consecutiveEasy = 0;
      nextTargetD = Math.min(state.currentTargetD, nextSkillRating) - cfg.recoveryDrop;
      adjustmentLabel = '温柔降压';
    } else if (state.breatherRemaining > 1) {
      nextPhase = 'breather';
      nextBreatherRemaining = state.breatherRemaining - 1;
      nextTargetD = nextSkillRating + cfg.breatherOffset * 0.7;
      adjustmentLabel = '巩固喘息';
    } else {
      nextPhase = 'climb';
      nextPhaseStep = 0;
      nextBreatherRemaining = 0;
      nextTargetD = nextSkillRating + Math.max(0.5, cfg.climbStepUp * 0.5);
      adjustmentLabel = '稳步爬坡';
    }
  } else if (state.phase === 'recovery') {
    if (lastAttempt.isCorrect && feeling !== 'strained') {
      if (consecutiveEasy >= cfg.recoveryClearStreak) {
        nextPhase = 'climb';
        nextPhaseStep = 0;
        consecutiveEasy = 0;
        consecutiveBreezy = feeling === 'breezy' ? 1 : 0;
        nextTargetD = nextSkillRating - 1;
        adjustmentLabel = '恢复爬坡';
      } else {
        nextPhase = 'recovery';
        nextTargetD = Math.min(nextSkillRating - 2, state.currentTargetD + 2);
        adjustmentLabel = '稳住手感';
      }
    } else {
      const stepDrop = feeling === 'struggling' ? (perf === -0.55 ? 2.5 : 4.6) : 2;
      nextPhase = 'recovery';
      nextTargetD = state.currentTargetD - stepDrop;
      adjustmentLabel = '继续降压';
    }
  } else if (state.phase === 'warmup') {
    if (feeling === 'struggling') {
      nextPhase = 'recovery';
      nextPhaseStep = 0;
      nextRecoveryCount += 1;
      consecutiveEasy = 0;
      nextTargetD = nextSkillRating + cfg.warmupOffset - cfg.recoveryDrop * 0.65;
      adjustmentLabel = '温柔降压';
    } else if (state.phaseStep + 1 >= 2) {
      nextPhase = 'climb';
      nextPhaseStep = 0;
      nextTargetD =
        nextSkillRating + (feeling === 'breezy' ? cfg.climbStepUp : 1.0);
      adjustmentLabel = '稳步爬坡';
    } else {
      nextPhase = 'warmup';
      nextTargetD =
        state.currentTargetD + (feeling === 'breezy' ? 2.4 : feeling === 'flow' ? 1.5 : 0);
      adjustmentLabel = '热身找感';
    }
  } else {
    // climb
    if (
      consecutiveStruggle >= 2 ||
      (feeling === 'struggling' && recentStruggleCount >= 2) ||
      recentStruggleCount >= 3
    ) {
      nextPhase = 'recovery';
      nextPhaseStep = 0;
      nextRecoveryCount += 1;
      consecutiveEasy = 0;
      nextTargetD = Math.min(
        state.currentTargetD - cfg.recoveryDrop * 0.7,
        nextSkillRating - cfg.recoveryDrop * 0.45
      );
      adjustmentLabel = '温柔降压';
    } else if (
      consecutiveBreezy >= cfg.challengeTriggerBreezy ||
      consecutiveEasy >= cfg.challengeTriggerEasy
    ) {
      nextPhase = 'challenge';
      nextPhaseStep = 0;
      const momentumFrac = clamp((momentum + 0.1) / 1.0, 0, 1);
      const boost =
        cfg.challengeBoostMin +
        momentumFrac * (cfg.challengeBoostMax - cfg.challengeBoostMin);
      nextTargetD = nextSkillRating + boost;
      adjustmentLabel = '挑战新高';
    } else if (feeling === 'struggling') {
      const drop = perf === -0.55 ? cfg.climbStepDown * 0.6 : cfg.climbStepDown * 1.15;
      nextTargetD = state.currentTargetD - drop;
      adjustmentLabel = perf === -0.55 ? '轻度微调' : '略降难度';
    } else if (feeling === 'strained') {
      nextTargetD = state.currentTargetD - 1.4;
      adjustmentLabel = '放缓节奏';
    } else if (feeling === 'breezy') {
      nextTargetD = state.currentTargetD + cfg.climbStepUp + cfg.breezyBonus;
      adjustmentLabel = '顺畅加码';
    } else {
      nextTargetD = state.currentTargetD + cfg.climbStepUp * 0.75;
      adjustmentLabel = '稳步爬坡';
    }
  }

  // Soft ceiling ensures difficulty stays within reachable band above steady baseline
  const upperBandCap =
    nextPhase === 'challenge'
      ? Math.min(bounds.max, nextSkillRating + cfg.challengeBoostMax)
      : Math.min(bounds.max, nextSkillRating + cfg.waveLiftMax);
  nextTargetD = round1(clamp(nextTargetD, bounds.min, upperBandCap));

  const picked = pickAdaptiveQuestion(
    nextTargetD,
    state.scope,
    nextPhase,
    tagStats,
    state.recentTags,
    state.recentCanonicalKeys,
    rng
  );

  const canon = canonicalExpressionKey(picked.question.expression);
  const nextRecentTags = [...state.recentTags, picked.question.primaryTag].slice(-4);
  const nextRecentKeys = [...state.recentCanonicalKeys, canon].slice(-6);

  const nextState: AdaptiveSessionState = {
    ...state,
    skillRating: nextSkillRating,
    uncertainty: nextUncertainty,
    sessionPeakDifficulty,
    sessionConqueredPeak,
    currentTargetD: picked.difficulty,
    currentIntensity: picked.intensity,
    phase: nextPhase,
    phaseStep: nextPhaseStep,
    waveIndex: nextWaveIndex,
    momentum,
    consecutiveEasy,
    consecutiveBreezy,
    consecutiveStruggle,
    breatherRemaining: nextBreatherRemaining,
    recentFeelings,
    recentTags: nextRecentTags,
    recentCanonicalKeys: nextRecentKeys,
    questionsAnswered,
    challengeCount,
    challengeCorrect,
    recoveryCount: nextRecoveryCount,
    lastAdjustmentLabel: adjustmentLabel,
  };

  return { nextState, nextQuestion: picked.question, feeling };
}

export function buildAdaptiveSessionSummary(
  state: AdaptiveSessionState
): AdaptiveSessionSummary {
  const newHighReached =
    state.questionsAnswered >= 3 &&
    state.sessionConqueredPeak > state.previousPeakRating + 0.4;
  const peakDifficulty =
    state.sessionPeakDifficulty > 0
      ? round1(Math.max(state.sessionPeakDifficulty, state.sessionConqueredPeak))
      : round1(state.startRating);
  return {
    scope: state.scope,
    pace: state.pace,
    isEndless: state.targetCount === null,
    startRating: round1(state.startRating),
    endRating: round1(state.skillRating),
    peakDifficulty,
    previousPeakRating: round1(state.previousPeakRating),
    newHighReached,
    challengeCount: state.challengeCount,
    challengeCorrect: state.challengeCorrect,
    recoveryCount: state.recoveryCount,
  };
}

export function finalizeAdaptiveProfile(
  baseProfile: AdaptiveProfile,
  summary: AdaptiveSessionSummary,
  answeredCount: number,
  nowTs: number = Date.now(),
  conqueredPeak?: number
): AdaptiveProfile {
  const validPeak =
    typeof conqueredPeak === 'number' && Number.isFinite(conqueredPeak)
      ? conqueredPeak
      : summary.newHighReached
        ? Math.max(summary.endRating, summary.previousPeakRating)
        : summary.endRating;
  return {
    skillRating: round1(clamp(summary.endRating, 2, 100)),
    uncertainty: round1(
      clamp(baseProfile.uncertainty - Math.min(4, answeredCount * 0.2), 4, 16)
    ),
    peakRating: round1(
      clamp(Math.max(baseProfile.peakRating, validPeak), 2, 100)
    ),
    totalQuestions: baseProfile.totalQuestions + Math.max(0, answeredCount),
    sessionCount: baseProfile.sessionCount + (answeredCount > 0 ? 1 : 0),
    updatedAt: nowTs,
  };
}

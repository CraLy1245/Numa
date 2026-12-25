import test from 'node:test';
import assert from 'node:assert/strict';
import Decimal from 'decimal.js';
import {
  canonicalExpressionKey,
  formatDecimalExact,
  generateLevelSession,
  generatePlacementTest,
  generateQuestionByTag,
  generateWeightedSession,
  isAnswerExactMatch,
  normalizeWeights,
} from './mathEngine';
import { ALL_TAG_IDS, TAG_CATALOG } from './tagCatalog';
import { getTechniqueGuide, TECHNIQUE_LIBRARY } from './techniques';
import {
  playFeedbackTone,
  setAudioKeepAlive,
  synthesizeFeedbackSamples,
  warmUpAudio,
  type SoundFeedbackType,
} from './sound';
import { triggerHaptic } from './haptics';
import {
  buildEndpointUrl,
  buildGeminiGenerateUrl,
  buildGeminiModelsUrl,
  buildGeminiThinkingConfig,
  buildModelsUrl,
  buildOpenAIThinkingParams,
  describeThinkingBehavior,
  estimateDiagnosisPromptTokens,
  extractGeminiResponseContent,
  extractJsonFromModelOutput,
  extractOpenAIResponseContent,
  getActiveNetworkProxy,
  getThinkingOptionsForModel,
  isGeminiNativeProvider,
  mapHttpError,
  normalizeGeminiBaseUrl,
  parseAndValidateDiagnosis,
  parseAndValidateTechniqueLesson,
  parseGeminiModelsResponse,
  parseOpenAIModelsResponse,
  PROVIDER_PRESETS,
  resolveEffectiveThinkingMode,
  resolveMaxOutputTokens,
  resolveTaskThinkingMode,
  resolveThinkingTimeoutMs,
  setActiveNetworkProxy,
  stripThinkingTags,
} from './aiService';
import {
  buildCompressedDiagnosisPayload,
  buildMonthlyCalendar,
  buildReviewQuestions,
  classifyErrorPattern,
  computeCheckinSummary,
  computeDailyTrends,
  computeDiagnosticBaseline,
  computeDiagnosisEligibility,
  computeMultiSessionReview,
  computePlacementRecommendation,
  computeRecommendedFocusTags,
  computeTagStats,
  computeTodayProgress,
  estimateTokenCount,
  extractReviewQueue,
  formatInputPathTrace,
  getWinsorizedDurationMs,
  selectPendingIncrementalSessions,
  selectSessionsForOverwriteSingle,
  TAG_EXPECTED_MS,
  toLocalDateKey,
} from './analytics';
import {
  buildSampleDemoData,
  createBackupPayload,
  createInitialState,
  DEFAULT_ADAPTIVE_PREFERENCES,
  DEFAULT_PLAN,
  getNextThemePreference,
  loadActiveDrillDraft,
  loadNumaState,
  normalizeLoadedState,
  parseBackupPayload,
  resolveTheme,
  sanitizeAdaptivePreferences,
  sanitizeAdaptiveProfile,
  sanitizeTheme,
  saveActiveDrillDraft,
} from './storage';
import {
  buildAdaptiveSessionSummary,
  createAdaptiveSession,
  evaluateAdaptiveAttempt,
  finalizeAdaptiveProfile,
  getAdaptiveExpectedMs,
  getScopeAllowedTags,
  resolveAdaptiveProfile,
  stepAdaptiveSession,
  TAG_DIFFICULTY_PROFILES,
} from './adaptiveEngine';
import type { AttemptRecord, Question, SessionRecord } from '../types/numa';

/**
 * Safe expression evaluator for verifying local math engine answers independently using Decimal.js.
 */
function evalExpressionExact(expr: string): Decimal {
  // Handle simple parenthesized (a + b) × c first
  const parenMatch = expr.match(/^\(([\d.]+)\s*\+\s*([\d.]+)\)\s*×\s*([\d.]+)$/);
  if (parenMatch) {
    return new Decimal(parenMatch[1])
      .plus(parenMatch[2])
      .mul(parenMatch[3]);
  }
  // Handle a × b + c
  const mulAddMatch = expr.match(/^([\d.]+)\s*×\s*([\d.]+)\s*\+\s*([\d.]+)$/);
  if (mulAddMatch) {
    return new Decimal(mulAddMatch[1])
      .mul(mulAddMatch[2])
      .plus(mulAddMatch[3]);
  }
  // Handle a - b × c
  const subMulMatch = expr.match(/^([\d.]+)\s*-\s*([\d.]+)\s*×\s*([\d.]+)$/);
  if (subMulMatch) {
    return new Decimal(subMulMatch[1]).minus(
      new Decimal(subMulMatch[2]).mul(subMulMatch[3])
    );
  }
  // Handle single binary operation
  const binMatch = expr.match(/^([\d.]+)\s*([+\-×÷])\s*([\d.]+)$/);
  assert.ok(binMatch, `Unexpected expression syntax: ${expr}`);
  const a = new Decimal(binMatch[1]);
  const op = binMatch[2];
  const b = new Decimal(binMatch[3]);
  if (op === '+') return a.plus(b);
  if (op === '-') return a.minus(b);
  if (op === '×') return a.mul(b);
  return a.div(b);
}

// Deterministic LCG PRNG for reproducible tests
function makeSeededRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('all 23 L1-L6 tags produce exact decimal.js-verified answers and proper metadata', () => {
  const rng = makeSeededRng(12345);
  for (const tag of ALL_TAG_IDS) {
    for (let i = 0; i < 40; i += 1) {
      const q = generateQuestionByTag(tag, rng);
      const expected = evalExpressionExact(q.expression);
      assert.equal(
        q.answer,
        formatDecimalExact(expected),
        `Tag ${tag} mismatch for "${q.expression}": got ${q.answer}, expected ${formatDecimalExact(expected)}`
      );
      assert.equal(q.primaryTag, tag);
      assert.equal(q.level, TAG_CATALOG[tag].level);
      assert.ok(q.tags.includes(tag));
      assert.ok(expected.greaterThanOrEqualTo(0), `Negative answer for ${q.expression}`);
    }
  }
});

test('L1/L2 carry and borrow invariants hold strictly', () => {
  const rng = makeSeededRng(99);
  for (let i = 0; i < 60; i += 1) {
    const qCarry20 = generateQuestionByTag('add_20_carry', rng);
    const [a1, b1] = qCarry20.expression.split(' + ').map(Number);
    assert.ok((a1 % 10) + (b1 % 10) >= 10, `add_20_carry must carry: ${qCarry20.expression}`);

    const qBorrow20 = generateQuestionByTag('sub_20_borrow', rng);
    const [a2, b2] = qBorrow20.expression.split(' - ').map(Number);
    assert.ok(a2 % 10 < b2, `sub_20_borrow must borrow: ${qBorrow20.expression}`);

    const qBorrow100 = generateQuestionByTag('sub_100_borrow', rng);
    const [a3, b3] = qBorrow100.expression.split(' - ').map(Number);
    assert.ok(a3 % 10 < b3 % 10 && a3 > b3, `sub_100_borrow must borrow: ${qBorrow100.expression}`);

    const qNoBorrow100 = generateQuestionByTag('sub_100_no_borrow', rng);
    const [a4, b4] = qNoBorrow100.expression.split(' - ').map(Number);
    assert.ok(a4 % 10 >= b4 % 10 && a4 > b4, `sub_100_no_borrow must not borrow: ${qNoBorrow100.expression}`);
  }
});

test('L5 decimal division always produces finite exact decimals via reverse generation', () => {
  const rng = makeSeededRng(777);
  for (let i = 0; i < 100; i += 1) {
    const q = generateQuestionByTag('dec_div_exact', rng);
    const [dividendStr, divisorStr] = q.expression.split(' ÷ ');
    const check = new Decimal(q.answer).mul(divisorStr);
    assert.equal(formatDecimalExact(check), dividendStr);
    // Finite decimal <= 2 decimal places
    const frac = q.answer.split('.')[1] ?? '';
    assert.ok(frac.length <= 2, `Expected finite decimal quotient, got ${q.answer}`);
  }
});

test('isAnswerExactMatch handles exact decimal equivalence and auto-judge guards', () => {
  assert.equal(isAnswerExactMatch('6.5', '6.5', 'auto'), true);
  assert.equal(isAnswerExactMatch('6.', '6', 'auto'), false);
  assert.equal(isAnswerExactMatch('6.50', '6.5', 'manual'), true);
  assert.equal(isAnswerExactMatch('0.7', '0.7', 'auto'), true);
  assert.equal(isAnswerExactMatch('.7', '0.7', 'auto'), true);
  assert.equal(isAnswerExactMatch('1', '12', 'auto'), false);
  assert.equal(isAnswerExactMatch('', '5', 'manual'), false);
  assert.equal(isAnswerExactMatch('abc', '5', 'manual'), false);
});

test('generatePlacementTest outputs 20 stepped questions spanning L1 through L6', () => {
  const questions = generatePlacementTest(makeSeededRng(2026));
  assert.equal(questions.length, 20);
  const levels = new Set(questions.map((q) => q.level));
  assert.deepEqual([...levels], ['L1', 'L2', 'L3', 'L4', 'L5', 'L6']);
});

test('generateWeightedSession respects weights and avoids consecutive duplicates', () => {
  const rng = makeSeededRng(314);
  const weights = normalizeWeights([
    { tag: 'sub_100_borrow', weight: 0.7 },
    { tag: 'dec_div_exact', weight: 0.3 },
  ]);
  const sum = weights.reduce((acc, w) => acc + w.weight, 0);
  assert.ok(Math.abs(sum - 1) < 1e-3);

  const qs = generateWeightedSession(weights, 50, rng);
  assert.equal(qs.length, 50);
  for (let i = 1; i < qs.length; i += 1) {
    assert.notEqual(qs[i].expression, qs[i - 1].expression);
  }
  const borrowCount = qs.filter((q) => q.primaryTag === 'sub_100_borrow').length;
  assert.ok(borrowCount > 20 && borrowCount < 48);
});

test('generateLevelSession only emits tags from the selected level', () => {
  const qs = generateLevelSession('L5', 20, makeSeededRng(88));
  assert.equal(qs.length, 20);
  for (const q of qs) {
    assert.equal(q.level, 'L5');
  }
});

test('AI JSON extractor parses fenced Markdown, prose-wrapped JSON, and normalizes weights to 1', () => {
  const fenced = `好的，这是你的口算诊断：
\`\`\`json
{
  "diagnosis_summary": "你的表内乘法很快，但两位数借位减法容易忘退1。",
  "tips": ["用凑整补差法替代逐位退位", "小数乘法先算整数再数小数位"],
  "next_stage": {
    "stage_name": "借位减法攻坚",
    "daily_questions": 30,
    "target_accuracy": 95,
    "target_avg_ms": 2800,
    "weights": [
      { "tag": "sub_100_borrow", "weight": 6 },
      { "tag": "dec_mul_int", "weight": 4 },
      { "tag": "nonexistent_tag", "weight": 2 }
    ]
  }
}
\`\`\`
加油！`;

  const parsed = parseAndValidateDiagnosis(fenced, 'DeepSeek', 'deepseek-chat');
  assert.equal(parsed.next_stage.stage_name, '借位减法攻坚');
  assert.equal(parsed.next_stage.target_accuracy, 0.95);
  assert.equal(parsed.next_stage.weights.length, 2);
  const weightSum = parsed.next_stage.weights.reduce((s, w) => s + w.weight, 0);
  assert.ok(Math.abs(weightSum - 1) < 1e-3);
  assert.equal(parsed.next_stage.weights[0].tag, 'sub_100_borrow');
  assert.equal(parsed.next_stage.weights[0].weight, 0.6);

  assert.throws(() => extractJsonFromModelOutput('not valid json at all'));
});

test('AI provider presets include all 8 vendors and buildEndpointUrl normalizes slashes', () => {
  assert.equal(PROVIDER_PRESETS.length, 8);
  assert.equal(
    buildEndpointUrl('https://generativelanguage.googleapis.com/v1beta/openai/'),
    'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
  );
  assert.equal(
    buildEndpointUrl('https://api.deepseek.com'),
    'https://api.deepseek.com/chat/completions'
  );
  assert.equal(
    buildEndpointUrl('https://api.example.com/v1/chat/completions'),
    'https://api.example.com/v1/chat/completions'
  );
});

test('analytics computes tag stats, trends, today goal check, and backup round-trip cleanly', () => {
  const demo = buildSampleDemoData();
  const records = demo.sessions.flatMap((s) => s.records);
  const tagStats = computeTagStats(records);
  assert.ok(tagStats.length >= 5);
  // Weakest tags sorted first
  assert.ok(tagStats[0].weaknessScore >= tagStats[tagStats.length - 1].weaknessScore);

  const trends = computeDailyTrends(demo.sessions);
  assert.equal(trends.length, 3);

  const placement = computePlacementRecommendation(demo.sessions[0].records);
  assert.ok(placement.recommendedPlan.weights.length >= 2);

  const today = computeTodayProgress(demo.sessions, demo.currentPlan, demo.sessions[2].finishedAt);
  assert.equal(today.completedQuestions, demo.sessions[2].totalQuestions);

  // Backup export & import preserves data without leaking keys by default
  const initial = createInitialState();
  initial.aiConfig.providers.deepseek.apiKey = 'sk-secret-local';
  const stateWithDemo = { ...initial, ...demo };
  const backup = createBackupPayload(stateWithDemo, false);
  assert.equal(backup.data.aiConfig?.providers.deepseek.apiKey, '');

  const restored = parseBackupPayload(JSON.stringify(backup), initial);
  assert.equal(restored.sessions.length, demo.sessions.length);
  assert.equal(restored.aiConfig.providers.deepseek.apiKey, 'sk-secret-local');
});

test('reasoning-model <think> tags and stray markdown fences are cleanly stripped before JSON parsing', () => {
  const reasoningOutput = `<think>
先分析用户的错题数据：
1. sub_100_borrow 正确率较低 {这里还有干扰花括号}
2. 需要输出 JSON 格式
</think>

\`\`\`json
{
  "diagnosis_summary": "你的乘法非常稳健，当前重点提升两位数借位减法。",
  "tips": ["借位减法优先用凑整补差法", "小数除法同步放大 10 倍"],
  "next_stage": {
    "stage_name": "借位减法提速",
    "daily_questions": 25,
    "target_accuracy": 0.93,
    "target_avg_ms": 2600,
    "weights": [
      { "tag": "sub_100_borrow", "weight": 0.6 },
      { "tag": "dec_div_exact", "weight": 0.4 }
    ]
  }
}
\`\`\``;

  const stripped = stripThinkingTags(reasoningOutput);
  assert.ok(!stripped.includes('<think>'));
  assert.ok(!stripped.includes('干扰花括号'));

  const parsed = parseAndValidateDiagnosis(reasoningOutput, 'DeepSeek', 'deepseek-reasoner');
  assert.equal(parsed.next_stage.stage_name, '借位减法提速');
  assert.equal(parsed.tips.length, 2);
});

test('extractReviewQueue detects wrong and >1.5x slow questions, and removes mastered items', () => {
  const demo = buildSampleDemoData();
  const queue = extractReviewQueue(demo.sessions, {});
  // Must contain both wrong items (e.g. 73 - 28, 2.4 × 5, 61 - 28) and slow items (>1.5x tag avg, e.g. 91 - 46 or 4.2 × 3)
  assert.ok(queue.some((item) => item.reason === 'wrong' || item.reason === 'both'));
  assert.ok(queue.some((item) => item.reason === 'slow'));

  const reviewQuestions = buildReviewQuestions(queue, 15);
  assert.equal(reviewQuestions.length, Math.min(15, queue.length));
  assert.equal(reviewQuestions[0].expression, queue[0].expression);

  // Mark the first item as mastered at a newer timestamp -> should disappear from queue
  const target = queue[0];
  const resolved = { [target.expression]: target.lastTimestamp + 1000 };
  const afterElimination = extractReviewQueue(demo.sessions, resolved);
  assert.ok(!afterElimination.some((item) => item.expression === target.expression));
  assert.equal(afterElimination.length, queue.length - 1);

  // Default settings has soundFeedback enabled
  assert.equal(createInitialState().settings.soundFeedback, true);
});

test('Gemini native routing, URL normalization, and OpenAI /models URL builder work across formats', () => {
  assert.equal(
    isGeminiNativeProvider('gemini', 'https://generativelanguage.googleapis.com/v1beta'),
    true
  );
  assert.equal(
    isGeminiNativeProvider('gemini', 'https://generativelanguage.googleapis.com/v1beta/openai/'),
    true
  );
  assert.equal(
    isGeminiNativeProvider('gemini', 'https://my-openai-proxy.example.com/v1/chat/completions'),
    false
  );
  assert.equal(
    isGeminiNativeProvider('custom', 'https://generativelanguage.googleapis.com/v1beta'),
    true
  );
  assert.equal(
    isGeminiNativeProvider('custom', 'https://generativelanguage.googleapis.com/v1beta/openai/'),
    false
  );

  assert.equal(
    normalizeGeminiBaseUrl('https://generativelanguage.googleapis.com/v1beta/openai/'),
    'https://generativelanguage.googleapis.com/v1beta'
  );
  assert.equal(
    normalizeGeminiBaseUrl('https://generativelanguage.googleapis.com'),
    'https://generativelanguage.googleapis.com/v1beta'
  );
  assert.equal(
    buildGeminiGenerateUrl('https://generativelanguage.googleapis.com/v1beta/openai/', 'models/gemini-2.5-flash'),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
  );
  assert.equal(
    buildGeminiModelsUrl('https://generativelanguage.googleapis.com/v1beta', 'next_pg'),
    'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&pageToken=next_pg'
  );
  assert.equal(
    buildModelsUrl('https://api.deepseek.com/chat/completions'),
    'https://api.deepseek.com/models'
  );
  assert.equal(
    buildModelsUrl('https://dashscope.aliyuncs.com/compatible-mode/v1/'),
    'https://dashscope.aliyuncs.com/compatible-mode/v1/models'
  );
});

test('buildGeminiThinkingConfig maps 2.5, 3.x, 4.x, Helium, Gemma 4, max tiers, and legacy models safely', () => {
  assert.equal(buildGeminiThinkingConfig('gemini-2.5-flash', 'auto'), undefined);
  assert.deepEqual(buildGeminiThinkingConfig('gemini-2.5-flash', 'off'), { thinkingBudget: 0 });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-2.5-flash', 'minimal'), { thinkingBudget: 512 });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-2.5-pro', 'off'), { thinkingBudget: 128 });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-2.5-flash', 'high'), { thinkingBudget: 16384 });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-2.5-flash', 'max'), { thinkingBudget: 24576 });

  assert.deepEqual(buildGeminiThinkingConfig('gemini-3-flash', 'off'), { thinkingLevel: 'MINIMAL' });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-3-pro', 'off'), { thinkingLevel: 'LOW' });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-3-pro-preview', 'medium'), { thinkingLevel: 'HIGH' });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-3.1-pro-preview', 'medium'), { thinkingLevel: 'MEDIUM' });
  // Gemini 3.8 Flash rejects MINIMAL; off/minimal clamp to LOW
  assert.deepEqual(buildGeminiThinkingConfig('gemini-3.8-flash', 'minimal'), { thinkingLevel: 'LOW' });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-3.8-flash', 'medium'), { thinkingLevel: 'MEDIUM' });

  // Gemini Helium supports all 5 levels: MINIMAL / LOW / MEDIUM / HIGH / XHIGH
  assert.deepEqual(buildGeminiThinkingConfig('gemini-helium', 'minimal'), { thinkingLevel: 'MINIMAL' });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-helium', 'high'), { thinkingLevel: 'HIGH' });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-helium', 'max'), { thinkingLevel: 'XHIGH' });

  // Gemini 4 Carbon / Argon stop at HIGH (never XHIGH, never MINIMAL)
  assert.deepEqual(buildGeminiThinkingConfig('gemini-4-carbon', 'minimal'), { thinkingLevel: 'LOW' });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-4-carbon', 'medium'), { thinkingLevel: 'MEDIUM' });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-4-carbon', 'max'), { thinkingLevel: 'HIGH' });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-4-argon', 'max'), { thinkingLevel: 'HIGH' });

  // Gemini 4 Hydrogen / Neon never receive thinkingBudget or MINIMAL; max maps to XHIGH
  const g4Off = buildGeminiThinkingConfig('gemini-4-hydrogen', 'off');
  assert.deepEqual(g4Off, { thinkingLevel: 'LOW' });
  assert.equal(Object.prototype.hasOwnProperty.call(g4Off ?? {}, 'thinkingBudget'), false);
  assert.deepEqual(buildGeminiThinkingConfig('gemini-4-hydrogen', 'high'), { thinkingLevel: 'HIGH' });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-4-hydrogen', 'max'), { thinkingLevel: 'XHIGH' });
  assert.deepEqual(buildGeminiThinkingConfig('gemini-4-neon', 'max'), { thinkingLevel: 'XHIGH' });

  assert.deepEqual(buildGeminiThinkingConfig('gemma-4-27b-a4b-it', 'off'), { thinkingLevel: 'MINIMAL' });
  assert.deepEqual(buildGeminiThinkingConfig('gemma-4-27b-a4b-it', 'high'), { thinkingLevel: 'HIGH' });
  assert.equal(buildGeminiThinkingConfig('gemini-2.0-flash', 'high'), undefined);
});

test('buildOpenAIThinkingParams maps DeepSeek low/high/max, Qwen, GLM, Kimi, Doubao, SiliconFlow, and Custom', () => {
  assert.equal(
    PROVIDER_PRESETS.find((p) => p.id === 'deepseek')?.defaultModel,
    'deepseek-flash'
  );
  assert.deepEqual(buildOpenAIThinkingParams('deepseek', 'deepseek-flash', 'auto'), {
    thinking: { type: 'disabled' },
  });
  assert.deepEqual(buildOpenAIThinkingParams('custom', 'deepseek-flash', 'auto'), {
    thinking: { type: 'disabled' },
  });
  assert.deepEqual(buildOpenAIThinkingParams('siliconflow', 'deepseek-ai/DeepSeek-V4', 'auto'), {
    enable_thinking: false,
  });
  assert.deepEqual(buildOpenAIThinkingParams('deepseek', 'deepseek-flash', 'off'), {
    thinking: { type: 'disabled' },
  });
  assert.deepEqual(buildOpenAIThinkingParams('deepseek', 'deepseek-flash', 'minimal'), {
    thinking: { type: 'enabled' },
    reasoning_effort: 'low',
  });
  assert.deepEqual(buildOpenAIThinkingParams('deepseek', 'deepseek-flash', 'low'), {
    thinking: { type: 'enabled' },
    reasoning_effort: 'low',
  });
  assert.deepEqual(buildOpenAIThinkingParams('deepseek', 'deepseek-flash', 'medium'), {
    thinking: { type: 'enabled' },
    reasoning_effort: 'high',
  });
  assert.deepEqual(buildOpenAIThinkingParams('deepseek', 'deepseek-flash', 'high'), {
    thinking: { type: 'enabled' },
    reasoning_effort: 'high',
  });
  assert.deepEqual(buildOpenAIThinkingParams('deepseek', 'deepseek-v4-pro', 'max'), {
    thinking: { type: 'enabled' },
    reasoning_effort: 'max',
  });
  assert.deepEqual(buildOpenAIThinkingParams('custom', 'deepseek-v4-pro', 'max'), {
    thinking: { type: 'enabled' },
    reasoning_effort: 'max',
  });

  assert.deepEqual(buildOpenAIThinkingParams('qwen', 'qwen-plus', 'off'), {
    enable_thinking: false,
  });
  assert.deepEqual(buildOpenAIThinkingParams('siliconflow', 'Qwen/Qwen3-32B', 'medium'), {
    enable_thinking: true,
    thinking_budget: 4096,
  });
  assert.deepEqual(buildOpenAIThinkingParams('siliconflow', 'Qwen/Qwen3-32B', 'max'), {
    enable_thinking: true,
    thinking_budget: 24576,
  });

  assert.deepEqual(buildOpenAIThinkingParams('zhipu', 'glm-5.2', 'high'), {
    thinking: { type: 'enabled' },
    reasoning_effort: 'high',
  });
  assert.deepEqual(buildOpenAIThinkingParams('zhipu', 'glm-5.2', 'max'), {
    thinking: { type: 'enabled' },
    reasoning_effort: 'max',
  });
  assert.deepEqual(buildOpenAIThinkingParams('zhipu', 'glm-4.7', 'high'), {
    thinking: { type: 'enabled' },
  });

  assert.deepEqual(buildOpenAIThinkingParams('kimi', 'kimi-k3', 'high'), {
    reasoning_effort: 'high',
  });
  assert.deepEqual(buildOpenAIThinkingParams('kimi', 'kimi-k3', 'max'), {
    reasoning_effort: 'max',
  });
  assert.deepEqual(buildOpenAIThinkingParams('kimi', 'kimi-k2.5', 'off'), {
    thinking: { type: 'disabled' },
  });
  assert.deepEqual(buildOpenAIThinkingParams('doubao', 'ep-123', 'low'), {
    thinking: { type: 'enabled' },
  });
  assert.deepEqual(buildOpenAIThinkingParams('custom', 'gpt-4o', 'low'), {
    reasoning_effort: 'low',
  });
});

test('getThinkingOptionsForModel and resolveEffectiveThinkingMode adapt tiers dynamically per vendor and model', () => {
  const dsOpts = getThinkingOptionsForModel('deepseek', 'deepseek-flash').map(
    (o) => o.value
  );
  assert.deepEqual(dsOpts, ['auto', 'off', 'low', 'high', 'max']);
  assert.equal(
    resolveEffectiveThinkingMode('deepseek', 'deepseek-flash', 'medium'),
    'high'
  );
  assert.equal(
    resolveTaskThinkingMode('deepseek', 'deepseek-flash', 'auto', '', 'test'),
    'off'
  );
  assert.equal(
    resolveTaskThinkingMode('deepseek', 'deepseek-flash', 'auto', '', 'quick'),
    'off'
  );
  assert.equal(
    resolveTaskThinkingMode('deepseek', 'deepseek-flash', 'auto', '', 'recommend'),
    'off'
  );
  assert.equal(
    resolveTaskThinkingMode('deepseek', 'deepseek-flash', 'auto', '', 'chat'),
    'off'
  );
  // Explicit user thinking selections MUST NEVER be downgraded across tasks
  assert.equal(
    resolveTaskThinkingMode('deepseek', 'deepseek-flash', 'high', '', 'lesson'),
    'high'
  );
  assert.equal(
    resolveTaskThinkingMode('deepseek', 'deepseek-flash', 'max', '', 'diagnosis_single'),
    'max'
  );
  assert.equal(
    resolveTaskThinkingMode('deepseek', 'deepseek-flash', 'auto', '', 'diagnosis'),
    'off'
  );
  assert.equal(
    resolveTaskThinkingMode('deepseek', 'deepseek-flash', 'auto', '', 'diagnosis_single'),
    'off'
  );
  assert.equal(
    resolveTaskThinkingMode('deepseek', 'deepseek-flash', 'auto', '', 'diagnosis_summary'),
    'off'
  );
  assert.equal(
    resolveTaskThinkingMode('deepseek', 'deepseek-flash', 'low', '', 'diagnosis_single'),
    'low'
  );
  assert.equal(
    describeThinkingBehavior('deepseek', 'deepseek-flash', 'auto').badge,
    '默认 · 省流关闭'
  );
  assert.equal(resolveMaxOutputTokens('test', 'off', false), 64);
  assert.equal(resolveMaxOutputTokens('recommend', 'off', false), 768);
  assert.equal(resolveMaxOutputTokens('lesson', 'off', false), 1400);
  assert.equal(resolveMaxOutputTokens('diagnosis_single', 'off', false), 1600);
  assert.equal(resolveMaxOutputTokens('diagnosis_summary', 'off', false), 2000);
  assert.equal(resolveMaxOutputTokens('diagnosis_single', 'low', true), 1600 + 2048);
  assert.equal(resolveMaxOutputTokens('diagnosis_single', 'high', true, 16384), 1600 + 16384);
  assert.equal(resolveMaxOutputTokens('diagnosis_summary', 'max', true, 24576), 2000 + 24576);

  // Model-aware official synchronous output token ceilings for latest Gemini & DeepSeek
  const gBaseUrl = 'https://generativelanguage.googleapis.com/v1beta';
  assert.equal(
    resolveMaxOutputTokens('diagnosis_single', 'high', true, undefined, {
      providerId: 'gemini',
      model: 'gemini-helium',
      baseUrl: gBaseUrl,
    }),
    65536
  );
  assert.equal(
    resolveMaxOutputTokens('diagnosis_summary', 'max', true, undefined, {
      providerId: 'gemini',
      model: 'gemini-4-neon',
      baseUrl: gBaseUrl,
    }),
    65536
  );
  assert.equal(
    resolveMaxOutputTokens('diagnosis_single', 'high', true, undefined, {
      providerId: 'gemini',
      model: 'gemini-4-carbon',
      baseUrl: gBaseUrl,
    }),
    32768
  );
  assert.equal(
    resolveMaxOutputTokens('diagnosis_single', 'high', true, undefined, {
      providerId: 'deepseek',
      model: 'deepseek-flash',
    }),
    65536
  );
  assert.equal(
    resolveMaxOutputTokens('diagnosis_summary', 'max', true, undefined, {
      providerId: 'deepseek',
      model: 'deepseek-v4-pro',
    }),
    131072
  );

  const g25FlashOpts = getThinkingOptionsForModel('gemini', 'gemini-2.5-flash', gBaseUrl).map(
    (o) => o.value
  );
  assert.deepEqual(g25FlashOpts, [
    'auto',
    'off',
    'minimal',
    'low',
    'medium',
    'high',
    'max',
  ]);

  const g25ProOpts = getThinkingOptionsForModel('gemini', 'gemini-2.5-pro', gBaseUrl).map(
    (o) => o.value
  );
  assert.deepEqual(g25ProOpts, ['auto', 'minimal', 'low', 'medium', 'high', 'max']);
  assert.equal(
    resolveEffectiveThinkingMode('gemini', 'gemini-2.5-pro', 'off', gBaseUrl),
    'minimal'
  );

  assert.deepEqual(
    getThinkingOptionsForModel('gemini', 'gemini-helium', gBaseUrl).map((o) => o.value),
    ['auto', 'minimal', 'low', 'medium', 'high', 'max']
  );
  assert.deepEqual(
    getThinkingOptionsForModel('gemini', 'gemini-4-carbon', gBaseUrl).map((o) => o.value),
    ['auto', 'low', 'medium', 'high']
  );
  assert.deepEqual(
    getThinkingOptionsForModel('gemini', 'gemini-3.8-flash', gBaseUrl).map((o) => o.value),
    ['auto', 'low', 'medium', 'high']
  );
  assert.deepEqual(
    getThinkingOptionsForModel('gemini', 'gemini-3-pro-preview', gBaseUrl).map((o) => o.value),
    ['auto', 'low', 'high']
  );
  assert.deepEqual(
    getThinkingOptionsForModel('gemini', 'gemini-4-hydrogen', gBaseUrl).map((o) => o.value),
    ['auto', 'low', 'medium', 'high', 'max']
  );

  const gemma4Opts = getThinkingOptionsForModel('gemini', 'gemma-4-27b-it', gBaseUrl).map(
    (o) => o.value
  );
  assert.deepEqual(gemma4Opts, ['auto', 'off', 'high']);
});

test('extractGeminiResponseContent, extractOpenAIResponseContent, and parseAndValidateDiagnosis keep resolvedModel proof', () => {
  const payload = {
    modelVersion: 'gemini-2.5-flash-001',
    candidates: [
      {
        finishReason: 'STOP',
        content: {
          parts: [
            { thought: true, text: 'Internal reasoning should not pollute JSON {bad}' },
            { text: '{"diagnosis_summary":"ok",' },
            { text: '"tips":["a"],"next_stage":{"stage_name":"s","daily_questions":20,"target_accuracy":0.9,"target_avg_ms":3000,"weights":[{"tag":"add_20_carry","weight":1}]}}' },
          ],
        },
      },
    ],
    usageMetadata: {
      thoughtsTokenCount: 342,
      promptTokenCount: 680,
      candidatesTokenCount: 310,
      totalTokenCount: 1332,
    },
  };
  const extracted = extractGeminiResponseContent(payload);
  assert.equal(extracted.thoughtTokens, 342);
  assert.equal(extracted.promptTokens, 680);
  assert.equal(extracted.completionTokens, 310);
  assert.equal(extracted.totalTokens, 1332);
  assert.equal(extracted.finishReason, 'STOP');
  assert.equal(extracted.resolvedModel, 'gemini-2.5-flash-001');
  assert.ok(!extracted.text.includes('Internal reasoning'));
  const diag = parseAndValidateDiagnosis(extracted.text, 'Gemini', 'gemini-2.5-flash', {
    scope: 'single',
    sourceSessionId: 's_latest',
    thinkingMode: 'medium',
    thoughtTokens: extracted.thoughtTokens,
    promptTokens: extracted.promptTokens,
    completionTokens: extracted.completionTokens,
    totalTokens: extracted.totalTokens,
    resolvedModel: extracted.resolvedModel,
    latencyMs: 845,
    sourceSessionCount: 1,
  });
  assert.equal(diag.scope, 'single');
  assert.equal(diag.sourceSessionId, 's_latest');
  assert.equal(diag.thinkingMode, 'medium');
  assert.equal(diag.thoughtTokens, 342);
  assert.equal(diag.promptTokens, 680);
  assert.equal(diag.completionTokens, 310);
  assert.equal(diag.totalTokens, 1332);
  assert.equal(diag.resolvedModel, 'gemini-2.5-flash-001');
  assert.equal(diag.latencyMs, 845);
  assert.equal(diag.sourceSessionCount, 1);

  const openaiExtracted = extractOpenAIResponseContent({
    model: 'deepseek-flash-202607',
    choices: [
      {
        finish_reason: 'stop',
        message: { content: 'OK' },
      },
    ],
    usage: {
      prompt_tokens: 512,
      completion_tokens: 240,
      total_tokens: 752,
      completion_tokens_details: { reasoning_tokens: 18 },
    },
  });
  assert.equal(openaiExtracted.resolvedModel, 'deepseek-flash-202607');
  assert.equal(openaiExtracted.thoughtTokens, 18);
  assert.equal(openaiExtracted.promptTokens, 512);
  assert.equal(openaiExtracted.completionTokens, 240);
  assert.equal(openaiExtracted.totalTokens, 752);
});

test('mapHttpError surfaces Karing VPN geo-block troubleshooting for unsupported regions', () => {
  const msg = mapHttpError(
    400,
    JSON.stringify({
      error: {
        code: 400,
        message: 'User location is not supported for the API use.',
        status: 'FAILED_PRECONDITION',
      },
    })
  );
  assert.ok(msg.includes('地区受限'));
  assert.ok(msg.includes('Karing'));
  assert.ok(msg.includes('TUN'));
});

test('computeDiagnosisEligibility blocks duplicate archives when no new practice exists and allows overwrite recompute', () => {
  const demo = buildSampleDemoData();
  const none = computeDiagnosisEligibility([], null);
  assert.equal(none.reason, 'no_sessions');
  assert.equal(none.canGenerateNew, false);
  assert.equal(none.canOverwrite, false);

  const first = computeDiagnosisEligibility([demo.sessions[0]], null);
  assert.equal(first.reason, 'first_diagnosis');
  assert.equal(first.canGenerateNew, true);
  assert.equal(first.canOverwrite, false);

  const latestFromS1 = {
    ...demo.diagnoses[0],
    createdAt: demo.sessions[0].finishedAt + 1000,
    sourceSessionCount: 1,
    sourceTotalQuestions: demo.sessions[0].totalQuestions,
    sourceLastSessionAt: demo.sessions[0].finishedAt,
  };

  const duplicate = computeDiagnosisEligibility([demo.sessions[0]], latestFromS1);
  assert.equal(duplicate.reason, 'no_new_practice');
  assert.equal(duplicate.canGenerateNew, false);
  assert.equal(duplicate.canOverwrite, true);

  const hasNew = computeDiagnosisEligibility(demo.sessions, latestFromS1);
  assert.equal(hasNew.reason, 'has_new_practice');
  assert.equal(hasNew.canGenerateNew, true);
  assert.equal(hasNew.newSessionsCount, demo.sessions.length - 1);
  assert.equal(hasNew.canOverwrite, false);
});

test('parseGeminiModelsResponse and parseOpenAIModelsResponse filter non-chat models and sort cleanly', () => {
  const geminiModels = parseGeminiModelsResponse({
    models: [
      { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/imagen-3.0-generate-002', supportedGenerationMethods: ['predict'] },
      { name: 'models/gemini-2.0-flash', displayName: 'Gemini 2.0 Flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-4-neon', displayName: 'Gemini 4 Neon', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-helium', displayName: 'Gemini Helium', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-2.5-flash-native-audio-dialog', supportedGenerationMethods: ['generateContent'] },
    ],
  });

  assert.deepEqual(
    geminiModels.map((m) => m.id),
    ['gemini-helium', 'gemini-4-hydrogen', 'gemini-4-neon', 'gemini-2.5-flash', 'gemini-2.0-flash']
  );
  assert.equal(geminiModels[0].supportsThinking, true);
  assert.equal(geminiModels[1].supportsThinking, true);
  assert.equal(geminiModels[2].supportsThinking, true);
  assert.equal(geminiModels[3].supportsThinking, true);
  assert.equal(geminiModels[4].supportsThinking, false);

  const openaiModels = parseOpenAIModelsResponse({
    data: [
      { id: 'BAAI/bge-large-zh-v1.5' },
      { id: 'text-embedding-3-small' },
      { id: 'deepseek-reasoner' },
      { id: 'deepseek-flash' },
      { id: 'whisper-1' },
    ],
  });
  assert.deepEqual(
    openaiModels.map((m) => m.id),
    ['deepseek-flash', 'deepseek-reasoner']
  );
  assert.equal(openaiModels[0].supportsThinking, true);
  assert.equal(openaiModels[1].supportsThinking, true);
});

test('loadNumaState, parseBackupPayload, lastVerified, and ActiveDrillDraft persist and recover reliably', () => {
  const base = createInitialState();
  base.aiConfig.providers.gemini.lastVerified = {
    ok: true,
    testedAt: 1700000000000,
    model: 'gemini-2.5-flash',
    resolvedModel: 'gemini-2.5-flash-001',
    latencyMs: 312,
  };
  const legacyBackup = createBackupPayload(base, true);
  // Transient lastVerified should not leak into portable JSON export
  assert.equal(
    legacyBackup.data.aiConfig?.providers.gemini.lastVerified,
    undefined
  );
  legacyBackup.data.aiConfig!.providers.gemini = {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    apiKey: 'AIzaTestKey1234567890',
    model: 'gemini-2.5-flash',
    thinkingMode: 'max',
    fetchedModels: [{ id: 'gemini-2.5-flash', supportsThinking: true }],
  };

  const restored = parseBackupPayload(JSON.stringify(legacyBackup), base);
  assert.equal(
    restored.aiConfig.providers.gemini.baseUrl,
    'https://generativelanguage.googleapis.com/v1beta'
  );
  assert.equal(restored.aiConfig.providers.gemini.thinkingMode, 'max');
  assert.equal(restored.aiConfig.providers.gemini.fetchedModels?.length, 1);
  // Local lastVerified survives backup import
  assert.equal(
    restored.aiConfig.providers.gemini.lastVerified?.resolvedModel,
    'gemini-2.5-flash-001'
  );

  // Mock localStorage in Node to verify loadNumaState and ActiveDrillDraft round-trip
  const prevWindow = globalThis.window;
  const mockStore = new Map<string, string>();
  try {
    (globalThis as Record<string, unknown>).window = {
      localStorage: {
        getItem: (k: string) => mockStore.get(k) ?? null,
        setItem: (k: string, v: string) => {
          mockStore.set(k, v);
        },
        removeItem: (k: string) => {
          mockStore.delete(k);
        },
      },
    };
    mockStore.set(
      'numa_app_state_v1',
      JSON.stringify({
        aiConfig: {
          activeProvider: 'gemini',
          providers: {
            gemini: {
              baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
              apiKey: 'AIzaTestKey1234567890',
              model: 'gemini-2.5-flash',
              thinkingMode: 'minimal',
              fetchedModels: [{ id: 'gemini-4-hydrogen', supportsThinking: true }],
              lastVerified: {
                ok: true,
                testedAt: 1700000005000,
                model: 'gemini-2.5-flash',
                resolvedModel: 'gemini-2.5-flash-001',
                latencyMs: 250,
              },
            },
          },
        },
      })
    );
    const loaded = loadNumaState();
    assert.equal(
      loaded.aiConfig.providers.gemini.baseUrl,
      'https://generativelanguage.googleapis.com/v1beta'
    );
    assert.equal(loaded.aiConfig.providers.gemini.thinkingMode, 'minimal');
    assert.equal(loaded.aiConfig.providers.gemini.fetchedModels?.[0].id, 'gemini-4-hydrogen');
    assert.equal(loaded.aiConfig.providers.gemini.lastVerified?.latencyMs, 250);

    const qs = generateLevelSession('L1', 5, makeSeededRng(10));
    saveActiveDrillDraft({
      mode: 'level',
      stageName: 'L1',
      questions: qs,
      index: 2,
      records: [],
      startedAt: Date.now() - 10000,
      savedAt: Date.now(),
    });
    const draft = loadActiveDrillDraft();
    assert.equal(draft?.index, 2);
    assert.equal(draft?.questions.length, 5);

    saveActiveDrillDraft(null);
    assert.equal(loadActiveDrillDraft(), null);
  } finally {
    (globalThis as Record<string, unknown>).window = prevWindow;
  }
});

test('classifyErrorPattern and formatInputPathTrace capture input habits accurately', () => {
  assert.equal(classifyErrorPattern('', '42'), 'incomplete_input');
  assert.equal(classifyErrorPattern('24', '42'), 'digit_transposition');
  assert.equal(classifyErrorPattern('1.25', '12.5'), 'decimal_shift');
  assert.equal(classifyErrorPattern('38', '48'), 'carry_borrow_10');
  assert.equal(classifyErrorPattern('47', '48'), 'ones_digit_slip');
  assert.equal(classifyErrorPattern('99', '48'), 'other_calc_error');

  const traced = formatInputPathTrace({
    userInput: '38',
    isCorrect: true,
    inputPath: [
      { t: 550, kind: 'digit', key: '3', value: '3' },
      { t: 880, kind: 'digit', key: '7', value: '37' },
      { t: 1200, kind: 'backspace', key: '⌫', value: '3' },
      { t: 1510, kind: 'digit', key: '8', value: '38' },
      { t: 1750, kind: 'submit', key: '✓', value: '38' },
    ],
  });
  assert.ok(traced.includes('3'));
  assert.ok(traced.includes('⌫'));
  assert.ok(traced.includes('8'));
  assert.ok(traced.includes('✓'));

  const untraced = formatInputPathTrace({
    userInput: '19',
    isCorrect: false,
  });
  assert.ok(untraced.includes('19'));
});

test('generator uses Hamilton stratified allocation, anti-clump ordering, commutative dedup, and adaptive tilt', () => {
  assert.equal(canonicalExpressionKey('12 + 34'), canonicalExpressionKey('34 + 12'));
  assert.equal(canonicalExpressionKey('7 × 8'), canonicalExpressionKey('8 × 7'));

  const rng = makeSeededRng(2026);
  const weighted = generateWeightedSession(
    [
      { tag: 'add_100_carry', weight: 0.5 },
      { tag: 'sub_100_borrow', weight: 0.3 },
      { tag: 'mul_table', weight: 0.2 },
    ],
    20,
    rng
  );
  assert.equal(weighted.length, 20);
  const counts = new Map<string, number>();
  for (let i = 0; i < weighted.length; i += 1) {
    const q = weighted[i];
    counts.set(q.primaryTag, (counts.get(q.primaryTag) ?? 0) + 1);
    if (i > 0) {
      assert.notEqual(q.primaryTag, weighted[i - 1].primaryTag);
    }
    const key = canonicalExpressionKey(q.expression);
    for (let j = Math.max(0, i - 6); j < i; j += 1) {
      assert.notEqual(key, canonicalExpressionKey(weighted[j].expression));
    }
  }
  assert.equal(counts.get('add_100_carry'), 10);
  assert.equal(counts.get('sub_100_borrow'), 6);
  assert.equal(counts.get('mul_table'), 4);

  // Adaptive level session tilts toward weak tag
  const tilted = generateLevelSession('L2', 20, makeSeededRng(7), {
    sub_100_borrow: 3.0,
    add_100_no_carry: 0.1,
    add_100_carry: 0.1,
    sub_100_no_borrow: 0.1,
  });
  const borrowCount = tilted.filter((q) => q.primaryTag === 'sub_100_borrow').length;
  const distinctTags = new Set(tilted.map((q) => q.primaryTag));
  assert.ok(borrowCount >= 9 && borrowCount <= 12);
  assert.equal(distinctTags.size, 4);
});

test('computeMultiSessionReview, Empirical Bayes computeTagStats, and spaced extractReviewQueue work accurately', () => {
  const demo = buildSampleDemoData();
  const review = computeMultiSessionReview(demo.sessions);
  assert.equal(review.sessionCount, demo.sessions.length);
  assert.ok(review.totalQuestions >= 20);
  assert.ok(review.p90Ms >= review.p50Ms);
  assert.ok(['impulsive', 'hesitant', 'steady'].includes(review.speedAccuracyStyle));
  assert.ok(review.thinkSharePct >= 0 && review.thinkSharePct <= 100);
  assert.ok(review.insights.length > 0);
  assert.ok(review.errorBreakdown.length > 0);

  const allRecords = demo.sessions.flatMap((s) => s.records);
  const tagStats = computeTagStats(allRecords);
  assert.ok(tagStats.length > 0);
  for (const stat of tagStats) {
    assert.ok(stat.masteryScore >= 0 && stat.masteryScore <= 100);
    assert.ok(['improving', 'declining', 'steady'].includes(stat.trend));
    assert.ok(stat.p90Ms >= stat.p50Ms);
    assert.ok(stat.hesitationRate >= 0 && stat.hesitationRate <= 1);
  }

  const queue = extractReviewQueue(demo.sessions);
  assert.ok(queue.length > 0);
  for (let i = 1; i < queue.length; i += 1) {
    assert.ok((queue[i - 1].priorityScore ?? 0) >= (queue[i].priorityScore ?? 0));
  }
  const withTrace = queue.find((item) => (item.lastInputPath?.length ?? 0) > 0);
  assert.ok(withTrace);
});

test('TECHNIQUE_LIBRARY covers all 23 tags and AI lesson/habit/proxy/backup round-trip cleanly', () => {
  assert.equal(Object.keys(TECHNIQUE_LIBRARY).length, ALL_TAG_IDS.length);
  for (const tag of ALL_TAG_IDS) {
    const guide = getTechniqueGuide(tag);
    assert.equal(guide.tag, tag);
    assert.ok(guide.name.length > 0);
    assert.ok(guide.mnemonic.length > 0);
    assert.ok(guide.formula.length > 0);
    assert.ok(guide.steps.length >= 2);
    assert.ok(guide.pitfall.length > 0);
  }

  const lesson = parseAndValidateTechniqueLesson(
    JSON.stringify({
      title: '两位数借位减法·凑整破十提速课',
      core_method: '被减数够不够先看个位，借位不够十位少一、个位加十减。',
      why_it_happens: '你在 83 - 47 时先敲 4 再退格改 3，说明借位十位退一容易后知后觉。',
      walkthrough: [
        {
          expression: '83 - 47',
          steps: ['3 < 7 必须借位', '十位先算 7 - 4 = 3', '个位 13 - 7 = 6，得 36'],
          answer: '36',
        },
      ],
      micro_drills: [
        {
          expression: '72 - 38',
          steps: ['十位退一 6 - 3 = 3，个位 12 - 8 = 4'],
          answer: '34',
        },
      ],
    }),
    'sub_100_borrow',
    'Google AI Studio',
    'gemini-2.5-flash',
    { resolvedModel: 'gemini-2.5-flash-001', latencyMs: 420 }
  );
  assert.equal(lesson.tag, 'sub_100_borrow');
  assert.equal(lesson.resolvedModel, 'gemini-2.5-flash-001');
  assert.equal(lesson.walkthrough.length, 1);
  assert.equal(lesson.micro_drills.length, 1);

  const diag = parseAndValidateDiagnosis(
    JSON.stringify({
      diagnosis_summary: '借位减法首键较快但退格较多，需放慢半拍锁定十位。',
      habit_analysis: '思考占比 62%，错题集中在十位未减 1 后的回改。',
      multi_session_review: '近三轮正确率提升 8%，末段略显疲劳。',
      tips: ['遇到借位先心算十位减一'],
      next_stage: {
        stage_name: '阶段2 · 借位专攻',
        daily_questions: 15,
        target_accuracy: 0.9,
        target_avg_ms: 2800,
        weights: [{ tag: 'sub_100_borrow', weight: 1 }],
      },
    }),
    'Google AI Studio',
    'gemini-2.5-flash'
  );
  assert.ok(diag.habit_analysis?.includes('62%'));
  assert.ok(diag.multi_session_review?.includes('8%'));

  setActiveNetworkProxy({
    mode: 'custom',
    host: '127.0.0.1',
    port: 3067,
    protocol: 'socks',
  });
  assert.deepEqual(getActiveNetworkProxy(), {
    mode: 'custom',
    host: '127.0.0.1',
    port: 3067,
    protocol: 'socks',
  });
  setActiveNetworkProxy({
    mode: 'auto',
    host: '127.0.0.1',
    port: 3066,
    protocol: 'http',
  });

  const base = createInitialState();
  base.settings.networkProxy = {
    mode: 'custom',
    host: '127.0.0.1',
    port: 3066,
    protocol: 'http',
  };
  base.lessons = [
    {
      ...lesson,
      chat: [{ id: 'm1', role: 'user', content: '怎么记忆更快？', createdAt: 1700000000000 }],
    },
  ];
  const backup = createBackupPayload(base, false);
  const restored = parseBackupPayload(JSON.stringify(backup), createInitialState());
  assert.equal(restored.settings.networkProxy?.mode, 'custom');
  assert.equal(restored.settings.networkProxy?.port, 3066);
  assert.equal(restored.lessons?.length, 1);
  assert.equal(restored.lessons?.[0].chat?.length, 1);
});

test('extractJsonFromModelOutput and parseAndValidateTechniqueLesson handle thinking tags, raw newlines, LaTeX escapes, trailing commas, and aliases', () => {
  // 1. Closed thinking tag + prose with braces + raw newline + trailing comma + LaTeX \times/\div
  const messyOutput = [
    '<think>Let me note {internal scratch} before answering.</think>',
    '思路说明如下 {非JSON注释}：',
    '```json',
    '{',
    '  "lesson": {',
    '    "title": "凑整乘法技巧",',
    '    "coreMethod": "先算 25 \\times 4 = 100\n再计算余数",',
    '    "whyItHappens": "直觉硬算\t容易丢位",',
    '    "walkthrough": [',
    '      { "question": "25 \\times 36", "steps": ["拆成 25\\times4\\times9", "100\\times9"], "solution": 900, },',
    '    ],',
    '    "microDrills": [',
    '      { "expr": "72 \\div 8", "steps": ["口诀八九七十二"], "result": "9", },',
    '    ],',
    '  },',
    '}',
    '```',
  ].join('\n');

  const extracted = extractJsonFromModelOutput(messyOutput) as Record<string, unknown>;
  assert.ok(extracted && typeof extracted === 'object');
  const lesson = parseAndValidateTechniqueLesson(
    messyOutput,
    'mul_2x1',
    'DeepSeek',
    'deepseek-flash'
  );
  assert.equal(lesson.title, '凑整乘法技巧');
  assert.ok(lesson.core_method.includes('25 × 4 = 100'));
  assert.ok(lesson.walkthrough[0].expression.includes('25 × 36'));
  assert.equal(lesson.walkthrough[0].answer, '900');
  assert.equal(lesson.micro_drills[0].answer, '9');

  // 2. Unclosed <think> before JSON object + stringified JSON
  const unclosedThink = `<think>分析错因中...\n{"core_method":"先凑十再加","walkthrough":[]}`;
  const unclosedParsed = extractJsonFromModelOutput(unclosedThink) as Record<
    string,
    unknown
  >;
  assert.equal(unclosedParsed.core_method, '先凑十再加');

  const doubleEncoded = JSON.stringify(
    JSON.stringify({ core_method: '破十法分步减', walkthrough: [] })
  );
  const unwrapped = extractJsonFromModelOutput(doubleEncoded) as Record<
    string,
    unknown
  >;
  assert.equal(unwrapped.core_method, '破十法分步减');
});

test('upgraded analytics and diagnosis algorithms calibrate latency, detect prerequisite bottlenecks, and rank recommendations', () => {
  assert.equal(ALL_TAG_IDS.length, Object.keys(TAG_EXPECTED_MS).length);
  assert.ok(getWinsorizedDurationMs(120000, 'add_20_carry') < 120000);
  assert.equal(classifyErrorPattern('48', '56', '7 × 8'), 'ones_digit_slip');

  const now = 1_750_000_000_000;
  const makeRec = (
    sessionId: string,
    id: string,
    tag: (typeof ALL_TAG_IDS)[number],
    expression: string,
    correctAnswer: string,
    isCorrect: boolean,
    durationMs: number,
    timestamp: number
  ) => ({
    id,
    sessionId,
    questionId: `q_${id}`,
    expression,
    level: TAG_CATALOG[tag].level,
    primaryTag: tag,
    tags: [tag],
    correctAnswer,
    userInput: isCorrect ? correctAnswer : '99',
    isCorrect,
    durationMs,
    timestamp,
    errorPattern: isCorrect ? undefined : classifyErrorPattern('99', correctAnswer, expression),
  });

  // L2 prerequisite weak (sub_100_borrow) while L4 div_multi already attempted
  const sessions = [
    {
      id: 's_prev',
      mode: 'level' as const,
      stageName: 'L2 + L4 综合',
      startedAt: now - 3 * 86_400_000,
      finishedAt: now - 3 * 86_400_000 + 60_000,
      totalQuestions: 4,
      correctCount: 2,
      accuracy: 0.5,
      avgMs: 4200,
      records: [
        makeRec('s_prev', 'r1', 'sub_100_borrow', '73 - 28', '45', false, 5200, now - 3 * 86_400_000),
        makeRec('s_prev', 'r2', 'sub_100_borrow', '64 - 19', '45', false, 4800, now - 3 * 86_400_000 + 1000),
        makeRec('s_prev', 'r3', 'div_multi', '168 ÷ 7', '24', false, 7200, now - 3 * 86_400_000 + 2000),
        makeRec('s_prev', 'r4', 'div_multi', '144 ÷ 6', '24', true, 6400, now - 3 * 86_400_000 + 3000),
      ],
    },
    {
      id: 's_now',
      mode: 'plan' as const,
      stageName: '进阶练习',
      startedAt: now - 30_000,
      finishedAt: now,
      totalQuestions: 4,
      correctCount: 2,
      accuracy: 0.5,
      avgMs: 4000,
      records: [
        makeRec('s_now', 'r5', 'sub_100_borrow', '81 - 37', '44', false, 4600, now - 20_000),
        makeRec('s_now', 'r6', 'div_multi', '156 ÷ 6', '26', false, 6800, now - 15_000),
        makeRec('s_now', 'r7', 'add_100_carry', '47 + 38', '85', true, 2200, now - 10_000),
        makeRec('s_now', 'r8', 'add_100_carry', '29 + 54', '83', true, 2200, now - 5_000),
      ],
    },
  ];

  const baseline = computeDiagnosticBaseline(sessions, DEFAULT_PLAN);
  assert.ok(baseline.prerequisiteBottlenecks.some((b) => b.prereqTag === 'sub_100_borrow'));
  assert.equal(typeof baseline.normalizedSpeedTrend.normalizedSpeedDeltaPct, 'number');
  assert.ok(baseline.candidateFocusTags.length > 0);
  assert.equal(baseline.candidateFocusTags[0].tag, 'sub_100_borrow');

  // Algorithm fallback recommendation works when no diagnosis or coach override exists
  const algoRecs = computeRecommendedFocusTags(sessions, DEFAULT_PLAN, null, null);
  assert.equal(algoRecs.source, 'algorithm');
  assert.equal(algoRecs.items[0].tag, 'sub_100_borrow');

  // parseAndValidateDiagnosis parses recommended_focus_tags and clamps target_avg_ms via expectedMs calibration
  const diag = parseAndValidateDiagnosis(
    JSON.stringify({
      diagnosis_summary: '两位数退位减法借位较慢，建议先固底。',
      tips: ['先减整十再减个位余数'],
      recommended_focus_tags: [
        { tag: 'sub_100_borrow', priority: 'high', reason: '前置退位正确率偏低' },
        { tag: 'mul_2x1', priority: 'consolidate', reason: '巩固两位乘一位' },
      ],
      next_stage: {
        stage_name: 'L1-L3 基础强化',
        daily_questions: 25,
        target_accuracy: 0.92,
        target_avg_ms: 15000,
        weights: [{ tag: 'sub_100_borrow', weight: 1 }],
      },
    }),
    'DeepSeek',
    'deepseek-flash',
    { calibration: { tagExpectedMs: TAG_EXPECTED_MS } }
  );
  assert.equal(diag.recommended_focus_tags?.[0]?.tag, 'sub_100_borrow');
  assert.ok(diag.next_stage.target_avg_ms < 15000);

  // Precedence: ai_coach > ai_diagnosis > algorithm
  const diagRecs = computeRecommendedFocusTags(sessions, DEFAULT_PLAN, diag, null);
  assert.equal(diagRecs.source, 'ai_diagnosis');
  const coachRecs = computeRecommendedFocusTags(sessions, DEFAULT_PLAN, diag, {
    updatedAt: now,
    summary: 'AI 实时建议主攻小数乘法',
    items: [{ tag: 'dec_mul_int', priority: 'high', reason: '专项提速', source: 'ai_coach' }],
  });
  assert.equal(coachRecs.source, 'ai_coach');
  assert.equal(coachRecs.items[0].tag, 'dec_mul_int');
});

test('buildCompressedDiagnosisPayload keeps 50-session retrospective bounded under 1000 tokens and isolates single-session scope', () => {
  const demo = buildSampleDemoData();
  const baseRecords = demo.sessions.flatMap((s) => s.records);
  const template20 = Array.from({ length: 20 }, (_, i) => {
    const src = baseRecords[i % baseRecords.length];
    return { ...src };
  });

  const baseTime = Date.now() - 50 * 86_400_000;
  const manySessions = Array.from({ length: 50 }, (_, sIdx) => {
    const startedAt = baseTime + sIdx * 86_400_000;
    const finishedAt = startedAt + 65_000;
    const recs = template20.map((r, rIdx) => {
      const ts = startedAt + rIdx * 3_000;
      const isCorrect = sIdx >= 35 ? rIdx % 10 !== 0 : rIdx % 5 !== 0;
      return {
        ...r,
        id: `rec_${sIdx}_${rIdx}`,
        questionId: `q_${sIdx}_${rIdx}`,
        isCorrect,
        userInput: isCorrect ? r.correctAnswer : '99',
        durationMs: Math.max(900, (r.durationMs || 2200) - sIdx * 12),
        timestamp: ts,
      };
    });
    return {
      ...demo.sessions[0],
      id: `sess_${sIdx}`,
      startedAt,
      finishedAt,
      totalQuestions: recs.length,
      correctCount: recs.filter((x) => x.isCorrect).length,
      accuracy: recs.filter((x) => x.isCorrect).length / recs.length,
      avgMs: Math.round(recs.reduce((sum, x) => sum + x.durationMs, 0) / recs.length),
      records: recs,
    };
  });

  const singleCompressed = buildCompressedDiagnosisPayload(
    manySessions,
    DEFAULT_PLAN,
    'single'
  );
  assert.equal(singleCompressed.scope, 'single');
  assert.equal(singleCompressed.sessionsAnalyzed, 1);
  assert.equal(singleCompressed.sessionId, 'sess_49');
  assert.equal(singleCompressed.totalQuestions, 20);
  const singlePayload = singleCompressed.payload as {
    m: string;
    s: { d?: { pn: number } };
  };
  assert.equal(singlePayload.m, 's');
  assert.equal(singlePayload.s.d?.pn, 49);
  const singlePayloadTok = estimateTokenCount(JSON.stringify(singlePayload));
  assert.ok(singlePayloadTok < 650, `single payload too large: ${singlePayloadTok}`);

  const summaryCompressed = buildCompressedDiagnosisPayload(
    manySessions,
    DEFAULT_PLAN,
    'summary'
  );
  assert.equal(summaryCompressed.scope, 'summary');
  assert.equal(summaryCompressed.sessionsAnalyzed, 50);
  assert.equal(summaryCompressed.totalQuestions, 1000);
  const summaryPayload = summaryCompressed.payload as {
    m: string;
    ep: Array<{ k: string; sc: number; q: number }>;
    tg: unknown[];
  };
  assert.equal(summaryPayload.m, 'sum');
  assert.equal(summaryPayload.ep.length, 3);
  assert.deepEqual(
    summaryPayload.ep.map((e) => e.k),
    ['early', 'mid', 'recent']
  );
  assert.ok(summaryPayload.tg.length <= 7);
  const summaryPayloadTok = estimateTokenCount(JSON.stringify(summaryPayload));
  assert.ok(summaryPayloadTok < 1000, `summary payload exceeded 1000 tokens: ${summaryPayloadTok}`);

  const singleEst = estimateDiagnosisPromptTokens(manySessions, DEFAULT_PLAN, 'single');
  const summaryEst = estimateDiagnosisPromptTokens(manySessions, DEFAULT_PLAN, 'summary');
  assert.ok(singleEst.estimatedInputTokens < summaryEst.estimatedInputTokens);
  assert.ok(
    summaryEst.estimatedInputTokens < 1900,
    `summary total input too large: ${summaryEst.estimatedInputTokens}`
  );
});

test('computeDiagnosisEligibility tracks single vs summary diagnosis scopes independently', () => {
  const demo = buildSampleDemoData();
  const s1 = { ...demo.sessions[0], id: 'sess_1', startedAt: 1000, finishedAt: 2000 };
  const s2 = { ...demo.sessions[0], id: 'sess_2', startedAt: 3000, finishedAt: 4000 };
  const baseDiag = demo.diagnoses[0];

  const singleDiagForS1 = {
    ...baseDiag,
    id: 'diag_s1',
    scope: 'single' as const,
    sourceSessionId: 'sess_1',
    sourceSessionCount: 1,
    sourceLastSessionAt: 2000,
    createdAt: 2100,
  };

  // Single scope sees s2 is not yet diagnosed; summary scope still has no summary diagnosis
  const singleNext = computeDiagnosisEligibility([s1, s2], [singleDiagForS1], 'single');
  assert.equal(singleNext.canGenerateNew, true);
  assert.equal(singleNext.targetSessionId, 'sess_2');

  const summaryFirst = computeDiagnosisEligibility([s1, s2], [singleDiagForS1], 'summary');
  assert.equal(summaryFirst.canGenerateNew, true);
  assert.equal(summaryFirst.reason, 'first_diagnosis');

  // Once s2 has a single diagnosis, single requires new session or overwrite, while summary remains available
  const singleDiagForS2 = {
    ...baseDiag,
    id: 'diag_s2',
    scope: 'single' as const,
    sourceSessionId: 'sess_2',
    sourceSessionCount: 1,
    sourceLastSessionAt: 4000,
    createdAt: 4100,
  };
  const singleDone = computeDiagnosisEligibility([s1, s2], [singleDiagForS2, singleDiagForS1], 'single');
  assert.equal(singleDone.canGenerateNew, false);
  assert.equal(singleDone.canOverwrite, true);
  assert.equal(singleDone.reason, 'no_new_practice');

  const summaryStillPending = computeDiagnosisEligibility([s1, s2], [singleDiagForS2, singleDiagForS1], 'summary');
  assert.equal(summaryStillPending.canGenerateNew, true);
  assert.equal(summaryStillPending.reason, 'first_diagnosis');
});

test('accumulated incremental analysis batches all pending sessions until user triggers analysis', () => {
  const demo = buildSampleDemoData();
  const baseSession = demo.sessions[0];
  const s1 = { ...baseSession, id: 'sess_a', startedAt: 1000, finishedAt: 2000 };
  const s2 = { ...baseSession, id: 'sess_b', startedAt: 3000, finishedAt: 4000 };
  const s3 = { ...baseSession, id: 'sess_c', startedAt: 5000, finishedAt: 6000 };
  const s4 = { ...baseSession, id: 'sess_d', startedAt: 7000, finishedAt: 8000 };
  const baseDiag = demo.diagnoses[0];

  // Before any incremental analysis, all 3 completed sessions accumulate together
  const pending3 = selectPendingIncrementalSessions([s1, s2, s3], []);
  assert.deepEqual(
    pending3.map((s) => s.id),
    ['sess_a', 'sess_b', 'sess_c']
  );

  const elig3 = computeDiagnosisEligibility([s1, s2, s3], [], 'single');
  assert.equal(elig3.canGenerateNew, true);
  assert.equal(elig3.newSessionsCount, 3);
  assert.equal(elig3.newQuestionsCount, s1.totalQuestions + s2.totalQuestions + s3.totalQuestions);
  assert.deepEqual(elig3.pendingSessionIds, ['sess_a', 'sess_b', 'sess_c']);

  // Compressing the 3-session accumulated batch keeps all 3 sessions inside 'single' scope
  const batchCompressed = buildCompressedDiagnosisPayload([s1, s2, s3], DEFAULT_PLAN, 'single', {
    targetSessions: pending3,
  });
  assert.equal(batchCompressed.scope, 'single');
  assert.equal(batchCompressed.sessionsAnalyzed, 3);
  assert.deepEqual(batchCompressed.sessionIds, ['sess_a', 'sess_b', 'sess_c']);
  assert.equal(
    batchCompressed.totalQuestions,
    s1.totalQuestions + s2.totalQuestions + s3.totalQuestions
  );

  // Estimate prompt tokens with diagnoses uses the accumulated pending batch
  const batchEst = estimateDiagnosisPromptTokens([s1, s2, s3], DEFAULT_PLAN, 'single', []);
  assert.equal(batchEst.sessionsAnalyzed, 3);

  // Once user clicks Analyze and saves a diagnosis covering s1..s3, pending queue resets to 0
  const diagBatch1 = {
    ...baseDiag,
    id: 'diag_batch_1',
    scope: 'single' as const,
    sourceSessionId: 'sess_c',
    sourceSessionIds: ['sess_a', 'sess_b', 'sess_c'],
    sourceSessionCount: 3,
    sourceLastSessionAt: 6000,
    createdAt: 6100,
  };
  const pendingAfter = selectPendingIncrementalSessions([s1, s2, s3], [diagBatch1]);
  assert.equal(pendingAfter.length, 0);

  const eligDone = computeDiagnosisEligibility([s1, s2, s3], [diagBatch1], 'single');
  assert.equal(eligDone.canGenerateNew, false);
  assert.equal(eligDone.canOverwrite, true);
  assert.equal(eligDone.newSessionsCount, 0);

  // Overwrite re-selects the exact 3 sessions covered by the latest diagnosis
  const overwriteTargets = selectSessionsForOverwriteSingle([s1, s2, s3], [diagBatch1]);
  assert.deepEqual(
    overwriteTargets.map((s) => s.id),
    ['sess_a', 'sess_b', 'sess_c']
  );

  // Completing a 4th session starts a brand-new accumulated batch containing only s4
  const pendingNext = selectPendingIncrementalSessions([s1, s2, s3, s4], [diagBatch1]);
  assert.deepEqual(
    pendingNext.map((s) => s.id),
    ['sess_d']
  );
  const eligNext = computeDiagnosisEligibility([s1, s2, s3, s4], [diagBatch1], 'single');
  assert.equal(eligNext.canGenerateNew, true);
  assert.equal(eligNext.newSessionsCount, 1);
  assert.deepEqual(eligNext.pendingSessionIds, ['sess_d']);
});

test('thinking budget never silently downgrades and scales output tokens and timeouts appropriately', () => {
  const tasks = [
    'diagnosis_single',
    'diagnosis_summary',
    'diagnosis',
    'lesson',
    'recommend',
    'chat',
    'test',
  ] as const;

  for (const task of tasks) {
    assert.equal(
      resolveTaskThinkingMode(
        'gemini',
        'gemini-2.5-pro',
        'max',
        'https://generativelanguage.googleapis.com/v1beta',
        task
      ),
      'max'
    );
    assert.equal(
      resolveTaskThinkingMode(
        'gemini',
        'gemini-2.5-flash',
        'high',
        'https://generativelanguage.googleapis.com/v1beta',
        task
      ),
      'high'
    );
    assert.equal(
      resolveTaskThinkingMode('deepseek', 'deepseek-chat', 'high', '', task),
      'high'
    );
    assert.equal(
      resolveTaskThinkingMode('qwen', 'qwen3-max', 'medium', '', task),
      'medium'
    );
  }

  // Output token ceiling always exceeds explicit thinkingBudget + visible answer budget
  const g25High = buildGeminiThinkingConfig('gemini-2.5-flash', 'high');
  assert.equal(g25High?.thinkingBudget, 16384);
  const highMaxTokens = resolveMaxOutputTokens(
    'diagnosis_single',
    'high',
    true,
    g25High?.thinkingBudget
  );
  assert.ok(highMaxTokens >= 16384 + 1600, `Expected >= 17984, got ${highMaxTokens}`);

  const g25Max = buildGeminiThinkingConfig('gemini-2.5-pro', 'max');
  assert.equal(g25Max?.thinkingBudget, 24576);
  const maxTokens = resolveMaxOutputTokens(
    'diagnosis_summary',
    'max',
    true,
    g25Max?.thinkingBudget
  );
  assert.ok(maxTokens >= 24576 + 2000, `Expected >= 26576, got ${maxTokens}`);

  // High / max tiers get generous timeouts so reasoning requests do not abort prematurely
  assert.ok(resolveThinkingTimeoutMs('high', 90_000, false) >= 180_000);
  assert.ok(resolveThinkingTimeoutMs('max', 90_000, false) >= 240_000);
  assert.ok(resolveThinkingTimeoutMs('high', 25_000, true) >= 60_000);
});

test('daily practice check-in engine computes streaks, monthly calendar, and backup persistence accurately', () => {
  const demo = buildSampleDemoData();
  const baseSession = demo.sessions[0];

  // Fix a reference date: 2026-05-15 14:00 local time
  const makeTs = (year: number, month: number, day: number, hour = 10) =>
    new Date(year, month - 1, day, hour, 0, 0, 0).getTime();
  const nowTs = makeTs(2026, 5, 15, 14);

  const day13 = {
    ...baseSession,
    id: 's_13',
    startedAt: makeTs(2026, 5, 13, 9),
    finishedAt: makeTs(2026, 5, 13, 9) + 60_000,
    totalQuestions: 25,
    correctCount: 23,
    accuracy: 23 / 25,
  };
  const day14 = {
    ...baseSession,
    id: 's_14',
    startedAt: makeTs(2026, 5, 14, 9),
    finishedAt: makeTs(2026, 5, 14, 9) + 60_000,
    totalQuestions: 20,
    correctCount: 19,
    accuracy: 19 / 20,
  };
  // Earlier historical 3-day streak on May 1-3
  const day1 = { ...day14, id: 's_01', startedAt: makeTs(2026, 5, 1), finishedAt: makeTs(2026, 5, 1) + 60_000 };
  const day2 = { ...day14, id: 's_02', startedAt: makeTs(2026, 5, 2), finishedAt: makeTs(2026, 5, 2) + 60_000 };
  const day3 = { ...day14, id: 's_03', startedAt: makeTs(2026, 5, 3), finishedAt: makeTs(2026, 5, 3) + 60_000 };

  // Today (May 15) has no session yet -> streak preserves yesterday's 2-day run (May 13-14), longest is 3 (May 1-3)
  const summaryBeforeToday = computeCheckinSummary(
    [day1, day2, day3, day13, day14],
    {},
    20,
    nowTs
  );
  assert.equal(summaryBeforeToday.today.dateKey, '2026-05-15');
  assert.equal(summaryBeforeToday.today.isCheckedIn, false);
  assert.equal(summaryBeforeToday.currentStreak, 2);
  assert.equal(summaryBeforeToday.longestStreak, 3);
  assert.equal(summaryBeforeToday.totalCheckinDays, 5);
  assert.equal(summaryBeforeToday.recent7Days.length, 7);

  // Manual check-in on May 15 extends currentStreak to 3 and marks today checked in
  const manualCheckins = {
    '2026-05-15': {
      dateKey: '2026-05-15',
      checkedInAt: nowTs,
      note: '坚持练习两位借位减法',
    },
  };
  const summaryAfterCheckin = computeCheckinSummary(
    [day1, day2, day3, day13, day14],
    manualCheckins,
    20,
    nowTs
  );
  assert.equal(summaryAfterCheckin.today.isCheckedIn, true);
  assert.equal(summaryAfterCheckin.today.status, 'checked_in');
  assert.equal(summaryAfterCheckin.today.note, '坚持练习两位借位减法');
  assert.equal(summaryAfterCheckin.currentStreak, 3);
  assert.equal(summaryAfterCheckin.longestStreak, 3);
  assert.equal(summaryAfterCheckin.totalCheckinDays, 6);

  // Monthly calendar builds Monday-first grid covering May 2026 (May 1, 2026 is Friday -> 4 leading padding cells)
  const todayKey = toLocalDateKey(nowTs);
  assert.equal(todayKey, '2026-05-15');
  const cells = buildMonthlyCalendar(2026, 4, summaryAfterCheckin.dayMap, todayKey, 20);
  assert.equal(cells.length % 7, 0);
  const inMonthCheckedCount = cells.filter(
    (c) => c.inCurrentMonth && c.summary.isCheckedIn
  ).length;
  assert.equal(inMonthCheckedCount, 6);
  const may15Cell = cells.find((c) => c.dateKey === '2026-05-15');
  assert.ok(may15Cell?.isToday);
  assert.equal(may15Cell?.summary.isCheckedIn, true);

  // Check-ins round-trip cleanly through JSON backup export & restore
  const initial = createInitialState();
  const withCheckins = { ...initial, checkins: manualCheckins };
  const backupJson = JSON.stringify(createBackupPayload(withCheckins));
  const parsed = parseBackupPayload(backupJson, initial);
  assert.equal(parsed.checkins?.['2026-05-15']?.note, '坚持练习两位借位减法');
});

test('theme preference supports system auto mode, sanitization, cycling, and backup compatibility', () => {
  assert.equal(createInitialState().settings.theme, 'system');

  assert.equal(sanitizeTheme('system'), 'system');
  assert.equal(sanitizeTheme('light'), 'light');
  assert.equal(sanitizeTheme('dark'), 'dark');
  assert.equal(sanitizeTheme('invalid'), 'system');
  assert.equal(sanitizeTheme(undefined), 'system');

  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');

  assert.equal(getNextThemePreference('system'), 'light');
  assert.equal(getNextThemePreference('light'), 'dark');
  assert.equal(getNextThemePreference('dark'), 'system');

  const base = createInitialState();
  assert.equal(
    normalizeLoadedState({ ...base, settings: { ...base.settings, theme: 'light' } }).settings.theme,
    'light'
  );
  assert.equal(
    normalizeLoadedState({ ...base, settings: { ...base.settings, theme: 'dark' } }).settings.theme,
    'dark'
  );
  assert.equal(
    normalizeLoadedState({ ...base, settings: { ...base.settings, theme: 'sepia' } }).settings.theme,
    'system'
  );

  const darkBackup = JSON.stringify(
    createBackupPayload({ ...base, settings: { ...base.settings, theme: 'dark' } })
  );
  assert.equal(parseBackupPayload(darkBackup, base).settings.theme, 'dark');

  const legacyLightBackup = JSON.stringify(
    createBackupPayload({ ...base, settings: { ...base.settings, theme: 'light' } })
  );
  assert.equal(parseBackupPayload(legacyLightBackup, base).settings.theme, 'light');

  const invalidBackup = JSON.parse(darkBackup);
  invalidBackup.data.settings.theme = 'oled-auto';
  assert.equal(
    parseBackupPayload(JSON.stringify(invalidBackup), base).settings.theme,
    'system'
  );
});

test('synthesizeFeedbackSamples produces calibrated bounded waveforms and audio/haptics stay safe in Node', () => {
  const sampleRate = 44100;
  const minPeaks: Record<SoundFeedbackType, number> = {
    tap: 0.3,
    util: 0.25,
    ui: 0.15,
    correct: 0.25,
    wrong: 0.25,
  };
  const first3MsSamples = Math.round(sampleRate * 0.003);

  for (const type of Object.keys(minPeaks) as SoundFeedbackType[]) {
    const samples = synthesizeFeedbackSamples(type, sampleRate);
    assert.ok(samples instanceof Float32Array);
    assert.ok(samples.length > 0, `${type} samples should be non-empty`);

    let peak = 0;
    let earlyEnergy = 0;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      assert.ok(Number.isFinite(s), `${type}[${i}] must be finite`);
      assert.ok(s >= -1 && s <= 1, `${type}[${i}] must lie within [-1, 1]`);
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      if (i < first3MsSamples) earlyEnergy += abs;
    }

    assert.ok(
      peak >= minPeaks[type],
      `${type} peak ${peak.toFixed(3)} should be >= ${minPeaks[type]}`
    );
    assert.ok(
      earlyEnergy > 0.05,
      `${type} should have immediate transient energy in first 3ms (got ${earlyEnergy.toFixed(4)})`
    );

    // Deterministic repeatability
    const replay = synthesizeFeedbackSamples(type, sampleRate);
    assert.equal(replay.length, samples.length);
    assert.equal(replay[0], samples[0]);
    assert.equal(replay[Math.floor(samples.length / 2)], samples[Math.floor(samples.length / 2)]);
  }

  // Node/SSR safety (no window/document/AudioContext)
  assert.doesNotThrow(() => warmUpAudio());
  assert.doesNotThrow(() => setAudioKeepAlive(true));
  assert.doesNotThrow(() => setAudioKeepAlive(false));
  for (const type of Object.keys(minPeaks) as SoundFeedbackType[]) {
    assert.doesNotThrow(() => playFeedbackTone(type, true));
    assert.doesNotThrow(() => playFeedbackTone(type, false));
  }
  for (const h of ['selection', 'light', 'medium', 'success', 'error'] as const) {
    assert.doesNotThrow(() => triggerHaptic(h));
  }
});

function makeSimAttempt(
  q: Question,
  idx: number,
  isCorrect: boolean,
  durationMs: number,
  opts?: {
    backspaceCount?: number;
    clearCount?: number;
    selfCorrected?: boolean;
    errorPattern?: AttemptRecord['errorPattern'];
  }
): AttemptRecord {
  return {
    id: `sim_att_${idx}`,
    sessionId: 'sim_sess',
    timestamp: 1700000000000 + idx * 4000,
    expression: q.expression,
    userInput: isCorrect ? q.answer : '0',
    correctAnswer: q.answer,
    isCorrect,
    durationMs,
    level: q.level,
    primaryTag: q.primaryTag,
    tags: q.tags,
    backspaceCount: opts?.backspaceCount ?? 0,
    clearCount: opts?.clearCount ?? 0,
    selfCorrected: opts?.selfCorrected ?? false,
    errorPattern: isCorrect ? undefined : opts?.errorPattern ?? 'other_calc_error',
    difficulty: q.difficulty,
    intensity: q.intensity,
    adaptivePhase: q.adaptivePhase,
  };
}

test('all 23 tags preserve exact decimal arithmetic, Unicode operators, and carry/borrow invariants across intensities 0, 0.5, 1.0', () => {
  const rng = makeSeededRng(2026);
  for (const intensity of [0, 0.5, 1.0]) {
    for (const tag of ALL_TAG_IDS) {
      for (let i = 0; i < 30; i += 1) {
        const q = generateQuestionByTag(tag, rng, intensity);
        assert.ok(!q.expression.includes('*') && !q.expression.includes('/'));
        const expected = evalExpressionExact(q.expression);
        assert.equal(
          q.answer,
          formatDecimalExact(expected),
          `tag=${tag} intensity=${intensity} expr="${q.expression}" got=${q.answer}`
        );
        assert.ok(expected.greaterThanOrEqualTo(0));
        if (tag === 'add_20_no_carry') {
          const [a, b] = q.expression.split(' + ').map(Number);
          assert.ok((a % 10) + (b % 10) < 10);
        } else if (tag === 'add_20_carry') {
          const [a, b] = q.expression.split(' + ').map(Number);
          assert.ok((a % 10) + (b % 10) >= 10);
        } else if (tag === 'sub_20_no_borrow') {
          const [a, b] = q.expression.split(' - ').map(Number);
          assert.ok(a >= b && (a % 10) >= b);
        } else if (tag === 'sub_20_borrow') {
          const [a, b] = q.expression.split(' - ').map(Number);
          assert.ok(a % 10 < b);
        } else if (tag === 'add_100_no_carry') {
          const [a, b] = q.expression.split(' + ').map(Number);
          assert.ok((a % 10) + (b % 10) < 10 && a + b <= 99);
        } else if (tag === 'add_100_carry') {
          const [a, b] = q.expression.split(' + ').map(Number);
          assert.ok((a % 10) + (b % 10) >= 10 && a + b <= 99);
        } else if (tag === 'sub_100_no_borrow') {
          const [a, b] = q.expression.split(' - ').map(Number);
          assert.ok(a > b && (a % 10) >= (b % 10));
        } else if (tag === 'sub_100_borrow') {
          const [a, b] = q.expression.split(' - ').map(Number);
          assert.ok(a > b && (a % 10) < (b % 10));
        } else if (tag === 'dec_div_exact') {
          const [dividendStr, divisorStr] = q.expression.split(' ÷ ');
          assert.equal(formatDecimalExact(new Decimal(q.answer).mul(divisorStr)), dividendStr);
          const frac = q.answer.split('.')[1] ?? '';
          assert.ok(frac.length <= 2);
        }
      }
    }
  }
});

test('generateQuestionByTag stays deterministic and omits difficulty when intensity is undefined', () => {
  const r1 = makeSeededRng(31415);
  const r2 = makeSeededRng(31415);
  for (const tag of ALL_TAG_IDS) {
    const q1 = generateQuestionByTag(tag, r1);
    const q2 = generateQuestionByTag(tag, r2, undefined);
    assert.equal(q1.expression, q2.expression);
    assert.equal(q1.answer, q2.answer);
    assert.equal(q1.difficulty, undefined);
    assert.equal(q1.intensity, undefined);
  }
});

test('adaptive profile cold start, sanitization, draft recovery, and backup round-trip work safely', () => {
  // Cold start from empty history
  const emptyProfile = resolveAdaptiveProfile(undefined, [], 'L3');
  assert.equal(emptyProfile.skillRating, 36);
  assert.equal(emptyProfile.peakRating, 36);
  assert.equal(emptyProfile.uncertainty, 14);
  assert.equal(emptyProfile.totalQuestions, 0);

  // Cold start from existing L4/L5 sessions
  const histSession: SessionRecord = {
    id: 'hist_1',
    mode: 'level',
    stageName: 'L4',
    startedAt: 1700000000000,
    finishedAt: 1700000060000,
    totalQuestions: 6,
    correctCount: 6,
    accuracy: 1,
    avgMs: 2500,
    records: Array.from({ length: 6 }, (_, i) => ({
      id: `h_${i}`,
      sessionId: 'hist_1',
      timestamp: 1700000000000 + i * 2500,
      expression: '23 × 4',
      userInput: '92',
      correctAnswer: '92',
      isCorrect: true,
      durationMs: 2500,
      level: 'L4' as const,
      primaryTag: 'mul_2x1' as const,
      tags: ['mul_2x1', 'integer', 'L4'],
    })),
  };
  const inferred = resolveAdaptiveProfile(undefined, [histSession], 'L3');
  assert.ok(inferred.skillRating > 42, `Expected inferred anchor > 42, got ${inferred.skillRating}`);

  // Sanitization guards
  assert.deepEqual(sanitizeAdaptivePreferences({ scope: 'bad', pace: 'x', sessionLength: 99 }), DEFAULT_ADAPTIVE_PREFERENCES);
  assert.equal(sanitizeAdaptiveProfile({ skillRating: NaN, peakRating: 40 }), undefined);
  const clamped = sanitizeAdaptiveProfile({ skillRating: 120, peakRating: 10, uncertainty: 99, totalQuestions: 12.4, sessionCount: 2.9 });
  assert.ok(clamped);
  assert.equal(clamped.skillRating, 100);
  assert.equal(clamped.peakRating, 100);
  assert.equal(clamped.uncertainty, 16);
  assert.equal(clamped.totalQuestions, 12);
  assert.equal(clamped.sessionCount, 3);

  // Storage + backup round-trip (plus legacy backup missing adaptive fields)
  const mem = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
      removeItem: (k: string) => { mem.delete(k); },
    },
  };
  try {
    const baseState = createInitialState();
    baseState.settings.adaptivePreferences = {
      scope: 'integer',
      pace: 'ambitious',
      sessionLength: 20,
    };
    baseState.adaptiveProfile = {
      skillRating: 48.5,
      uncertainty: 7.2,
      peakRating: 55.0,
      totalQuestions: 45,
      sessionCount: 3,
      updatedAt: 1700000100000,
    };

    const backup = createBackupPayload(baseState, false);
    const restored = parseBackupPayload(JSON.stringify(backup), createInitialState());
    assert.deepEqual(restored.settings.adaptivePreferences, baseState.settings.adaptivePreferences);
    assert.deepEqual(restored.adaptiveProfile, baseState.adaptiveProfile);

    // Legacy backup without adaptive fields should fall back gracefully
    const legacy = JSON.parse(JSON.stringify(backup));
    delete legacy.data.adaptiveProfile;
    delete legacy.data.settings.adaptivePreferences;
    const legacyRestored = parseBackupPayload(JSON.stringify(legacy), createInitialState());
    assert.deepEqual(legacyRestored.settings.adaptivePreferences, DEFAULT_ADAPTIVE_PREFERENCES);
    assert.equal(legacyRestored.adaptiveProfile, undefined);

    // ActiveDrillDraft with adaptiveState round-trip
    const init = createAdaptiveSession(
      baseState.adaptiveProfile,
      baseState.settings.adaptivePreferences,
      [],
      makeSeededRng(11)
    );
    saveActiveDrillDraft({
      mode: 'adaptive',
      stageName: '心流自由练',
      questions: [init.firstQuestion],
      index: 0,
      records: [],
      startedAt: Date.now(),
      savedAt: Date.now(),
      adaptiveState: init.state,
    });
    const draft = loadActiveDrillDraft();
    assert.ok(draft && draft.mode === 'adaptive' && draft.adaptiveState);
    assert.equal(draft.adaptiveState.skillRating, init.state.skillRating);
    assert.equal(draft.adaptiveState.phase, 'warmup');
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('adaptive simulation 1: strong user in endless mode climbs to new highs via wave challenge-breather cycles', () => {
  const rng = makeSeededRng(505);
  const startProfile = resolveAdaptiveProfile(undefined, [], 'L2'); // D28
  let { state, firstQuestion } = createAdaptiveSession(
    startProfile,
    { scope: 'all', pace: 'balanced', sessionLength: 'endless' },
    [],
    rng
  );
  let q: Question | null = firstQuestion;
  const phases: string[] = [];
  const tags: string[] = [];
  let breatherAfterChallenge = 0;
  let maxAnsweredD = 0;

  for (let i = 0; i < 40 && q; i += 1) {
    phases.push(q.adaptivePhase ?? state.phase);
    tags.push(q.primaryTag);
    if (i > 0 && tags[i] === tags[i - 1]) {
      assert.fail(`Consecutive duplicate tag at ${i}: ${tags[i]}`);
    }
    maxAnsweredD = Math.max(maxAnsweredD, q.difficulty ?? state.currentTargetD);
    const fastMs = Math.round(getAdaptiveExpectedMs(q.primaryTag, q.intensity ?? 0.5) * 0.55);
    const attempt = makeSimAttempt(q, i, true, fastMs);
    const step = stepAdaptiveSession(state, attempt, [], rng);
    if (i > 0 && phases[i - 1] === 'challenge' && step.nextQuestion?.adaptivePhase === 'breather') {
      breatherAfterChallenge += 1;
    }
    state = step.nextState;
    q = step.nextQuestion;
  }

  const summary = buildAdaptiveSessionSummary(state);
  assert.equal(
    summary.peakDifficulty,
    Number(maxAnsweredD.toFixed(1)),
    `peakDifficulty (${summary.peakDifficulty}) must match max answered difficulty (${maxAnsweredD}), ignoring unanswered nextQuestion`
  );
  const finalProfile = finalizeAdaptiveProfile(
    startProfile,
    summary,
    40,
    1700000999000,
    state.sessionConqueredPeak
  );
  assert.ok(summary.endRating > summary.startRating + 20, `Expected strong climb, got ${summary.startRating} -> ${summary.endRating}`);
  assert.equal(summary.newHighReached, true);
  assert.ok(finalProfile.peakRating > startProfile.peakRating + 20);
  assert.ok(summary.challengeCount >= 4, `Expected multiple challenge probes, got ${summary.challengeCount}`);
  assert.ok(phases.includes('breather'), 'Expected mandatory breather phases even on breezy streak');
  assert.ok(breatherAfterChallenge >= 1 || phases.filter((p) => p === 'breather').length >= 3);
});

test('adaptive simulation 2: struggling novice enters recovery and eases difficulty without punitive challenge spikes', () => {
  const rng = makeSeededRng(606);
  const startProfile = resolveAdaptiveProfile(undefined, [], 'L4'); // D54
  let { state, firstQuestion } = createAdaptiveSession(
    startProfile,
    { scope: 'all', pace: 'balanced', sessionLength: 'endless' },
    [],
    rng
  );
  let q: Question | null = firstQuestion;
  const difficulties: number[] = [];

  for (let i = 0; i < 30 && q; i += 1) {
    difficulties.push(q.difficulty ?? state.currentTargetD);
    const slowMs = Math.round(getAdaptiveExpectedMs(q.primaryTag, q.intensity ?? 0.5) * 1.9);
    const attempt = makeSimAttempt(q, i, false, slowMs);
    const step = stepAdaptiveSession(state, attempt, [], rng);
    state = step.nextState;
    q = step.nextQuestion;
  }

  const summary = buildAdaptiveSessionSummary(state);
  assert.ok(summary.recoveryCount >= 1, 'Struggling novice must enter recovery');
  assert.equal(summary.challengeCount, 0, 'Struggling novice must not get challenge spikes');
  assert.ok(difficulties[difficulties.length - 1] < difficulties[0] - 20, `Expected steep drop, got ${difficulties[0]} -> ${difficulties[difficulties.length - 1]}`);
  assert.equal(summary.newHighReached, false);

  // Three consecutive strained (correct but slow/heavy-edit) answers during climb must trigger recovery
  const strainRng = makeSeededRng(607);
  let strainRun = createAdaptiveSession(startProfile, { scope: 'all', pace: 'balanced', sessionLength: 'endless' }, [], strainRng);
  let strainState = strainRun.state;
  let strainQ: Question | null = strainRun.firstQuestion;
  // Pass 2 warmup questions smoothly to reach climb
  for (let i = 0; i < 2 && strainQ; i += 1) {
    const ms = Math.round(getAdaptiveExpectedMs(strainQ.primaryTag, strainQ.intensity ?? 0.5) * 0.9);
    const step = stepAdaptiveSession(strainState, makeSimAttempt(strainQ, i, true, ms), [], strainRng);
    strainState = step.nextState;
    strainQ = step.nextQuestion;
  }
  assert.equal(strainState.phase, 'climb');
  for (let i = 2; i < 5 && strainQ; i += 1) {
    const slowCorrectMs = Math.round(getAdaptiveExpectedMs(strainQ.primaryTag, strainQ.intensity ?? 0.5) * 1.6);
    const step = stepAdaptiveSession(
      strainState,
      makeSimAttempt(strainQ, i, true, slowCorrectMs, { backspaceCount: 2, selfCorrected: true }),
      [],
      strainRng
    );
    strainState = step.nextState;
    strainQ = step.nextQuestion;
  }
  assert.equal(strainState.phase, 'recovery', 'Three consecutive strained answers during climb must trigger recovery');
  assert.ok(strainState.recoveryCount >= 1);

  // Careless fast slip drops gentler than genuine slow struggle
  const fastSlip = evaluateAdaptiveAttempt(
    makeSimAttempt(firstQuestion, 0, false, 700, { errorPattern: 'ones_digit_slip' }),
    2000
  );
  const trueStruggle = evaluateAdaptiveAttempt(
    makeSimAttempt(firstQuestion, 1, false, 3600, { errorPattern: 'other_calc_error' }),
    2000
  );
  assert.ok(fastSlip.perf > trueStruggle.perf, `Fast slip (${fastSlip.perf}) should be gentler than true struggle (${trueStruggle.perf})`);
});

test('adaptive simulation 3: normal flow learner stays in target accuracy band, gets immediate breather after missed challenge, and pace tiers order cleanly', () => {
  const simulateFlowUser = (pace: 'gentle' | 'balanced' | 'ambitious', seed: number) => {
    const rng = makeSeededRng(seed);
    const userSkill = 46;
    const startProfile = resolveAdaptiveProfile(undefined, [], 'L3'); // D36
    let { state, firstQuestion } = createAdaptiveSession(
      startProfile,
      { scope: 'all', pace, sessionLength: 'endless' },
      [],
      rng
    );
    let q: Question | null = firstQuestion;
    let correct = 0;
    let missedChallengeChecked = 0;
    let sumD = 0;
    const total = 35;

    for (let i = 0; i < total && q; i += 1) {
      const d = q.difficulty ?? state.currentTargetD;
      sumD += d;
      const prob = 1 / (1 + Math.exp((d - (userSkill + 12)) / 8));
      const isCorrect = rng() < prob;
      const expectedMs = getAdaptiveExpectedMs(q.primaryTag, q.intensity ?? 0.5);
      const ratio = isCorrect ? (d < userSkill ? 0.7 : 1.05) : 1.45;
      const attempt = makeSimAttempt(q, i, isCorrect, Math.round(expectedMs * ratio));
      if (isCorrect) correct += 1;

      const prevPhase = q.adaptivePhase;
      const step = stepAdaptiveSession(state, attempt, [], rng);
      if (prevPhase === 'challenge' && !isCorrect && step.nextQuestion) {
        assert.equal(step.nextQuestion.adaptivePhase, 'breather', 'Missed challenge must trigger immediate breather');
        assert.ok((step.nextQuestion.difficulty ?? 100) < d, 'Breather after missed challenge must lower difficulty');
        missedChallengeChecked += 1;
      }
      state = step.nextState;
      q = step.nextQuestion;
    }

    return {
      accuracy: correct / total,
      avgD: sumD / total,
      summary: buildAdaptiveSessionSummary(state),
      missedChallengeChecked,
    };
  };

  const gentle = simulateFlowUser('gentle', 901);
  const balanced = simulateFlowUser('balanced', 901);
  const ambitious = simulateFlowUser('ambitious', 901);

  assert.ok(balanced.accuracy >= 0.65 && balanced.accuracy <= 0.95, `Balanced accuracy ${balanced.accuracy} out of flow band`);
  assert.ok(balanced.summary.endRating > balanced.summary.startRating, 'Balanced user below true skill should climb overall');
  assert.ok(
    gentle.avgD <= balanced.avgD && balanced.avgD <= ambitious.avgD,
    `Expected pace intensity gradient gentle(${gentle.avgD.toFixed(1)}) <= balanced(${balanced.avgD.toFixed(1)}) <= ambitious(${ambitious.avgD.toFixed(1)})`
  );
  assert.ok(
    gentle.summary.endRating <= balanced.summary.endRating &&
      balanced.summary.endRating <= ambitious.summary.endRating,
    'Expected skill ramp gentle <= balanced <= ambitious'
  );
});

test('adaptive scope isolation and fixed-length 15-question confident finish work strictly', () => {
  const intAllowed = new Set(getScopeAllowedTags('integer'));
  const decAllowed = new Set(getScopeAllowedTags('decimal_plus'));
  assert.ok(intAllowed.size === 16);
  assert.ok(decAllowed.size === 11);
  assert.ok(TAG_DIFFICULTY_PROFILES.mixed_two_step.maxD === 100);

  // Integer scope 30 Qs (even on strong streak) never leaks L5/L6
  let intRun = createAdaptiveSession(
    { skillRating: 60, uncertainty: 10, peakRating: 60, totalQuestions: 10, sessionCount: 1, updatedAt: 1 },
    { scope: 'integer', pace: 'ambitious', sessionLength: 'endless' },
    [],
    makeSeededRng(111)
  );
  let intQ: Question | null = intRun.firstQuestion;
  let intState = intRun.state;
  for (let i = 0; i < 30 && intQ; i += 1) {
    assert.ok(intAllowed.has(intQ.primaryTag), `integer scope leaked ${intQ.primaryTag}`);
    const step = stepAdaptiveSession(intState, makeSimAttempt(intQ, i, true, 1200), [], makeSeededRng(111 + i));
    intState = step.nextState;
    intQ = step.nextQuestion;
  }

  // Fixed-length 15 Qs decimal_plus ends at 15 with finish phase on Q15
  let decRun = createAdaptiveSession(
    { skillRating: 65, uncertainty: 8, peakRating: 65, totalQuestions: 10, sessionCount: 1, updatedAt: 1 },
    { scope: 'decimal_plus', pace: 'balanced', sessionLength: 15 },
    [],
    makeSeededRng(222)
  );
  let decQ: Question | null = decRun.firstQuestion;
  let decState = decRun.state;
  const seenPhases: string[] = [];
  let answered = 0;
  while (decQ && answered < 20) {
    assert.ok(decAllowed.has(decQ.primaryTag), `decimal_plus scope leaked ${decQ.primaryTag}`);
    seenPhases.push(decQ.adaptivePhase ?? decState.phase);
    const step = stepAdaptiveSession(decState, makeSimAttempt(decQ, answered, true, 2400), [], makeSeededRng(222 + answered));
    decState = step.nextState;
    decQ = step.nextQuestion;
    answered += 1;
  }
  assert.equal(answered, 15, 'Fixed 15-question drill must stop cleanly at 15');
  assert.equal(decQ, null);
  assert.equal(seenPhases[14], 'finish', 'Final question of fixed-length drill must use finish phase');
});

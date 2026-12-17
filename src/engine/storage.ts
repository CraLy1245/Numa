import type {
  AIStagePlan,
  AttemptRecord,
  FetchedModelInfo,
  LevelId,
  NumaBackupPayload,
  NumaState,
  ProviderPresetId,
  SessionRecord,
  TagId,
  ThinkingMode,
} from '../types/numa';
import { createDefaultAIConfig, PROVIDER_PRESETS } from './aiService';
import { normalizeWeights } from './mathEngine';
import { TAG_CATALOG } from './tagCatalog';

const STORAGE_KEY = 'numa_app_state_v1';
const VALID_THINKING_MODES: ThinkingMode[] = ['auto', 'off', 'low', 'medium', 'high'];
const LEGACY_GEMINI_OPENAI_RE =
  /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/openai\/?$/i;

export function sanitizeThinkingMode(val: unknown): ThinkingMode {
  if (
    typeof val === 'string' &&
    (VALID_THINKING_MODES as string[]).includes(val)
  ) {
    return val as ThinkingMode;
  }
  return 'auto';
}

export function sanitizeFetchedModels(val: unknown): FetchedModelInfo[] {
  if (!Array.isArray(val)) return [];
  const list: FetchedModelInfo[] = [];
  const seen = new Set<string>();
  for (const item of val) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    list.push({
      id,
      ...(typeof rec.displayName === 'string' && rec.displayName.trim()
        ? { displayName: rec.displayName.trim() }
        : {}),
      ...(typeof rec.description === 'string' && rec.description.trim()
        ? { description: rec.description.trim() }
        : {}),
      ...(typeof rec.supportsThinking === 'boolean'
        ? { supportsThinking: rec.supportsThinking }
        : {}),
    });
  }
  return list;
}

export function migrateLegacyProviderBaseUrl(
  presetId: ProviderPresetId,
  baseUrl: string
): string {
  if (presetId === 'gemini' && LEGACY_GEMINI_OPENAI_RE.test(baseUrl.trim())) {
    return 'https://generativelanguage.googleapis.com/v1beta';
  }
  return baseUrl;
}

export const DEFAULT_PLAN: AIStagePlan = {
  stage_name: 'L1-L2 进退位心算筑基',
  daily_questions: 20,
  target_accuracy: 0.9,
  target_avg_ms: 3000,
  weights: [
    { tag: 'add_20_carry', weight: 0.25 },
    { tag: 'sub_20_borrow', weight: 0.25 },
    { tag: 'add_100_carry', weight: 0.25 },
    { tag: 'sub_100_borrow', weight: 0.25 },
  ],
};

export function createInitialState(): NumaState {
  return {
    settings: {
      theme: 'light',
      autoJudge: true,
      soundFeedback: true,
      defaultQuestionCount: 15,
    },
    aiConfig: createDefaultAIConfig(),
    sessions: [],
    currentPlan: DEFAULT_PLAN,
    diagnoses: [],
    placementCompleted: false,
    estimatedLevel: 'L1',
    resolvedReviewMap: {},
  };
}

export function loadNumaState(): NumaState {
  const initial = createInitialState();
  if (typeof window === 'undefined' || !window.localStorage) return initial;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return initial;
    const parsed = JSON.parse(raw) as Partial<NumaState>;

    // Merge providers safely so newly added presets always exist
    const mergedProviders = { ...initial.aiConfig.providers };
    if (parsed.aiConfig?.providers) {
      for (const preset of PROVIDER_PRESETS) {
        const saved = parsed.aiConfig.providers[preset.id];
        if (saved) {
          const rawBaseUrl =
            typeof saved.baseUrl === 'string'
              ? saved.baseUrl
              : preset.defaultBaseUrl;
          mergedProviders[preset.id] = {
            baseUrl: migrateLegacyProviderBaseUrl(preset.id, rawBaseUrl),
            apiKey: typeof saved.apiKey === 'string' ? saved.apiKey : '',
            model:
              typeof saved.model === 'string'
                ? saved.model
                : preset.defaultModel,
            thinkingMode: sanitizeThinkingMode(saved.thinkingMode),
            fetchedModels: sanitizeFetchedModels(saved.fetchedModels),
          };
        }
      }
    }

    return {
      settings: {
        ...initial.settings,
        ...(parsed.settings ?? {}),
      },
      aiConfig: {
        activeProvider:
          parsed.aiConfig?.activeProvider &&
          parsed.aiConfig.activeProvider in mergedProviders
            ? parsed.aiConfig.activeProvider
            : initial.aiConfig.activeProvider,
        providers: mergedProviders,
      },
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      currentPlan: parsed.currentPlan?.weights
        ? {
            ...DEFAULT_PLAN,
            ...parsed.currentPlan,
            weights: normalizeWeights(parsed.currentPlan.weights),
          }
        : DEFAULT_PLAN,
      diagnoses: Array.isArray(parsed.diagnoses) ? parsed.diagnoses : [],
      placementCompleted: Boolean(parsed.placementCompleted),
      estimatedLevel: parsed.estimatedLevel ?? 'L1',
      resolvedReviewMap:
        parsed.resolvedReviewMap && typeof parsed.resolvedReviewMap === 'object'
          ? parsed.resolvedReviewMap
          : {},
    };
  } catch {
    return initial;
  }
}

export function saveNumaState(state: NumaState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Quota exceeded or private browsing — fail silently
  }
}

export function createBackupPayload(
  state: NumaState,
  includeApiKeys = false
): NumaBackupPayload {
  const sanitizedProviders = { ...state.aiConfig.providers };
  if (!includeApiKeys) {
    for (const preset of PROVIDER_PRESETS) {
      sanitizedProviders[preset.id] = {
        ...sanitizedProviders[preset.id],
        apiKey: '',
      };
    }
  }

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    app: 'Numa',
    data: {
      settings: state.settings,
      sessions: state.sessions,
      currentPlan: state.currentPlan,
      diagnoses: state.diagnoses,
      placementCompleted: state.placementCompleted,
      estimatedLevel: state.estimatedLevel,
      resolvedReviewMap: state.resolvedReviewMap,
      includeApiKeys,
      aiConfig: {
        activeProvider: state.aiConfig.activeProvider,
        providers: sanitizedProviders,
      },
    },
  };
}

export function parseBackupPayload(
  jsonString: string,
  currentState: NumaState
): NumaState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error('备份文件不是有效的 JSON 格式');
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as NumaBackupPayload).app !== 'Numa' ||
    !(parsed as NumaBackupPayload).data
  ) {
    throw new Error('备份文件格式不匹配，请选择 Numa 导出的 JSON 备份文件');
  }

  const payload = parsed as NumaBackupPayload;
  const d = payload.data;

  // Preserve local API keys if backup did not include them
  const nextAiConfig = { ...currentState.aiConfig };
  if (d.aiConfig?.providers) {
    const mergedProviders = { ...currentState.aiConfig.providers };
    for (const preset of PROVIDER_PRESETS) {
      const incoming = d.aiConfig.providers[preset.id];
      if (incoming) {
        const rawBaseUrl =
          typeof incoming.baseUrl === 'string'
            ? incoming.baseUrl
            : mergedProviders[preset.id].baseUrl;
        mergedProviders[preset.id] = {
          baseUrl: migrateLegacyProviderBaseUrl(preset.id, rawBaseUrl),
          model: incoming.model ?? mergedProviders[preset.id].model,
          apiKey:
            d.includeApiKeys && incoming.apiKey
              ? incoming.apiKey
              : mergedProviders[preset.id].apiKey,
          thinkingMode:
            incoming.thinkingMode !== undefined
              ? sanitizeThinkingMode(incoming.thinkingMode)
              : sanitizeThinkingMode(mergedProviders[preset.id].thinkingMode),
          fetchedModels:
            incoming.fetchedModels !== undefined
              ? sanitizeFetchedModels(incoming.fetchedModels)
              : sanitizeFetchedModels(mergedProviders[preset.id].fetchedModels),
        };
      }
    }
    nextAiConfig.activeProvider =
      d.aiConfig.activeProvider ?? currentState.aiConfig.activeProvider;
    nextAiConfig.providers = mergedProviders;
  }

  return {
    settings: {
      ...currentState.settings,
      ...(d.settings ?? {}),
    },
    aiConfig: nextAiConfig,
    sessions: Array.isArray(d.sessions) ? d.sessions : currentState.sessions,
    currentPlan: d.currentPlan?.weights
      ? {
          ...d.currentPlan,
          weights: normalizeWeights(d.currentPlan.weights),
        }
      : currentState.currentPlan,
    diagnoses: Array.isArray(d.diagnoses)
      ? d.diagnoses
      : currentState.diagnoses,
    placementCompleted:
      typeof d.placementCompleted === 'boolean'
        ? d.placementCompleted
        : currentState.placementCompleted,
    estimatedLevel: (d.estimatedLevel as LevelId) ?? currentState.estimatedLevel,
    resolvedReviewMap:
      d.resolvedReviewMap && typeof d.resolvedReviewMap === 'object'
        ? d.resolvedReviewMap
        : currentState.resolvedReviewMap,
  };
}

/**
 * Deterministic realistic sample sessions for users who want to preview Stats charts immediately.
 */
export function buildSampleDemoData(): Pick<
  NumaState,
  'sessions' | 'currentPlan' | 'diagnoses' | 'placementCompleted' | 'estimatedLevel'
> {
  const now = Date.now();
  const day = 86400 * 1000;

  const makeAttempt = (
    sid: string,
    ts: number,
    expression: string,
    userInput: string,
    correctAnswer: string,
    durationMs: number,
    primaryTag: TagId
  ): AttemptRecord => {
    const info = TAG_CATALOG[primaryTag];
    return {
      id: `${sid}_${Math.random().toString(36).slice(2, 7)}`,
      sessionId: sid,
      timestamp: ts,
      expression,
      userInput,
      correctAnswer,
      isCorrect: userInput === correctAnswer,
      durationMs,
      level: info.level,
      primaryTag,
      tags: [primaryTag, info.category, info.level],
    };
  };

  const s1Id = 'demo_s1';
  const s1Ts = now - day * 3;
  const s1Records: AttemptRecord[] = [
    makeAttempt(s1Id, s1Ts, '8 + 7', '15', '15', 1450, 'add_20_carry'),
    makeAttempt(s1Id, s1Ts, '15 - 8', '7', '7', 2300, 'sub_20_borrow'),
    makeAttempt(s1Id, s1Ts, '47 + 28', '75', '75', 3100, 'add_100_carry'),
    makeAttempt(s1Id, s1Ts, '73 - 28', '55', '45', 4650, 'sub_100_borrow'),
    makeAttempt(s1Id, s1Ts, '64 - 29', '35', '35', 4200, 'sub_100_borrow'),
    makeAttempt(s1Id, s1Ts, '7 × 8', '56', '56', 1600, 'mul_table'),
    makeAttempt(s1Id, s1Ts, '54 ÷ 6', '9', '9', 1850, 'div_table'),
    makeAttempt(s1Id, s1Ts, '3.6 + 2.7', '6.3', '6.3', 3400, 'dec_add_sub_1dp'),
    makeAttempt(s1Id, s1Ts, '2.4 × 5', '1.2', '12', 4900, 'dec_mul_int'),
    makeAttempt(s1Id, s1Ts, '3.6 ÷ 0.9', '4', '4', 3950, 'dec_div_exact'),
  ];

  const s2Id = 'demo_s2';
  const s2Ts = now - day * 2;
  const s2Records: AttemptRecord[] = [
    makeAttempt(s2Id, s2Ts, '82 - 37', '45', '45', 3600, 'sub_100_borrow'),
    makeAttempt(s2Id, s2Ts, '61 - 28', '43', '33', 4400, 'sub_100_borrow'),
    makeAttempt(s2Id, s2Ts, '53 - 19', '34', '34', 3200, 'sub_100_borrow'),
    makeAttempt(s2Id, s2Ts, '48 + 36', '84', '84', 2700, 'add_100_carry'),
    makeAttempt(s2Id, s2Ts, '2.5 × 4', '10', '10', 2200, 'dec_mul_int'),
    makeAttempt(s2Id, s2Ts, '1.6 × 5', '8', '8', 2950, 'dec_mul_int'),
    makeAttempt(s2Id, s2Ts, '4.8 ÷ 0.6', '8', '8', 3100, 'dec_div_exact'),
    makeAttempt(s2Id, s2Ts, '8.2 - 3.7', '4.5', '4.5', 3300, 'dec_add_sub_1dp'),
  ];

  const s3Id = 'demo_s3';
  const s3Ts = now - day * 1;
  const s3Records: AttemptRecord[] = [
    makeAttempt(s3Id, s3Ts, '74 - 29', '45', '45', 2250, 'sub_100_borrow'),
    makeAttempt(s3Id, s3Ts, '91 - 46', '45', '45', 6200, 'sub_100_borrow'),
    makeAttempt(s3Id, s3Ts, '52 - 18', '34', '34', 2100, 'sub_100_borrow'),
    makeAttempt(s3Id, s3Ts, '3.5 × 6', '21', '21', 2150, 'dec_mul_int'),
    makeAttempt(s3Id, s3Ts, '4.2 × 3', '12.6', '12.6', 6400, 'dec_mul_int'),
    makeAttempt(s3Id, s3Ts, '5.6 ÷ 0.8', '7', '7', 2300, 'dec_div_exact'),
    makeAttempt(s3Id, s3Ts, '6.3 ÷ 0.7', '9', '9', 2200, 'dec_div_exact'),
    makeAttempt(s3Id, s3Ts, '38 × 4', '152', '152', 3500, 'mul_2x1'),
  ];

  const buildSession = (
    id: string,
    ts: number,
    mode: SessionRecord['mode'],
    stageName: string,
    records: AttemptRecord[]
  ): SessionRecord => {
    const correctCount = records.filter((r) => r.isCorrect).length;
    const totalMs = records.reduce((s, r) => s + r.durationMs, 0);
    return {
      id,
      mode,
      stageName,
      startedAt: ts - totalMs,
      finishedAt: ts,
      totalQuestions: records.length,
      correctCount,
      accuracy: correctCount / records.length,
      avgMs: Math.round(totalMs / records.length),
      records,
    };
  };

  const nextPlan: AIStagePlan = {
    stage_name: '借位减法提速与小数定位巩固',
    daily_questions: 25,
    target_accuracy: 0.92,
    target_avg_ms: 2800,
    weights: [
      { tag: 'sub_100_borrow', weight: 0.4 },
      { tag: 'dec_mul_int', weight: 0.3 },
      { tag: 'dec_div_exact', weight: 0.2 },
      { tag: 'mul_2x1', weight: 0.1 },
    ],
  };

  return {
    sessions: [
      buildSession(s1Id, s1Ts, 'placement', '首次摸底测试 (L1-L6)', s1Records),
      buildSession(s2Id, s2Ts, 'plan', '借位减法提速与小数定位巩固', s2Records),
      buildSession(s3Id, s3Ts, 'plan', '借位减法提速与小数定位巩固', s3Records),
    ],
    currentPlan: nextPlan,
    diagnoses: [
      {
        id: 'demo_diag_1',
        createdAt: now - day * 1,
        diagnosis_summary:
          '你的表内乘除与 20 以内加减已经非常稳健，反应均在 2 秒以内。当前最主要的提速空间在「100 以内借位减法」（偶发十位忘退 1，且耗时偏高）以及「小数乘整数」的小数点定位。集中强化这两项 3~5 天即可显著跃升。',
        tips: [
          '借位减法用「凑整补差法」：例如 73 - 28，先算 73 - 30 = 43，再把多减的 2 加回来得 45，避免十位退位出错。',
          '小数乘整数采用「先整后点」：计算 2.4 × 5 时先算 24 × 5 = 120，因数有 1 位小数，从右往左移 1 位直接得 12。',
          '一位小数除法同步放大 10 倍：看到 3.6 ÷ 0.9 立刻在脑中转化为 36 ÷ 9 = 4，直接套用九九表秒答。',
        ],
        next_stage: nextPlan,
        providerName: '示例诊断（演示数据）',
        model: 'demo-local',
      },
    ],
    placementCompleted: true,
    estimatedLevel: 'L4',
  };
}

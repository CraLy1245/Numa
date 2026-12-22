import type {
  AIConfig,
  AIDiagnosisResult,
  AIStagePlan,
  AITechniqueLesson,
  CoachMessage,
  CoachRecommendationState,
  CoachTagRecommendation,
  DiagnosisScope,
  FetchedModelInfo,
  NetworkProxySettings,
  ProviderConfig,
  ProviderPresetId,
  SessionRecord,
  TagId,
  TagWeight,
  TechniqueExample,
  ThinkingMode,
} from '../types/numa';
import { ALL_TAG_IDS, TAG_CATALOG } from './tagCatalog';
import { normalizeWeights } from './mathEngine';
import {
  buildCompressedDiagnosisPayload,
  computeDiagnosticBaseline,
  computeTagStats,
  estimateTokenCount,
  flattenAttempts,
  formatCompactAttemptRecord,
  selectPendingIncrementalSessions,
  selectSessionsForOverwriteSingle,
  TAG_EXPECTED_MS,
} from './analytics';
import { getTechniqueGuide } from './techniques';

export interface ProviderPresetMeta {
  id: ProviderPresetId;
  name: string;
  shortName: string;
  defaultBaseUrl: string;
  defaultModel: string;
  modelPlaceholder: string;
  hint: string;
}

export interface ThinkingModeOption {
  value: ThinkingMode;
  label: string;
  shortLabel: string;
}

export const THINKING_MODE_OPTIONS: ThinkingModeOption[] = [
  { value: 'auto', label: '默认', shortLabel: '默认' },
  { value: 'off', label: '关闭', shortLabel: '关' },
  { value: 'minimal', label: '极低', shortLabel: '极低' },
  { value: 'low', label: '低', shortLabel: '低' },
  { value: 'medium', label: '中', shortLabel: '中' },
  { value: 'high', label: '高', shortLabel: '高' },
  { value: 'max', label: '极致 (Max)', shortLabel: 'Max' },
];

export const PROVIDER_PRESETS: ProviderPresetMeta[] = [
  {
    id: 'gemini',
    name: 'Google AI Studio (Gemini)',
    shortName: 'Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    modelPlaceholder: 'gemini-2.5-flash',
    hint: 'Google AI Studio 原生接口，填入 Key 自动抓取可用模型并支持思考调节',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    shortName: 'DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-flash',
    modelPlaceholder: 'deepseek-flash',
    hint: '高性价比中文模型（deepseek-flash / deepseek-v4-pro），默认自动关闭思考以节省额度，可按需切为低 / 高 / 极致 (Max) 思考',
  },
  {
    id: 'qwen',
    name: '通义千问 (阿里云百炼)',
    shortName: '通义千问',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    modelPlaceholder: 'qwen-plus',
    hint: '百炼兼容模式，Qwen3/Plus 系列支持思考开关与预算调节',
  },
  {
    id: 'zhipu',
    name: '智谱 AI (GLM)',
    shortName: '智谱 GLM',
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
    modelPlaceholder: 'glm-4-flash',
    hint: '极速免费/低成本模型 glm-4-flash，GLM-4.5+ 支持思考模式',
  },
  {
    id: 'kimi',
    name: '月之暗面 (Kimi)',
    shortName: 'Kimi',
    defaultBaseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
    modelPlaceholder: 'moonshot-v1-8k',
    hint: 'Moonshot 官方接口，Kimi K2/K3 系列支持思考深度调节',
  },
  {
    id: 'doubao',
    name: '字节豆包 (火山引擎)',
    shortName: '字节豆包',
    defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: '',
    modelPlaceholder: 'ep-2025xxxx-xxxxx (填写推理接入点 ID)',
    hint: '请在模型栏填写火山方舟控制台创建的接入点 ID',
  },
  {
    id: 'siliconflow',
    name: '硅基流动 (SiliconFlow)',
    shortName: '硅基流动',
    defaultBaseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    modelPlaceholder: 'deepseek-ai/DeepSeek-V3',
    hint: '聚合开源高速模型，支持自动抓取平台全量对话模型',
  },
  {
    id: 'custom',
    name: '自定义 OpenAI 格式',
    shortName: '自定义',
    defaultBaseUrl: '',
    defaultModel: '',
    modelPlaceholder: '例如 gpt-4o-mini / claude-sonnet-4',
    hint: '兼容任何 OpenAI /chat/completions 与 /models 协议接口',
  },
];

export function createDefaultAIConfig(): AIConfig {
  const providers = {} as Record<ProviderPresetId, ProviderConfig>;
  for (const preset of PROVIDER_PRESETS) {
    providers[preset.id] = {
      baseUrl: preset.defaultBaseUrl,
      apiKey: '',
      model: preset.defaultModel,
      thinkingMode: 'auto',
      fetchedModels: [],
    };
  }
  return {
    activeProvider: 'gemini',
    providers,
  };
}

export function getProviderMeta(id: ProviderPresetId): ProviderPresetMeta {
  return (
    PROVIDER_PRESETS.find((p) => p.id === id) ?? PROVIDER_PRESETS[0]
  );
}

/**
 * Determine whether a provider + baseUrl pair should use Google AI Studio native REST protocol
 * (`/v1beta/models/...:generateContent` + `x-goog-api-key`) instead of OpenAI Chat Completions.
 */
export function isGeminiNativeProvider(
  providerId: ProviderPresetId | undefined,
  baseUrl: string
): boolean {
  const trimmed = (baseUrl ?? '').trim().replace(/\/+$/, '').toLowerCase();
  if (trimmed.includes('generativelanguage.googleapis.com')) {
    return providerId === 'gemini' || !trimmed.includes('/openai');
  }
  if (providerId === 'gemini') {
    return !/\/(openai|chat\/completions)$/.test(trimmed);
  }
  return false;
}

/**
 * Normalize Google AI Studio base URL (handles legacy `/openai` suffix, pasted full paths, or missing `/v1beta`).
 */
export function normalizeGeminiBaseUrl(baseUrl: string): string {
  let cleaned = baseUrl.trim().replace(/\/+$/, '');
  if (!cleaned) {
    return 'https://generativelanguage.googleapis.com/v1beta';
  }
  if (cleaned.toLowerCase().includes('generativelanguage.googleapis.com')) {
    cleaned = cleaned.replace(/\/openai(\/chat\/completions)?$/i, '');
  }
  cleaned = cleaned
    .replace(/\/models\/[^/]+:(generateContent|streamGenerateContent)$/i, '')
    .replace(/\/models$/i, '')
    .replace(/\/+$/, '');

  if (!/\/v1(beta|alpha)?$/i.test(cleaned)) {
    cleaned = `${cleaned}/v1beta`;
  }
  return cleaned;
}

export function normalizeGeminiModelId(model: string): string {
  return model.trim().replace(/^models\//i, '');
}

export function buildGeminiGenerateUrl(baseUrl: string, model: string): string {
  const base = normalizeGeminiBaseUrl(baseUrl);
  const modelId = normalizeGeminiModelId(model);
  return `${base}/models/${encodeURIComponent(modelId)}:generateContent`;
}

export function buildGeminiModelsUrl(
  baseUrl: string,
  pageToken?: string
): string {
  const base = normalizeGeminiBaseUrl(baseUrl);
  return `${base}/models?pageSize=100${
    pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''
  }`;
}

/**
 * Build canonical OpenAI Chat Completions URL from any user Base URL.
 */
export function buildEndpointUrl(baseUrl: string): string {
  const cleaned = baseUrl.trim().replace(/\/+$/, '');
  if (!cleaned) return '';
  if (cleaned.endsWith('/chat/completions')) {
    return cleaned;
  }
  return `${cleaned}/chat/completions`;
}

/**
 * Build OpenAI-compatible `/models` listing URL from any user Base URL.
 */
export function buildModelsUrl(baseUrl: string): string {
  const cleaned = baseUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(chat\/completions|responses|models)$/i, '')
    .replace(/\/+$/, '');
  if (!cleaned) return '';
  return `${cleaned}/models`;
}

const THINKING_OPTION_MAP: Record<ThinkingMode, ThinkingModeOption> = {
  auto: THINKING_MODE_OPTIONS[0],
  off: THINKING_MODE_OPTIONS[1],
  minimal: THINKING_MODE_OPTIONS[2],
  low: THINKING_MODE_OPTIONS[3],
  medium: THINKING_MODE_OPTIONS[4],
  high: THINKING_MODE_OPTIONS[5],
  max: THINKING_MODE_OPTIONS[6],
};

function pickThinkingOptions(values: ThinkingMode[]): ThinkingModeOption[] {
  return values.map((v) => THINKING_OPTION_MAP[v]);
}

function isGeminiHeliumModel(m: string): boolean {
  return /^gemini-(4-)?helium\b/i.test(m);
}

function isGemini4NoXHighModel(m: string): boolean {
  return /^gemini-4-(carbon|argon)\b/i.test(m);
}

function isGemini38Model(m: string): boolean {
  return /^gemini-3\.8\b/i.test(m);
}

function isGemini3ProExactModel(m: string): boolean {
  return /^gemini-3-pro\b/i.test(m);
}

function isDeepSeekDirectModel(
  providerId: ProviderPresetId | undefined,
  model: string
): boolean {
  return (
    providerId === 'deepseek' ||
    ((providerId === 'custom' || !providerId) &&
      /(deepseek-flash|deepseek-v4)/i.test(model))
  );
}

export function getThinkingOptionsForModel(
  providerId: ProviderPresetId | undefined,
  model: string,
  baseUrl = ''
): ThinkingModeOption[] {
  if (isGeminiNativeProvider(providerId, baseUrl)) {
    const m = normalizeGeminiModelId(model).toLowerCase();
    if (
      m &&
      (/^gemini-1\./.test(m) ||
        (/^gemini-2\.0/.test(m) && !m.includes('thinking')) ||
        /^gemma-[123]\b/.test(m))
    ) {
      return [{ value: 'auto', label: '标准生成', shortLabel: '默认' }];
    }
    if (/^gemma-4/.test(m)) {
      return [
        THINKING_OPTION_MAP.auto,
        { value: 'off', label: '关闭 (MINIMAL)', shortLabel: '关' },
        { value: 'high', label: '开启 (HIGH)', shortLabel: '高' },
      ];
    }
    if (/^gemini-2\.5/.test(m)) {
      if (m.includes('pro')) {
        return [
          THINKING_OPTION_MAP.auto,
          { value: 'minimal', label: '极低 (128)', shortLabel: '极低' },
          THINKING_OPTION_MAP.low,
          THINKING_OPTION_MAP.medium,
          THINKING_OPTION_MAP.high,
          THINKING_OPTION_MAP.max,
        ];
      }
      return pickThinkingOptions([
        'auto',
        'off',
        'minimal',
        'low',
        'medium',
        'high',
        'max',
      ]);
    }
    // Gemini Helium: minimal, low, medium, high (default), xhigh
    if (isGeminiHeliumModel(m)) {
      return pickThinkingOptions([
        'auto',
        'minimal',
        'low',
        'medium',
        'high',
        'max',
      ]);
    }
    if (/^gemini-3/.test(m)) {
      // Gemini 3.8 Flash & Gemini 3.1 Pro: low, medium, high (no minimal)
      if (isGemini38Model(m) || /^gemini-3\.1.*pro/.test(m)) {
        return pickThinkingOptions(['auto', 'low', 'medium', 'high']);
      }
      // Gemini 3 Pro Preview: low, high only (no minimal, no medium)
      if (isGemini3ProExactModel(m)) {
        return pickThinkingOptions(['auto', 'low', 'high']);
      }
      if (m.includes('pro')) {
        return pickThinkingOptions(['auto', 'low', 'medium', 'high']);
      }
      return pickThinkingOptions(['auto', 'minimal', 'low', 'medium', 'high']);
    }
    // Gemini 4 Carbon / Argon: low, medium (default), high (no minimal, no xhigh)
    if (isGemini4NoXHighModel(m)) {
      return pickThinkingOptions(['auto', 'low', 'medium', 'high']);
    }
    // Gemini 4 Neon / Hydrogen / other 4+: low, medium, high (default), xhigh (no minimal)
    if (/^gemini-[4-9]/.test(m)) {
      return pickThinkingOptions(['auto', 'low', 'medium', 'high', 'max']);
    }
    return pickThinkingOptions([
      'auto',
      'off',
      'minimal',
      'low',
      'medium',
      'high',
      'max',
    ]);
  }

  const m = model.trim().toLowerCase();

  // Official DeepSeek API (deepseek-flash / deepseek-v4-pro): none, low, high, max
  if (isDeepSeekDirectModel(providerId, m)) {
    return pickThinkingOptions(['auto', 'off', 'low', 'high', 'max']);
  }

  if (providerId === 'qwen' || providerId === 'siliconflow') {
    return pickThinkingOptions(['auto', 'off', 'low', 'medium', 'high', 'max']);
  }

  if (providerId === 'zhipu') {
    const isGlm52Plus = /glm-5\.[2-9]/i.test(m) || /glm-[6-9]/i.test(m);
    if (isGlm52Plus) {
      return pickThinkingOptions([
        'auto',
        'off',
        'low',
        'medium',
        'high',
        'max',
      ]);
    }
    return [
      THINKING_OPTION_MAP.auto,
      THINKING_OPTION_MAP.off,
      { value: 'high', label: '开启思考', shortLabel: '开启' },
    ];
  }

  if (providerId === 'kimi') {
    if (/kimi-k3/i.test(m)) {
      return pickThinkingOptions(['auto', 'low', 'medium', 'high', 'max']);
    }
    return [
      THINKING_OPTION_MAP.auto,
      THINKING_OPTION_MAP.off,
      { value: 'high', label: '开启思考', shortLabel: '开启' },
    ];
  }

  if (providerId === 'doubao') {
    return [
      THINKING_OPTION_MAP.auto,
      THINKING_OPTION_MAP.off,
      { value: 'high', label: '开启思考', shortLabel: '开启' },
    ];
  }

  return pickThinkingOptions(['auto', 'off', 'low', 'medium', 'high', 'max']);
}

export function resolveEffectiveThinkingMode(
  providerId: ProviderPresetId | undefined,
  model: string,
  mode: ThinkingMode | undefined,
  baseUrl = ''
): ThinkingMode {
  const raw = mode ?? 'auto';
  const options = getThinkingOptionsForModel(providerId, model, baseUrl);
  if (options.some((opt) => opt.value === raw)) {
    return raw;
  }

  const values = new Set(options.map((o) => o.value));
  const fallbacks: Record<ThinkingMode, ThinkingMode[]> = {
    auto: ['auto'],
    off: ['off', 'minimal', 'low', 'auto'],
    minimal: ['minimal', 'low', 'off', 'auto'],
    low: ['low', 'minimal', 'medium', 'auto'],
    medium: ['medium', 'high', 'low', 'auto'],
    high: ['high', 'max', 'medium', 'auto'],
    max: ['max', 'high', 'medium', 'auto'],
  };
  for (const candidate of fallbacks[raw]) {
    if (values.has(candidate)) return candidate;
  }
  return options[0]?.value ?? 'auto';
}

export type AITaskKind =
  | 'diagnosis_single'
  | 'diagnosis_summary'
  | 'diagnosis'
  | 'lesson'
  | 'recommend'
  | 'chat'
  | 'quick'
  | 'test';

/**
 * Resolve the actual thinking mode for a task strictly honoring the user's explicit selection.
 * Never silently downgrades explicit tiers (minimal / low / medium / high / max) across analysis,
 * lessons, recommendations, chat, or tests.
 */
export function resolveTaskThinkingMode(
  providerId: ProviderPresetId | undefined,
  model: string,
  mode: ThinkingMode | undefined,
  baseUrl: string,
  _task: AITaskKind
): ThinkingMode {
  const effective = resolveEffectiveThinkingMode(
    providerId,
    model,
    mode,
    baseUrl
  );

  const isDeepSeek =
    providerId === 'deepseek' || /(deepseek-flash|deepseek-v4)/i.test(model);

  // Only when user leaves DeepSeek on 'auto', disable server-side default high thinking.
  // Any explicit tier selected by the user is preserved verbatim without silent downgrade.
  if (isDeepSeek && effective === 'auto') {
    return 'off';
  }

  return effective;
}

/**
 * Resolve dynamic request timeout so higher thinking budgets (high / max) never abort prematurely.
 */
export function resolveThinkingTimeoutMs(
  thinkingMode: ThinkingMode,
  baseTimeoutMs: number,
  isTest = false
): number {
  if (isTest) {
    if (thinkingMode === 'max') return Math.max(baseTimeoutMs, 75000);
    if (thinkingMode === 'high') return Math.max(baseTimeoutMs, 60000);
    if (thinkingMode === 'medium' || thinkingMode === 'auto') {
      return Math.max(baseTimeoutMs, 40000);
    }
    return baseTimeoutMs;
  }
  if (thinkingMode === 'max') return Math.max(baseTimeoutMs, 240000);
  if (thinkingMode === 'high') return Math.max(baseTimeoutMs, 180000);
  if (thinkingMode === 'medium' || thinkingMode === 'auto') {
    return Math.max(baseTimeoutMs, 120000);
  }
  return baseTimeoutMs;
}

/**
 * Compute per-task max output tokens including full headroom for the selected thinking budget.
 * In Gemini (maxOutputTokens) and OpenAI-compatible (max_tokens) APIs, this cap covers BOTH
 * internal reasoning/thought tokens and the final visible JSON/text answer.
 */
export function resolveMaxOutputTokens(
  task: AITaskKind,
  thinkingMode: ThinkingMode,
  isThinkingOn: boolean,
  explicitThinkingBudget?: number,
  modelContext?: {
    providerId?: ProviderPresetId;
    model?: string;
    baseUrl?: string;
  }
): number {
  let baseAnswerTokens: number;
  switch (task) {
    case 'test':
      baseAnswerTokens = 64;
      break;
    case 'quick':
      baseAnswerTokens = 320;
      break;
    case 'recommend':
      baseAnswerTokens = 768;
      break;
    case 'lesson':
      baseAnswerTokens = 1400;
      break;
    case 'chat':
      baseAnswerTokens = 1024;
      break;
    case 'diagnosis_single':
      baseAnswerTokens = 1600;
      break;
    case 'diagnosis_summary':
    case 'diagnosis':
    default:
      baseAnswerTokens = 2000;
      break;
  }

  if (!isThinkingOn || thinkingMode === 'off') {
    return baseAnswerTokens;
  }

  if (
    typeof explicitThinkingBudget === 'number' &&
    Number.isFinite(explicitThinkingBudget) &&
    explicitThinkingBudget > 0
  ) {
    return Math.min(65536, baseAnswerTokens + Math.round(explicitThinkingBudget));
  }

  // Model-aware official synchronous output ceilings (thinking + final answer share this cap)
  if (modelContext?.model) {
    const rawModel = modelContext.model.trim();
    if (isGeminiNativeProvider(modelContext.providerId, modelContext.baseUrl ?? '')) {
      const m = normalizeGeminiModelId(rawModel).toLowerCase();
      // Gemini 4 Carbon / Argon: Google recommends at least 32,768 (non-stream sync cap)
      if (isGemini4NoXHighModel(m)) {
        return 32768;
      }
      // Gemini Helium / Gemini 4 Neon / Hydrogen / Gemini 3.x: 65,536 sync output cap
      if (isGeminiHeliumModel(m) || /^gemini-[3-9]/.test(m)) {
        if (thinkingMode === 'minimal') {
          return Math.max(baseAnswerTokens + 1024, 2048);
        }
        if (thinkingMode === 'low') {
          return Math.max(baseAnswerTokens + 4096, 8192);
        }
        if (thinkingMode === 'medium') {
          return 32768;
        }
        return 65536;
      }
    } else if (isDeepSeekDirectModel(modelContext.providerId, rawModel)) {
      // DeepSeek V4.1 Flash / V4 Pro support up to 384K (393216) max_tokens
      if (thinkingMode === 'minimal' || thinkingMode === 'low') {
        return Math.max(baseAnswerTokens + 4096, 8192);
      }
      if (thinkingMode === 'max') {
        return 131072;
      }
      return 65536;
    }
  }

  let thinkingHeadroom: number;
  switch (thinkingMode) {
    case 'minimal':
      thinkingHeadroom = 1024;
      break;
    case 'low':
      thinkingHeadroom = 2048;
      break;
    case 'medium':
      thinkingHeadroom = 6144;
      break;
    case 'high':
      thinkingHeadroom = 18432;
      break;
    case 'max':
      thinkingHeadroom = 26624;
      break;
    case 'auto':
    default:
      thinkingHeadroom = 8192;
      break;
  }

  return Math.min(65536, baseAnswerTokens + thinkingHeadroom);
}

/**
 * Map unified ThinkingMode to Gemini native `generationConfig.thinkingConfig`.
 */
export function buildGeminiThinkingConfig(
  model: string,
  mode: ThinkingMode
): { thinkingBudget?: number; thinkingLevel?: string } | undefined {
  if (mode === 'auto') return undefined;

  const m = normalizeGeminiModelId(model).toLowerCase();
  if (!m) return undefined;

  // Legacy models without thinking controls
  if (
    /^gemini-1\./.test(m) ||
    (/^gemini-2\.0/.test(m) && !m.includes('thinking')) ||
    /^gemma-[123]\b/.test(m)
  ) {
    return undefined;
  }

  // Gemma 4 supports MINIMAL (off/minimal/low) and HIGH (medium/high/max)
  if (/^gemma-4/.test(m)) {
    return mode === 'off' || mode === 'minimal' || mode === 'low'
      ? { thinkingLevel: 'MINIMAL' }
      : { thinkingLevel: 'HIGH' };
  }

  // Gemini 2.5 series uses thinkingBudget (Pro min 128; Flash allows 0; max 24576)
  if (/^gemini-2\.5/.test(m)) {
    if (mode === 'off') {
      return { thinkingBudget: m.includes('pro') ? 128 : 0 };
    }
    if (mode === 'minimal') {
      return { thinkingBudget: m.includes('pro') ? 128 : 512 };
    }
    if (mode === 'low') return { thinkingBudget: 1024 };
    if (mode === 'medium') return { thinkingBudget: 4096 };
    if (mode === 'high') return { thinkingBudget: 16384 };
    return { thinkingBudget: 24576 };
  }

  // Gemini Helium supports minimal, low, medium, high (default), xhigh
  if (isGeminiHeliumModel(m)) {
    if (mode === 'off' || mode === 'minimal') return { thinkingLevel: 'MINIMAL' };
    if (mode === 'low') return { thinkingLevel: 'LOW' };
    if (mode === 'medium') return { thinkingLevel: 'MEDIUM' };
    if (mode === 'high') return { thinkingLevel: 'HIGH' };
    return { thinkingLevel: 'XHIGH' };
  }

  // Gemini 3 series uses thinkingLevel
  if (/^gemini-3/.test(m)) {
    // Gemini 3.8 Flash rejects MINIMAL; supports LOW / MEDIUM / HIGH
    if (isGemini38Model(m)) {
      if (mode === 'off' || mode === 'minimal' || mode === 'low') {
        return { thinkingLevel: 'LOW' };
      }
      if (mode === 'medium') return { thinkingLevel: 'MEDIUM' };
      return { thinkingLevel: 'HIGH' };
    }
    // Gemini 3 Pro Preview supports LOW / HIGH only (no MINIMAL, no MEDIUM)
    if (isGemini3ProExactModel(m)) {
      if (mode === 'off' || mode === 'minimal' || mode === 'low') {
        return { thinkingLevel: 'LOW' };
      }
      return { thinkingLevel: 'HIGH' };
    }
    // Gemini 3.1 Pro supports LOW / MEDIUM / HIGH; Flash / Flash-Lite support MINIMAL..HIGH
    if (mode === 'off' || mode === 'minimal') {
      return { thinkingLevel: m.includes('pro') ? 'LOW' : 'MINIMAL' };
    }
    if (mode === 'low') return { thinkingLevel: 'LOW' };
    if (mode === 'medium') return { thinkingLevel: 'MEDIUM' };
    return { thinkingLevel: 'HIGH' };
  }

  // Gemini 4 Carbon / Argon support LOW / MEDIUM / HIGH only (no MINIMAL, no XHIGH)
  if (isGemini4NoXHighModel(m)) {
    if (mode === 'off' || mode === 'minimal' || mode === 'low') {
      return { thinkingLevel: 'LOW' };
    }
    if (mode === 'medium') return { thinkingLevel: 'MEDIUM' };
    return { thinkingLevel: 'HIGH' };
  }

  // Gemini 4 Neon / Hydrogen / other 4+ use thinkingLevel ONLY (no thinkingBudget, no MINIMAL)
  if (/^gemini-[4-9]/.test(m)) {
    if (mode === 'off' || mode === 'minimal' || mode === 'low') {
      return { thinkingLevel: 'LOW' };
    }
    if (mode === 'medium') return { thinkingLevel: 'MEDIUM' };
    if (mode === 'high') return { thinkingLevel: 'HIGH' };
    return { thinkingLevel: 'XHIGH' };
  }

  // Other aliases (e.g. gemini-flash-latest / gemini-2.0-flash-thinking-exp)
  if (mode === 'off') return { thinkingBudget: 0 };
  if (mode === 'minimal') return { thinkingLevel: 'MINIMAL' };
  if (mode === 'low') return { thinkingLevel: 'LOW' };
  if (mode === 'medium') return { thinkingLevel: 'MEDIUM' };
  return { thinkingLevel: 'HIGH' };
}

/**
 * Map unified ThinkingMode to provider-specific OpenAI-compatible request fields.
 */
export function buildOpenAIThinkingParams(
  providerId: ProviderPresetId | undefined,
  model: string,
  mode: ThinkingMode
): Record<string, unknown> {
  const m = model.trim().toLowerCase();

  // Official DeepSeek API (and direct DeepSeek V4 / Flash on custom endpoints):
  // Server accepts reasoning_effort: none | low | high | max (medium -> high, minimal -> low).
  // Default 'auto' in Numa stays disabled to prevent accidental default-high quota burn.
  if (isDeepSeekDirectModel(providerId, m)) {
    if (mode === 'auto' || mode === 'off') {
      return { thinking: { type: 'disabled' } };
    }
    if (mode === 'minimal' || mode === 'low') {
      return { thinking: { type: 'enabled' }, reasoning_effort: 'low' };
    }
    if (mode === 'medium' || mode === 'high') {
      return { thinking: { type: 'enabled' }, reasoning_effort: 'high' };
    }
    return { thinking: { type: 'enabled' }, reasoning_effort: 'max' };
  }

  if (mode === 'auto') {
    if (
      providerId === 'siliconflow' &&
      /(deepseek-flash|deepseek-v4)/i.test(m)
    ) {
      return { enable_thinking: false };
    }
    return {};
  }

  if (providerId === 'qwen' || providerId === 'siliconflow') {
    if (mode === 'off') return { enable_thinking: false };
    if (mode === 'minimal') return { enable_thinking: true, thinking_budget: 512 };
    if (mode === 'low') return { enable_thinking: true, thinking_budget: 1024 };
    if (mode === 'medium') {
      return { enable_thinking: true, thinking_budget: 4096 };
    }
    if (mode === 'high') {
      return { enable_thinking: true, thinking_budget: 16384 };
    }
    return { enable_thinking: true, thinking_budget: 24576 };
  }

  if (providerId === 'zhipu') {
    const isGlm52Plus = /glm-5\.[2-9]/i.test(m) || /glm-[6-9]/i.test(m);
    if (mode === 'off') return { thinking: { type: 'disabled' } };
    if (mode === 'minimal' || mode === 'low') {
      return {
        thinking: { type: 'enabled' },
        ...(isGlm52Plus ? { reasoning_effort: 'low' } : {}),
      };
    }
    if (mode === 'medium') {
      return {
        thinking: { type: 'enabled' },
        ...(isGlm52Plus ? { reasoning_effort: 'medium' } : {}),
      };
    }
    if (mode === 'high') {
      return {
        thinking: { type: 'enabled' },
        ...(isGlm52Plus ? { reasoning_effort: 'high' } : {}),
      };
    }
    return {
      thinking: { type: 'enabled' },
      ...(isGlm52Plus ? { reasoning_effort: 'max' } : {}),
    };
  }

  if (providerId === 'kimi') {
    if (/kimi-k3/i.test(m)) {
      if (mode === 'off' || mode === 'minimal' || mode === 'low') {
        return { reasoning_effort: 'low' };
      }
      if (mode === 'medium') return { reasoning_effort: 'medium' };
      if (mode === 'high') return { reasoning_effort: 'high' };
      return { reasoning_effort: 'max' };
    }
    if (mode === 'off') return { thinking: { type: 'disabled' } };
    return { thinking: { type: 'enabled' } };
  }

  if (providerId === 'doubao') {
    if (mode === 'off') return { thinking: { type: 'disabled' } };
    return { thinking: { type: 'enabled' } };
  }

  // Custom / OpenAI-compatible Gemini / OpenRouter / generic OpenAI endpoints
  if (mode === 'off') return { reasoning_effort: 'none' };
  if (mode === 'minimal') return { reasoning_effort: 'minimal' };
  if (mode === 'low') return { reasoning_effort: 'low' };
  if (mode === 'medium') return { reasoning_effort: 'medium' };
  if (mode === 'high') return { reasoning_effort: 'high' };
  return { reasoning_effort: 'xhigh' };
}

/**
 * Describe current thinking mode mapping in concise Chinese for the UI.
 */
export function describeThinkingBehavior(
  providerId: ProviderPresetId | undefined,
  model: string,
  mode: ThinkingMode,
  baseUrl = ''
): { badge: string; hint: string } {
  const effectiveMode = resolveEffectiveThinkingMode(
    providerId,
    model,
    mode,
    baseUrl
  );

  if (
    isDeepSeekDirectModel(providerId, model) &&
    effectiveMode === 'auto'
  ) {
    return {
      badge: '默认 · 省流关闭',
      hint: 'DeepSeek V4.1 / V4 服务端默认开启 high 思考；Numa 默认显式关闭思考并锁定精简输出上限，可按需切为低 / 高 / 极致 (Max)。',
    };
  }

  if (effectiveMode === 'auto') {
    return {
      badge: '默认策略',
      hint: '不额外注入思考参数，按模型默认策略自适应推理。',
    };
  }

  const m = normalizeGeminiModelId(model).toLowerCase();

  if (isGeminiNativeProvider(providerId, baseUrl)) {
    const tc = buildGeminiThinkingConfig(model, effectiveMode);
    if (!tc) {
      return {
        badge: '标准推理',
        hint: '当前模型暂不支持思考深度调节，将按标准快速生成。',
      };
    }
    if (tc.thinkingBudget !== undefined) {
      if (m.includes('pro') && effectiveMode === 'minimal') {
        return {
          badge: 'budget=128',
          hint: 'Gemini 2.5 Pro 最低保留 128 tokens 思考预算（不可完全关闭）。',
        };
      }
      if (tc.thinkingBudget === 0) {
        return {
          badge: 'budget=0',
          hint: '已关闭思考预算，响应最快且省 Token（不支持时将自动回退）。',
        };
      }
      return {
        badge: `budget=${tc.thinkingBudget}`,
        hint: `思考预算上限 ${tc.thinkingBudget} tokens，复杂诊断更细致。`,
      };
    }
    if (tc.thinkingLevel) {
      if (/^gemma-4/.test(m)) {
        return {
          badge: `level=${tc.thinkingLevel}`,
          hint: 'Gemma 4 仅支持关闭 (MINIMAL) 与开启 (HIGH) 两档。',
        };
      }
      if (isGemini4NoXHighModel(m)) {
        return {
          badge: `level=${tc.thinkingLevel}`,
          hint: `Gemini 4 Carbon/Argon 仅支持 LOW / MEDIUM / HIGH（输出上限 32K）。`,
        };
      }
      if (isGeminiHeliumModel(m)) {
        return {
          badge: `level=${tc.thinkingLevel}`,
          hint: `Gemini Helium 原生五档之一（MINIMAL–XHIGH），同步输出上限自动放宽至 64K。`,
        };
      }
      if (isGemini38Model(m)) {
        return {
          badge: `level=${tc.thinkingLevel}`,
          hint: `Gemini 3.8 Flash 仅支持 LOW / MEDIUM / HIGH（不支持 MINIMAL），输出上限自动匹配。`,
        };
      }
      return {
        badge: `level=${tc.thinkingLevel}`,
        hint: `原生思考等级 ${tc.thinkingLevel}，并自动匹配官方输出上限以防截断。`,
      };
    }
  }

  const params = buildOpenAIThinkingParams(providerId, model, effectiveMode);
  if (typeof params.enable_thinking === 'boolean') {
    if (!params.enable_thinking) {
      return {
        badge: 'thinking=off',
        hint: '发送 enable_thinking: false，如模型不支持将自动回退默认。',
      };
    }
    return {
      badge: `budget=${String(params.thinking_budget ?? 'on')}`,
      hint: `发送 enable_thinking + 预算 ${String(params.thinking_budget ?? '')}，不兼容时自动回退。`,
    };
  }

  if (params.thinking && typeof params.thinking === 'object') {
    const tType = (params.thinking as { type?: string }).type ?? 'enabled';
    const effort =
      typeof params.reasoning_effort === 'string'
        ? ` · ${params.reasoning_effort}`
        : '';
    if (isDeepSeekDirectModel(providerId, model)) {
      return {
        badge: `thinking:${tType}${effort}`,
        hint: '严格按 DeepSeek 官方 none / low / high / max 档位发送，并匹配 8K / 64K / 128K 输出上限。',
      };
    }
    return {
      badge: `thinking:${tType}${effort}`,
      hint: '严格按所选思考深度发送参数并自动预留对应推理 Token 额度。',
    };
  }

  const effort = String(params.reasoning_effort ?? effectiveMode);
  return {
    badge: `effort=${effort}`,
    hint: '通过 reasoning_effort 严格传递所选推理深度，并按档位匹配输出上限。',
  };
}

/**
 * Strip reasoning-model thinking blocks (e.g., <think>...</think>, <thought>...</thought>)
 * and redundant markdown fence markers before JSON extraction.
 */
export function stripThinkingTags(rawText: string): string {
  let cleaned = rawText
    .replace(/<(think|thought|reasoning)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .trim();
  const openTagMatch = cleaned.match(/<(think|thought|reasoning)\b[^>]*>/i);
  if (openTagMatch) {
    const closeRe = new RegExp(`</${openTagMatch[1]}>`, 'i');
    if (!closeRe.test(cleaned)) {
      const braceIdx = cleaned.indexOf('{');
      if (braceIdx !== -1) {
        cleaned = cleaned.slice(braceIdx);
      } else {
        cleaned = cleaned.replace(
          /<(think|thought|reasoning)\b[^>]*>[\s\S]*/gi,
          ''
        );
      }
    }
  }
  return cleaned.trim();
}

const LATEX_ESCAPES: Array<[RegExp, string]> = [
  [/^\\times\b/, '×'],
  [/^\\div\b/, '÷'],
  [/^\\cdot\b/, '·'],
  [/^\\pm\b/, '±'],
  [/^\\approx\b/, '≈'],
  [/^\\neq\b/, '≠'],
  [/^\\leq\b/, '≤'],
  [/^\\geq\b/, '≥'],
];

function repairJsonText(input: string): string {
  // Pass 1: sanitize raw newlines/tabs and invalid LaTeX/escape sequences inside string literals
  const pass1: string[] = [];
  let inString = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (!inString) {
      if (ch === '"') inString = true;
      pass1.push(ch);
      continue;
    }

    if (ch === '"') {
      inString = false;
      pass1.push(ch);
      continue;
    }
    if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      pass1.push('\\n');
      continue;
    }
    if (ch === '\n') {
      pass1.push('\\n');
      continue;
    }
    if (ch === '\t') {
      pass1.push('\\t');
      continue;
    }
    if (ch.charCodeAt(0) < 0x20) {
      continue;
    }
    if (ch === '\\') {
      const slice = input.slice(i);
      let matchedLatex = false;
      for (const [re, sym] of LATEX_ESCAPES) {
        const m = slice.match(re);
        if (m) {
          pass1.push(sym);
          i += m[0].length - 1;
          matchedLatex = true;
          break;
        }
      }
      if (matchedLatex) continue;

      const next = input[i + 1];
      if (next === undefined) {
        pass1.push('\\\\');
        continue;
      }
      if (
        next === '"' ||
        next === '\\' ||
        next === '/' ||
        next === 'b' ||
        next === 'f' ||
        next === 'n' ||
        next === 'r' ||
        next === 't'
      ) {
        pass1.push('\\', next);
        i += 1;
        continue;
      }
      if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(input.slice(i + 2, i + 6))) {
        pass1.push(input.slice(i, i + 6));
        i += 5;
        continue;
      }
      // Escape stray backslash (e.g. \(, \), \frac) so JSON.parse does not throw
      pass1.push('\\\\');
      continue;
    }
    pass1.push(ch);
  }

  // Pass 2: remove trailing commas before } or ] outside strings
  const text = pass1.join('');
  const out: string[] = [];
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inStr) {
      out.push(ch);
      if (esc) {
        esc = false;
      } else if (ch === '\\') {
        esc = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out.push(ch);
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j += 1;
      if (text[j] === '}' || text[j] === ']') {
        continue;
      }
    }
    out.push(ch);
  }
  return out.join('');
}

function tryParseJsonCandidate(candidate: string): unknown | undefined {
  const trimmed = candidate.trim();
  if (!trimmed) return undefined;

  const unwrapIfStringified = (val: unknown): unknown => {
    if (typeof val === 'string') {
      const inner = val.trim();
      if (inner.startsWith('{') && inner.endsWith('}')) {
        try {
          return JSON.parse(inner);
        } catch {
          try {
            return JSON.parse(repairJsonText(inner));
          } catch {
            return val;
          }
        }
      }
    }
    return val;
  };

  try {
    return unwrapIfStringified(JSON.parse(trimmed));
  } catch {
    // try repaired JSON
  }

  try {
    const repaired = repairJsonText(trimmed);
    return unwrapIfStringified(JSON.parse(repaired));
  } catch {
    return undefined;
  }
}

function extractBalancedJsonObjects(text: string): string[] {
  const results: string[] = [];
  let inString = false;
  let escape = false;
  let depth = 0;
  let startIdx = -1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) startIdx = i;
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && startIdx !== -1) {
          results.push(text.slice(startIdx, i + 1));
          startIdx = -1;
        }
      }
    }
  }
  return results;
}

/**
 * Resiliently extract JSON from raw LLM text.
 * Supports reasoning <think> tags, markdown ```json fences, stray backticks,
 * prose wrappers containing braces, raw newlines inside strings, LaTeX escapes, and trailing commas.
 */
export function extractJsonFromModelOutput(rawText: string): unknown {
  const cleaned = stripThinkingTags(rawText);
  if (!cleaned) {
    throw new Error('模型未返回有效内容（可能仅输出了思考过程），请点击重试');
  }

  // 1. Direct parse (and repair fallback)
  const direct = tryParseJsonCandidate(cleaned);
  if (direct !== undefined && typeof direct === 'object' && direct !== null) {
    return direct;
  }

  // 2. Try all fenced ```json ... ``` or ``` ... ``` blocks (prefer the last valid JSON block)
  const fenceRegex = /```(?:json|JSON)?\s*([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  const fenceCandidates: string[] = [];
  while ((match = fenceRegex.exec(cleaned)) !== null) {
    if (match[1]) fenceCandidates.push(match[1].trim());
  }
  for (let i = fenceCandidates.length - 1; i >= 0; i -= 1) {
    const parsedFence = tryParseJsonCandidate(fenceCandidates[i]);
    if (
      parsedFence !== undefined &&
      typeof parsedFence === 'object' &&
      parsedFence !== null
    ) {
      return parsedFence;
    }
  }

  // 3. Strip stray backtick fences and scan balanced curly-brace objects (reverse order)
  const noFences = cleaned.replace(/```(?:json|JSON)?/g, '').trim();
  const balancedObjects = extractBalancedJsonObjects(noFences);
  for (let i = balancedObjects.length - 1; i >= 0; i -= 1) {
    const parsedObj = tryParseJsonCandidate(balancedObjects[i]);
    if (
      parsedObj !== undefined &&
      typeof parsedObj === 'object' &&
      parsedObj !== null
    ) {
      return parsedObj;
    }
  }

  // 4. Outermost brace span fallback
  const firstBrace = noFences.indexOf('{');
  const lastBrace = noFences.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const candidate = noFences.slice(firstBrace, lastBrace + 1);
    const parsedFallback = tryParseJsonCandidate(candidate);
    if (
      parsedFallback !== undefined &&
      typeof parsedFallback === 'object' &&
      parsedFallback !== null
    ) {
      return parsedFallback;
    }
  }

  throw new Error('AI 返回的内容格式解析失败，请点击「一键重试」或切换更稳定的模型');
}

function parseRecommendedFocusTags(
  val: unknown,
  source: CoachTagRecommendation['source']
): CoachTagRecommendation[] {
  if (!Array.isArray(val)) return [];
  const out: CoachTagRecommendation[] = [];
  const seen = new Set<TagId>();
  for (const item of val) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const tagStr = typeof obj.tag === 'string' ? obj.tag.trim() : '';
    if (!(ALL_TAG_IDS as string[]).includes(tagStr)) continue;
    const tag = tagStr as TagId;
    if (seen.has(tag)) continue;
    const rawPri =
      typeof obj.priority === 'string' ? obj.priority.trim().toLowerCase() : '';
    const priority: CoachTagRecommendation['priority'] =
      rawPri === 'high' || rawPri === 'medium' || rawPri === 'consolidate'
        ? rawPri
        : out.length === 0
          ? 'high'
          : out.length === 1
            ? 'medium'
            : 'consolidate';
    const reason =
      typeof obj.reason === 'string' && obj.reason.trim()
        ? obj.reason.trim()
        : `${TAG_CATALOG[tag].label}当前权重较高，建议专项攻克`;
    seen.add(tag);
    out.push({
      tag,
      priority,
      reason,
      ...(source ? { source } : {}),
    });
    if (out.length >= 4) break;
  }
  return out;
}

/**
 * Validate and normalize AI diagnosis response into strict app types.
 */
export function parseAndValidateDiagnosis(
  rawText: string,
  providerName: string,
  model: string,
  extras?: {
    scope?: DiagnosisScope;
    sourceSessionId?: string;
    thinkingMode?: ThinkingMode;
    thoughtTokens?: number;
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
    resolvedModel?: string;
    latencyMs?: number;
    fallbackNote?: string;
    sourceSessionIds?: string[];
    sourceSessionCount?: number;
    sourceTotalQuestions?: number;
    sourceLastSessionAt?: number;
    calibration?: {
      tagExpectedMs?: Partial<Record<TagId, number>>;
      currentAvgMs?: number;
    };
  }
): AIDiagnosisResult {
  const parsed = extractJsonFromModelOutput(rawText) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('诊断 JSON 根节点必须为对象');
  }

  const summary =
    typeof parsed.diagnosis_summary === 'string' &&
    parsed.diagnosis_summary.trim().length > 0
      ? parsed.diagnosis_summary.trim()
      : '';
  if (!summary) {
    throw new Error('诊断结果缺少 diagnosis_summary 字段');
  }

  const habitAnalysis =
    typeof parsed.habit_analysis === 'string' &&
    parsed.habit_analysis.trim().length > 0
      ? parsed.habit_analysis.trim()
      : undefined;
  const multiSessionReview =
    typeof parsed.multi_session_review === 'string' &&
    parsed.multi_session_review.trim().length > 0
      ? parsed.multi_session_review.trim()
      : undefined;

  const rawTips = Array.isArray(parsed.tips)
    ? parsed.tips
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim())
    : [];
  const tips =
    rawTips.length > 0
      ? rawTips.slice(0, 4)
      : [
          '做加减法时优先凑整十，减少进退位时的心算记忆负担。',
          '小数乘除先忽略小数点算整数，最后统一数位定位小数点。',
        ];

  const nextStageRaw = parsed.next_stage as Record<string, unknown> | undefined;
  if (!nextStageRaw || typeof nextStageRaw !== 'object') {
    throw new Error('诊断结果缺少 next_stage 计划配置');
  }

  const stageName =
    typeof nextStageRaw.stage_name === 'string' &&
    nextStageRaw.stage_name.trim().length > 0
      ? nextStageRaw.stage_name.trim()
      : 'AI 定制进阶阶段';

  const rawDaily = Number(nextStageRaw.daily_questions);
  const dailyQuestions =
    Number.isFinite(rawDaily) && rawDaily >= 5 && rawDaily <= 200
      ? Math.round(rawDaily)
      : 30;

  let rawAcc = Number(nextStageRaw.target_accuracy);
  if (Number.isFinite(rawAcc) && rawAcc > 1 && rawAcc <= 100) {
    rawAcc = rawAcc / 100;
  }
  const targetAccuracy =
    Number.isFinite(rawAcc) && rawAcc >= 0.5 && rawAcc <= 1
      ? Number(rawAcc.toFixed(2))
      : 0.92;

  const rawWeights = Array.isArray(nextStageRaw.weights)
    ? nextStageRaw.weights
    : [];
  const parsedWeights: TagWeight[] = [];

  for (const item of rawWeights) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const tagStr = typeof obj.tag === 'string' ? obj.tag.trim() : '';
    const weightNum = Number(obj.weight);
    if (
      (ALL_TAG_IDS as string[]).includes(tagStr) &&
      Number.isFinite(weightNum) &&
      weightNum > 0
    ) {
      parsedWeights.push({ tag: tagStr as TagId, weight: weightNum });
    }
  }

  const normalizedWeights = normalizeWeights(parsedWeights);

  const rawAvgMs = Number(nextStageRaw.target_avg_ms);
  let targetAvgMs =
    Number.isFinite(rawAvgMs) && rawAvgMs >= 800 && rawAvgMs <= 20000
      ? Math.round(rawAvgMs)
      : 3200;

  if (extras?.calibration?.tagExpectedMs && normalizedWeights.length > 0) {
    const expectedMap = extras.calibration.tagExpectedMs;
    const weightedExpected = normalizedWeights.reduce(
      (sum, w) => sum + (expectedMap[w.tag] ?? 3200) * w.weight,
      0
    );
    const minBound = Math.max(1000, Math.round(weightedExpected * 0.65));
    const maxBound = Math.min(9000, Math.round(weightedExpected * 1.6));
    targetAvgMs = Math.max(minBound, Math.min(maxBound, targetAvgMs));
  }

  const parsedRecTags = parseRecommendedFocusTags(
    parsed.recommended_focus_tags ?? parsed.recommendedFocusTags,
    'ai_diagnosis'
  );
  const recommendedFocusTags: CoachTagRecommendation[] =
    parsedRecTags.length > 0
      ? parsedRecTags
      : [...normalizedWeights]
          .sort((a, b) => b.weight - a.weight)
          .slice(0, 3)
          .map((w, idx) => ({
            tag: w.tag,
            priority:
              idx === 0 ? 'high' : idx === 1 ? 'medium' : 'consolidate',
            reason: `AI 阶段计划重点题型（配比 ${Math.round(w.weight * 100)}%）`,
            source: 'ai_diagnosis',
          }));

  const nextStage: AIStagePlan = {
    stage_name: stageName,
    daily_questions: dailyQuestions,
    target_accuracy: targetAccuracy,
    target_avg_ms: targetAvgMs,
    weights: normalizedWeights,
  };

  return {
    id: `diag_${Date.now().toString(36)}`,
    createdAt: Date.now(),
    ...(extras?.scope ? { scope: extras.scope } : {}),
    ...(extras?.sourceSessionId
      ? { sourceSessionId: extras.sourceSessionId }
      : {}),
    ...(extras?.sourceSessionIds && extras.sourceSessionIds.length > 0
      ? { sourceSessionIds: extras.sourceSessionIds }
      : {}),
    diagnosis_summary: summary,
    ...(habitAnalysis ? { habit_analysis: habitAnalysis } : {}),
    ...(multiSessionReview
      ? { multi_session_review: multiSessionReview }
      : {}),
    tips,
    recommended_focus_tags: recommendedFocusTags,
    next_stage: nextStage,
    providerName,
    model,
    ...(extras?.resolvedModel ? { resolvedModel: extras.resolvedModel } : {}),
    ...(typeof extras?.latencyMs === 'number' && extras.latencyMs >= 0
      ? { latencyMs: extras.latencyMs }
      : {}),
    ...(extras?.fallbackNote ? { fallbackNote: extras.fallbackNote } : {}),
    ...(typeof extras?.sourceSessionCount === 'number'
      ? { sourceSessionCount: extras.sourceSessionCount }
      : {}),
    ...(typeof extras?.sourceTotalQuestions === 'number'
      ? { sourceTotalQuestions: extras.sourceTotalQuestions }
      : {}),
    ...(typeof extras?.sourceLastSessionAt === 'number'
      ? { sourceLastSessionAt: extras.sourceLastSessionAt }
      : {}),
    ...(extras?.thinkingMode ? { thinkingMode: extras.thinkingMode } : {}),
    ...(typeof extras?.thoughtTokens === 'number' && extras.thoughtTokens > 0
      ? { thoughtTokens: extras.thoughtTokens }
      : {}),
    ...(typeof extras?.promptTokens === 'number' && extras.promptTokens > 0
      ? { promptTokens: extras.promptTokens }
      : {}),
    ...(typeof extras?.completionTokens === 'number' &&
    extras.completionTokens > 0
      ? { completionTokens: extras.completionTokens }
      : {}),
    ...(typeof extras?.totalTokens === 'number' && extras.totalTokens > 0
      ? { totalTokens: extras.totalTokens }
      : {}),
  };
}

function readFirstNonEmptyString(
  obj: Record<string, unknown>,
  keys: string[]
): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
    if (Array.isArray(val)) {
      const joined = val
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim())
        .join('；');
      if (joined) return joined;
    }
  }
  return '';
}

function parseTechniqueExampleList(val: unknown): TechniqueExample[] {
  if (!Array.isArray(val)) return [];
  const items: TechniqueExample[] = [];
  for (const raw of val) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const expression = readFirstNonEmptyString(obj, [
      'expression',
      'question',
      'expr',
      'problem',
    ]);
    const rawAns = obj.answer ?? obj.solution ?? obj.result;
    const answer =
      typeof rawAns === 'string' || typeof rawAns === 'number'
        ? String(rawAns).trim()
        : '';
    const stepsSource =
      obj.steps ?? obj.step ?? obj.explanation ?? obj.method;
    let rawSteps: string[] = [];
    if (Array.isArray(stepsSource)) {
      rawSteps = stepsSource
        .map((s) => {
          if (typeof s === 'string') return s.trim();
          if (s && typeof s === 'object') {
            return readFirstNonEmptyString(s as Record<string, unknown>, [
              'text',
              'step',
              'detail',
              'content',
            ]);
          }
          return '';
        })
        .filter((s) => s.length > 0);
    } else if (typeof stepsSource === 'string' && stepsSource.trim()) {
      rawSteps = stepsSource
        .split(/\n+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    }
    if (!expression || !answer) continue;
    items.push({
      expression,
      steps: rawSteps.length > 0 ? rawSteps.slice(0, 5) : [`得出答案 ${answer}`],
      answer,
    });
    if (items.length >= 4) break;
  }
  return items;
}

export function parseAndValidateTechniqueLesson(
  rawText: string,
  tag: TagId | 'general',
  providerName: string,
  model: string,
  extras?: {
    resolvedModel?: string;
    latencyMs?: number;
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  }
): AITechniqueLesson {
  const rawParsed = extractJsonFromModelOutput(rawText) as Record<
    string,
    unknown
  >;
  if (!rawParsed || typeof rawParsed !== 'object') {
    throw new Error('技巧课程 JSON 根节点必须为对象');
  }

  let parsed = rawParsed;
  const hasTopMethod = Boolean(
    readFirstNonEmptyString(parsed, [
      'core_method',
      'coreMethod',
      'method',
      'mnemonic',
      'core_technique',
    ])
  );
  if (!hasTopMethod) {
    for (const wrapperKey of ['lesson', 'data', 'result', 'technique']) {
      const inner = parsed[wrapperKey];
      if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
        parsed = inner as Record<string, unknown>;
        break;
      }
    }
  }

  const coreMethod = readFirstNonEmptyString(parsed, [
    'core_method',
    'coreMethod',
    'method',
    'mnemonic',
    'core_technique',
    'summary',
  ]);
  if (!coreMethod) {
    throw new Error('技巧教学内容缺少 core_method 核心口诀');
  }

  const defaultTitle =
    tag !== 'general' && tag in TAG_CATALOG
      ? `${TAG_CATALOG[tag].label}专项速算课`
      : '个性化心算技巧课';

  const title =
    readFirstNonEmptyString(parsed, ['title', 'lesson_title', 'name']) ||
    defaultTitle;

  const whyItHappens =
    readFirstNonEmptyString(parsed, [
      'why_it_happens',
      'whyItHappens',
      'habit_analysis',
      'habitAnalysis',
      'reason',
      'analysis',
    ]) ||
    '结合近期按键犹豫与高频卡顿，建议先锁定高位整十范围再补尾差。';

  const walkthrough = parseTechniqueExampleList(
    parsed.walkthrough ??
      parsed.examples ??
      parsed.worked_examples ??
      parsed.demo ??
      parsed.step_by_step
  );
  const microDrills = parseTechniqueExampleList(
    parsed.micro_drills ??
      parsed.microDrills ??
      parsed.drills ??
      parsed.exercises ??
      parsed.practice
  );

  return {
    id: `lesson_${Date.now().toString(36)}`,
    tag,
    title,
    createdAt: Date.now(),
    providerName,
    model,
    ...(extras?.resolvedModel ? { resolvedModel: extras.resolvedModel } : {}),
    ...(typeof extras?.latencyMs === 'number' && extras.latencyMs >= 0
      ? { latencyMs: extras.latencyMs }
      : {}),
    ...(typeof extras?.promptTokens === 'number' && extras.promptTokens > 0
      ? { promptTokens: extras.promptTokens }
      : {}),
    ...(typeof extras?.completionTokens === 'number' &&
    extras.completionTokens > 0
      ? { completionTokens: extras.completionTokens }
      : {}),
    ...(typeof extras?.totalTokens === 'number' && extras.totalTokens > 0
      ? { totalTokens: extras.totalTokens }
      : {}),
    core_method: coreMethod,
    why_it_happens: whyItHappens,
    walkthrough,
    micro_drills: microDrills,
    chat: [],
  };
}

/**
 * Extract final visible text (ignoring `thought: true` parts), resolved model, and token usage from Gemini `generateContent` response.
 */
export function extractGeminiResponseContent(data: unknown): {
  text: string;
  thoughtTokens?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  finishReason?: string;
  resolvedModel?: string;
} {
  const obj = (data && typeof data === 'object' ? data : {}) as Record<
    string,
    unknown
  >;
  const candidates = Array.isArray(obj.candidates) ? obj.candidates : [];
  const firstCandidate =
    candidates[0] && typeof candidates[0] === 'object'
      ? (candidates[0] as Record<string, unknown>)
      : undefined;

  const contentObj =
    firstCandidate?.content && typeof firstCandidate.content === 'object'
      ? (firstCandidate.content as Record<string, unknown>)
      : undefined;
  const parts = Array.isArray(contentObj?.parts) ? contentObj.parts : [];

  const textChunks: string[] = [];
  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    const p = part as Record<string, unknown>;
    if (p.thought === true) continue;
    if (typeof p.text === 'string' && p.text.length > 0) {
      textChunks.push(p.text);
    }
  }

  const usage =
    obj.usageMetadata && typeof obj.usageMetadata === 'object'
      ? (obj.usageMetadata as Record<string, unknown>)
      : undefined;
  const rawThoughtTokens = Number(usage?.thoughtsTokenCount);
  const thoughtTokens =
    Number.isFinite(rawThoughtTokens) && rawThoughtTokens > 0
      ? rawThoughtTokens
      : undefined;
  const rawPromptTokens = Number(usage?.promptTokenCount);
  const promptTokens =
    Number.isFinite(rawPromptTokens) && rawPromptTokens > 0
      ? rawPromptTokens
      : undefined;
  const rawCompletionTokens = Number(usage?.candidatesTokenCount);
  const completionTokens =
    Number.isFinite(rawCompletionTokens) && rawCompletionTokens > 0
      ? rawCompletionTokens
      : undefined;
  const rawTotalTokens = Number(usage?.totalTokenCount);
  const totalTokens =
    Number.isFinite(rawTotalTokens) && rawTotalTokens > 0
      ? rawTotalTokens
      : undefined;

  const finishReason =
    typeof firstCandidate?.finishReason === 'string'
      ? firstCandidate.finishReason
      : undefined;

  const resolvedModel =
    typeof obj.modelVersion === 'string' && obj.modelVersion.trim()
      ? obj.modelVersion.trim()
      : undefined;

  return {
    text: textChunks.join('').trim(),
    thoughtTokens,
    promptTokens,
    completionTokens,
    totalTokens,
    finishReason,
    resolvedModel,
  };
}

/**
 * Extract visible text, resolved model, token usage, and finish reason from OpenAI Chat Completions response.
 */
export function extractOpenAIResponseContent(data: unknown): {
  text: string;
  thoughtTokens?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  finishReason?: string;
  hasReasoningOnly?: boolean;
  resolvedModel?: string;
} {
  const obj = (data && typeof data === 'object' ? data : {}) as Record<
    string,
    unknown
  >;
  const choices = Array.isArray(obj.choices) ? obj.choices : [];
  const firstChoice =
    choices[0] && typeof choices[0] === 'object'
      ? (choices[0] as Record<string, unknown>)
      : undefined;
  const msg =
    firstChoice?.message && typeof firstChoice.message === 'object'
      ? (firstChoice.message as Record<string, unknown>)
      : undefined;

  let text = '';
  if (typeof msg?.content === 'string') {
    text = msg.content.trim();
  } else if (Array.isArray(msg?.content)) {
    const chunks: string[] = [];
    for (const block of msg.content) {
      if (!block || typeof block !== 'object') continue;
      const b = block as Record<string, unknown>;
      if (b.type === 'thinking' || b.type === 'reasoning') continue;
      if (typeof b.text === 'string') {
        chunks.push(b.text);
      }
    }
    text = chunks.join('').trim();
  }

  const hasReasoningField =
    (typeof msg?.reasoning_content === 'string' &&
      msg.reasoning_content.trim().length > 0) ||
    (typeof msg?.reasoning === 'string' && msg.reasoning.trim().length > 0);

  const usage =
    obj.usage && typeof obj.usage === 'object'
      ? (obj.usage as Record<string, unknown>)
      : undefined;
  const details =
    usage?.completion_tokens_details &&
    typeof usage.completion_tokens_details === 'object'
      ? (usage.completion_tokens_details as Record<string, unknown>)
      : undefined;
  const rawThoughtTokens = Number(
    details?.reasoning_tokens ?? usage?.reasoning_tokens
  );
  const thoughtTokens =
    Number.isFinite(rawThoughtTokens) && rawThoughtTokens > 0
      ? rawThoughtTokens
      : undefined;
  const rawPromptTokens = Number(usage?.prompt_tokens);
  const promptTokens =
    Number.isFinite(rawPromptTokens) && rawPromptTokens > 0
      ? rawPromptTokens
      : undefined;
  const rawCompletionTokens = Number(usage?.completion_tokens);
  const completionTokens =
    Number.isFinite(rawCompletionTokens) && rawCompletionTokens > 0
      ? rawCompletionTokens
      : undefined;
  const rawTotalTokens = Number(usage?.total_tokens);
  const totalTokens =
    Number.isFinite(rawTotalTokens) && rawTotalTokens > 0
      ? rawTotalTokens
      : undefined;

  const finishReason =
    typeof firstChoice?.finish_reason === 'string'
      ? firstChoice.finish_reason
      : undefined;

  const resolvedModel =
    typeof obj.model === 'string' && obj.model.trim()
      ? obj.model.trim()
      : undefined;

  return {
    text,
    thoughtTokens,
    promptTokens,
    completionTokens,
    totalTokens,
    finishReason,
    hasReasoningOnly: text.length === 0 && hasReasoningField,
    resolvedModel,
  };
}

/**
 * Parse and sort Gemini `v1beta/models` list into chat-capable FetchedModelInfo entries.
 */
export function parseGeminiModelsResponse(data: unknown): FetchedModelInfo[] {
  const obj = (data && typeof data === 'object' ? data : {}) as Record<
    string,
    unknown
  >;
  const rawModels = Array.isArray(obj.models) ? obj.models : [];

  const nonChatRe =
    /embedding|aqa|imagen|veo|tts|native-audio|lyria|robotics|computer-use|bisect|bison|gecko|learnlm/i;

  const rankGeminiModel = (id: string): number => {
    const lower = id.toLowerCase();
    let score = 0;
    if (lower.startsWith('gemini-4') || isGeminiHeliumModel(lower)) score += 500;
    else if (lower.startsWith('gemini-3')) {
      const m = lower.match(/^gemini-3\.(\d+)/);
      score += 400 + (m ? Number(m[1]) * 5 : 0);
    } else if (lower.startsWith('gemini-2.5')) score += 300;
    else if (lower.startsWith('gemini-2.0')) score += 200;
    else if (lower.startsWith('gemma-4')) score += 160;
    else if (lower.startsWith('gemini-1.5')) score += 100;
    else if (lower.startsWith('gemini-')) score += 120;
    else score += 50;

    if (lower.includes('flash') && !lower.includes('lite')) score += 30;
    else if (lower.includes('helium')) score += 30;
    else if (lower.includes('hydrogen')) score += 29;
    else if (lower.includes('neon')) score += 28;
    else if (lower.includes('argon') || lower.includes('carbon')) score += 27;
    else if (lower.includes('pro')) score += 25;
    else if (lower.includes('lite')) score += 20;

    if (!/-\d{3,}$/.test(lower) && !lower.includes('-exp')) score += 4;
    return score;
  };

  const seen = new Set<string>();
  const parsed: FetchedModelInfo[] = [];

  for (const item of rawModels) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawName =
      typeof rec.name === 'string'
        ? rec.name
        : typeof rec.baseModelId === 'string'
          ? rec.baseModelId
          : '';
    const id = normalizeGeminiModelId(rawName);
    if (!id || seen.has(id)) continue;

    if (Array.isArray(rec.supportedGenerationMethods)) {
      const methods = rec.supportedGenerationMethods.filter(
        (m): m is string => typeof m === 'string'
      );
      if (methods.length > 0 && !methods.includes('generateContent')) {
        continue;
      }
    }

    if (nonChatRe.test(id)) continue;

    seen.add(id);
    const displayName =
      typeof rec.displayName === 'string' && rec.displayName.trim()
        ? rec.displayName.trim()
        : undefined;
    const description =
      typeof rec.description === 'string' && rec.description.trim()
        ? rec.description.trim()
        : undefined;
    const supportsThinking =
      /^(gemini-(2\.5|[3-9]|helium)|gemma-4)|thinking/i.test(id);

    parsed.push({
      id,
      ...(displayName ? { displayName } : {}),
      ...(description ? { description } : {}),
      supportsThinking,
    });
  }

  return parsed.sort((a, b) => {
    const diff = rankGeminiModel(b.id) - rankGeminiModel(a.id);
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Parse and sort OpenAI-compatible `/models` response into chat-capable FetchedModelInfo entries.
 */
export function parseOpenAIModelsResponse(data: unknown): FetchedModelInfo[] {
  const obj = (data && typeof data === 'object' ? data : {}) as Record<
    string,
    unknown
  >;
  const listRaw = Array.isArray(data)
    ? data
    : Array.isArray(obj.data)
      ? obj.data
      : Array.isArray(obj.models)
        ? obj.models
        : [];

  const nonChatRe =
    /embedding|rerank|whisper|tts|dall-e|flux|stable-diffusion|moderation|(?:^|\/)bge-|kolors|cosyvoice|fish-speech|wan2|cogview|text-search|text-similarity/i;
  const thinkingRe =
    /reasoner|\br1\b|-r1|thinking|deepseek-flash|deepseek-v4|deepseek-v3\.2|qwen3|qwq|\bo[134](-|$)|gpt-5|glm-(4\.[5-9]|[5-9])|kimi-k[23]|gemini-(2\.5|[3-9])|gemma-4/i;

  const seen = new Set<string>();
  const parsed: FetchedModelInfo[] = [];

  for (const item of listRaw) {
    let rawId = '';
    let displayName: string | undefined;

    if (typeof item === 'string') {
      rawId = item.trim();
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      rawId =
        typeof rec.id === 'string'
          ? rec.id.trim()
          : typeof rec.name === 'string'
            ? rec.name.trim()
            : '';
      if (typeof rec.display_name === 'string' && rec.display_name.trim()) {
        displayName = rec.display_name.trim();
      } else if (typeof rec.displayName === 'string' && rec.displayName.trim()) {
        displayName = rec.displayName.trim();
      }
    }

    const id = normalizeGeminiModelId(rawId);
    if (!id || seen.has(id) || nonChatRe.test(id)) continue;
    seen.add(id);

    parsed.push({
      id,
      ...(displayName ? { displayName } : {}),
      supportsThinking: thinkingRe.test(id),
    });
  }

  return parsed.sort((a, b) => a.id.localeCompare(b.id));
}

function validateProviderConfig(
  config: ProviderConfig,
  requireModel = true
): string | null {
  if (!config.baseUrl.trim()) {
    return '请先填写 Base URL 接口地址';
  }
  if (!/^https?:\/\//i.test(config.baseUrl.trim())) {
    return 'Base URL 必须以 http:// 或 https:// 开头';
  }
  if (!config.apiKey.trim()) {
    return '请先填写 API Key';
  }
  if (requireModel && !config.model.trim()) {
    return '请先选择或填写模型名称（火山引擎豆包请填写接入点 ID）';
  }
  return null;
}

function extractApiErrorDetail(bodyText: string): string {
  const trimmed = bodyText.trim();
  if (!trimmed) return '';
  try {
    const json = JSON.parse(trimmed) as Record<string, unknown>;
    const errObj =
      json.error && typeof json.error === 'object'
        ? (json.error as Record<string, unknown>)
        : undefined;
    const rawMsg =
      typeof errObj?.message === 'string'
        ? errObj.message
        : typeof json.message === 'string'
          ? json.message
          : '';
    if (rawMsg.trim()) {
      return rawMsg.slice(0, 180).replace(/\s+/g, ' ').trim();
    }
  } catch {
    // non-JSON response
  }
  return trimmed.slice(0, 180).replace(/\s+/g, ' ').trim();
}

export function mapHttpError(status: number, bodyText: string): string {
  const snippet = extractApiErrorDetail(bodyText);
  if (
    /User location is not supported|location is not supported|not available in your country/i.test(
      bodyText
    )
  ) {
    return `地区受限 (HTTP ${status})：Google AI Studio 不支持当前 VPN 出口地区（常见如香港节点）。请在 Karing 中切换至美国、日本、新加坡或台湾节点，并开启 TUN 模式 / 将 generativelanguage.googleapis.com 加入代理规则后重试。`;
  }
  if (/API_KEY_INVALID|API key not valid/i.test(bodyText)) {
    return `API Key 无效 (HTTP ${status})：请检查 Google AI Studio 密钥是否复制完整或已启用。`;
  }
  if (status === 400) {
    return `请求参数错误 (400)：模型名、思考模式或请求格式不被接口支持。${
      snippet ? ` 详情：${snippet}` : ''
    }`;
  }
  if (status === 401) {
    return `鉴权失败 (401)：请检查 API Key 是否正确或已过期。${
      snippet ? ` 详情：${snippet}` : ''
    }`;
  }
  if (status === 403) {
    return `权限不足 (403)：当前密钥无权访问该模型、区域受限或账号余额不足。${
      snippet ? ` 详情：${snippet}` : ''
    }`;
  }
  if (status === 404) {
    return `接口或模型不存在 (404)：请检查 Base URL 与模型名称是否正确（可点击刷新抓取可用模型）。${
      snippet ? ` 详情：${snippet}` : ''
    }`;
  }
  if (status === 429) {
    return '请求过于频繁或配额已用尽 (429)：请稍后重试或检查账户额度。';
  }
  if (status === 503) {
    return '服务暂时高负载不可用 (503)：上游模型正忙，请稍后重试。';
  }
  return `请求失败 (HTTP ${status})：${snippet || '请检查接口配置'}`;
}

function isThinkingParamError(status: number, bodyText: string): boolean {
  if (status !== 400) return false;
  if (/API_KEY_INVALID|API key not valid/i.test(bodyText)) return false;
  if (/User location is not supported|location is not supported/i.test(bodyText)) {
    return false;
  }
  return /thinking|reasoning|thinkingConfig|thinking_budget|thinkingBudget|thinkingLevel|enable_thinking|responseMimeType|response_mime_type|response_format|json_object|systemInstruction|unknown.*field|unsupported.*parameter|invalid.*argument|extra_body/i.test(
    bodyText
  );
}

function mergeAbortSignals(
  timeoutMs: number,
  externalSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => {
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

let activeNetworkProxy: NetworkProxySettings = {
  mode: 'auto',
  host: '127.0.0.1',
  port: 3066,
  protocol: 'http',
};

export function setActiveNetworkProxy(settings?: NetworkProxySettings): void {
  if (!settings) return;
  activeNetworkProxy = {
    mode: settings.mode,
    host: settings.host.trim() || '127.0.0.1',
    port:
      Number.isInteger(settings.port) &&
      settings.port >= 1 &&
      settings.port <= 65535
        ? settings.port
        : 3066,
    protocol: settings.protocol === 'socks' ? 'socks' : 'http',
  };
}

export function getActiveNetworkProxy(): NetworkProxySettings {
  return { ...activeNetworkProxy };
}

export interface NetworkDiagnosticStep {
  channel: string;
  ok: boolean;
  portOpen?: boolean;
  status?: number;
  elapsedMs: number;
  geoBlocked?: boolean;
  detail: string;
}

export interface NetworkDiagnosticReport {
  targetUrl: string;
  nativeBridgeAvailable: boolean;
  recommendedProxy?: {
    host: string;
    port: number;
    protocol: 'http' | 'socks';
    label: string;
  };
  geoBlocked: boolean;
  summary: string;
  steps: NetworkDiagnosticStep[];
}

interface NumaHttpPlugin {
  request: (opts: {
    url: string;
    method: string;
    headers?: Record<string, string>;
    body?: string;
    connectTimeout?: number;
    readTimeout?: number;
    proxyMode?: 'auto' | 'direct' | 'custom';
    proxyHost?: string;
    proxyPort?: number;
    proxyType?: 'http' | 'socks';
  }) => Promise<{
    status: number;
    headers?: Record<string, string>;
    body: string;
    transport?: string;
  }>;
  diagnose: (opts: {
    url: string;
    headers?: Record<string, string>;
    proxyMode?: 'auto' | 'direct' | 'custom';
    proxyHost?: string;
    proxyPort?: number;
    proxyType?: 'http' | 'socks';
  }) => Promise<{
    steps: NetworkDiagnosticStep[];
    geoBlocked?: boolean;
    recommendedProxy?: {
      host: string;
      port: number;
      protocol: 'http' | 'socks';
      label: string;
    };
  }>;
}

function getNumaHttpPlugin(): NumaHttpPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (
    window as unknown as {
      Capacitor?: {
        Plugins?: { NumaHttp?: NumaHttpPlugin };
      };
    }
  ).Capacitor;
  const plugin = cap?.Plugins?.NumaHttp;
  if (plugin && typeof plugin.request === 'function') {
    return plugin;
  }
  return null;
}

interface CapacitorHttpPlugin {
  request: (opts: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    data?: unknown;
    connectTimeout?: number;
    readTimeout?: number;
  }) => Promise<{
    status: number;
    headers?: Record<string, string>;
    data: unknown;
  }>;
}

function getCapacitorHttpPlugin(): CapacitorHttpPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (
    window as unknown as {
      Capacitor?: {
        Plugins?: { CapacitorHttp?: CapacitorHttpPlugin };
      };
    }
  ).Capacitor;
  const plugin = cap?.Plugins?.CapacitorHttp;
  if (plugin && typeof plugin.request === 'function') {
    return plugin;
  }
  return null;
}

function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (
    window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
    }
  ).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

function normalizeHeaders(headers?: HeadersInit): Record<string, string> {
  if (!headers) return {};
  if (headers instanceof Headers) {
    const rec: Record<string, string> = {};
    headers.forEach((v, k) => {
      rec[k] = v;
    });
    return rec;
  }
  if (Array.isArray(headers)) {
    const rec: Record<string, string> = {};
    for (const [k, v] of headers) {
      rec[k] = v;
    }
    return rec;
  }
  return { ...headers };
}

function racePromiseWithAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal | null
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      const abortErr = new Error('The operation was aborted');
      abortErr.name = 'AbortError';
      reject(abortErr);
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    promise.then(
      (res) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        resolve(res);
      },
      (err) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

async function resilientFetch(
  url: string,
  init: RequestInit
): Promise<Response> {
  const headers = normalizeHeaders(init.headers);
  const numaHttp = getNumaHttpPlugin();

  // Priority 1: Android native pure-TCP + auto Karing/Clash/v2rayNG proxy channel
  if (numaHttp) {
    const nativeRes = await racePromiseWithAbort(
      numaHttp.request({
        url,
        method: (init.method ?? 'GET').toUpperCase(),
        headers,
        ...(typeof init.body === 'string' ? { body: init.body } : {}),
        connectTimeout: 10000,
        readTimeout: 240000,
        proxyMode: activeNetworkProxy.mode,
        proxyHost: activeNetworkProxy.host,
        proxyPort: activeNetworkProxy.port,
        proxyType: activeNetworkProxy.protocol,
      }),
      init.signal
    );

    const respHeaders = new Headers();
    if (nativeRes.headers) {
      for (const [k, v] of Object.entries(nativeRes.headers)) {
        if (typeof v === 'string') {
          try {
            respHeaders.set(k, v);
          } catch {
            // Ignore restricted headers
          }
        }
      }
    }
    if (!respHeaders.has('content-type')) {
      respHeaders.set('content-type', 'application/json');
    }
    if (nativeRes.transport) {
      respHeaders.set('x-numa-transport', nativeRes.transport);
    }
    return new Response(nativeRes.body ?? '', {
      status: nativeRes.status || 200,
      headers: respHeaders,
    });
  }

  // Priority 2: Standard WebView/Browser fetch (with bounded fallback to CapacitorHttp if present)
  const capHttp = getCapacitorHttpPlugin();
  let primaryErr: unknown;

  try {
    if (!capHttp) {
      const res = await fetch(url, init);
      return res;
    }

    const webAttemptController = new AbortController();
    const webTimer = setTimeout(() => webAttemptController.abort(), 8000);
    const onExtAbort = () => webAttemptController.abort();
    if (init.signal) {
      if (init.signal.aborted) webAttemptController.abort();
      else init.signal.addEventListener('abort', onExtAbort, { once: true });
    }
    try {
      return await fetch(url, {
        ...init,
        signal: webAttemptController.signal,
      });
    } finally {
      clearTimeout(webTimer);
      init.signal?.removeEventListener('abort', onExtAbort);
    }
  } catch (err) {
    primaryErr = err;
    if (init.signal?.aborted) {
      throw err;
    }
    if (!capHttp) {
      throw err;
    }
  }

  let data: unknown = undefined;
  if (typeof init.body === 'string') {
    try {
      data = JSON.parse(init.body);
    } catch {
      data = init.body;
    }
  } else if (init.body !== undefined && init.body !== null) {
    data = init.body;
  }

  const nativeRes = await racePromiseWithAbort(
    capHttp.request({
      url,
      method: (init.method ?? 'GET').toUpperCase(),
      headers,
      ...(data !== undefined ? { data } : {}),
      connectTimeout: 20000,
      readTimeout: 240000,
    }),
    init.signal
  ).catch((fallbackErr) => {
    if (fallbackErr instanceof Error && fallbackErr.name === 'AbortError') {
      throw fallbackErr;
    }
    const msg1 =
      primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
    const msg2 =
      fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
    throw new Error(`${msg1}；原生回退失败：${msg2}`);
  });

  const responseBody =
    typeof nativeRes.data === 'string'
      ? nativeRes.data
      : JSON.stringify(nativeRes.data ?? {});
  const respHeaders = new Headers();
  if (nativeRes.headers) {
    for (const [k, v] of Object.entries(nativeRes.headers)) {
      if (typeof v === 'string') {
        try {
          respHeaders.set(k, v);
        } catch {
          // Ignore restricted header names
        }
      }
    }
  }
  if (!respHeaders.has('content-type')) {
    respHeaders.set('content-type', 'application/json');
  }
  respHeaders.set('x-numa-transport', 'capacitor-http');
  return new Response(responseBody, {
    status: nativeRes.status || 200,
    headers: respHeaders,
  });
}

export function formatNetworkError(
  err: unknown,
  scene: 'models' | 'test' | 'diagnosis',
  useGeminiNative: boolean
): string {
  const rawMsg = err instanceof Error ? err.message : String(err);
  const native = isCapacitorNative();
  if (useGeminiNative) {
    if (native) {
      return `无法连接 Google AI Studio（${rawMsg}）。请点击「设置 → 一键网络诊断」，确认 Karing 端口 (3066/3067) 或 TUN 模式正常且节点位于美/日/新加坡。`;
    }
    return `无法连接 Google AI Studio（${rawMsg}）。若使用 Karing VPN 请切至美/日/新节点并开启 TUN 分流；网页端调试若受限 CORS，建议在 Android APK（内置纯 TCP/自动代理探测）中使用。`;
  }
  const actionLabel =
    scene === 'models' ? '抓取模型' : scene === 'test' ? '连通性测试' : 'AI 诊断';
  return native
    ? `${actionLabel}网络连接失败（${rawMsg}）。可使用「设置 → 一键网络诊断」检查通道与代理端口。`
    : `${actionLabel}请求被拦截或连接失败（若在网页端测试，部分接口可能限制浏览器 CORS，安装 Android APK 后可直连）：${rawMsg}`;
}

export async function diagnoseProviderNetwork(
  providerId: ProviderPresetId,
  config: ProviderConfig,
  proxySettings: NetworkProxySettings = activeNetworkProxy
): Promise<NetworkDiagnosticReport> {
  const meta = getProviderMeta(providerId);
  const baseUrl = config.baseUrl.trim() || meta.defaultBaseUrl;
  const useGeminiNative = isGeminiNativeProvider(providerId, baseUrl);
  const targetUrl = useGeminiNative
    ? buildGeminiModelsUrl(baseUrl)
    : buildModelsUrl(baseUrl);

  const headers: Record<string, string> = {};
  if (config.apiKey.trim()) {
    if (useGeminiNative) {
      headers['x-goog-api-key'] = config.apiKey.trim();
    } else {
      headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    }
  }

  const numaHttp = getNumaHttpPlugin();
  if (numaHttp && typeof numaHttp.diagnose === 'function') {
    try {
      const nativeDiag = await numaHttp.diagnose({
        url: targetUrl,
        headers,
        proxyMode: proxySettings.mode,
        proxyHost: proxySettings.host,
        proxyPort: proxySettings.port,
        proxyType: proxySettings.protocol,
      });

      const steps = Array.isArray(nativeDiag.steps) ? nativeDiag.steps : [];
      const okStep = steps.find((s) => s.ok);
      const geoBlocked = Boolean(
        nativeDiag.geoBlocked || steps.some((s) => s.geoBlocked)
      );

      let summary = '';
      if (geoBlocked) {
        summary =
          '网络已打通但触发 Google 地区限制（User location is not supported，常见于香港节点），请在 Karing 换用日本/美国/新加坡节点。';
      } else if (okStep) {
        summary = `已找到可用通道：${okStep.channel}（${okStep.elapsedMs}ms），后续请求将优先复用该通路。`;
      } else {
        summary =
          '直连与本机代理端口 (3066/3067/7890/10809) 均未连通：请确认 Karing 已开启服务；若开启 TUN 仍不通，请在 Karing「设置 → 端口」开启本地端口并允许局域网/本机回环，或放行 Numa。';
      }

      return {
        targetUrl,
        nativeBridgeAvailable: true,
        recommendedProxy: nativeDiag.recommendedProxy,
        geoBlocked,
        summary,
        steps,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        targetUrl,
        nativeBridgeAvailable: true,
        geoBlocked: false,
        summary: `原生诊断执行异常：${msg}`,
        steps: [
          {
            channel: '原生诊断桥接',
            ok: false,
            elapsedMs: 0,
            detail: msg,
          },
        ],
      };
    }
  }

  // Browser / non-NumaHttp environment fallback diagnostic
  const { signal, cleanup } = mergeAbortSignals(10000);
  const start = performance.now();
  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers,
      signal,
    });
    const elapsedMs = Math.round(performance.now() - start);
    const bodyText = res.ok ? '' : await res.text().catch(() => '');
    const geoBlocked = /User location is not supported|location is not supported/i.test(
      bodyText
    );
    const ok = res.ok || res.status === 401 || res.status === 403;
    return {
      targetUrl,
      nativeBridgeAvailable: false,
      geoBlocked,
      summary: geoBlocked
        ? '当前节点触发 Google 地区限制（请切换美/日/新加坡节点）。'
        : res.ok
          ? `浏览器通道直连成功（HTTP ${res.status} · ${elapsedMs}ms）。`
          : `目标可到达（HTTP ${res.status} · ${elapsedMs}ms），请核对 API Key 权限或配额。`,
      steps: [
        {
          channel: '浏览器 fetch',
          ok: ok && !geoBlocked,
          status: res.status,
          elapsedMs,
          geoBlocked,
          detail: res.ok
            ? '响应正常'
            : mapHttpError(res.status, bodyText).slice(0, 120),
        },
      ],
    };
  } catch (err) {
    const elapsedMs = Math.round(performance.now() - start);
    const msg = err instanceof Error ? err.message : String(err);
    return {
      targetUrl,
      nativeBridgeAvailable: false,
      geoBlocked: false,
      summary:
        '浏览器端直连失败（可能为代理未接管浏览器或 CORS 拦截）。建议在 Android APK 中运行诊断，APK 内置 NumaHttp 原生通道会自动探测 Karing 3066/3067 端口。',
      steps: [
        {
          channel: '浏览器 fetch',
          ok: false,
          elapsedMs,
          detail: msg,
        },
      ],
    };
  } finally {
    cleanup();
  }
}

export interface FetchModelsResult {
  ok: boolean;
  models: FetchedModelInfo[];
  message: string;
}

export async function fetchProviderModels(
  providerId: ProviderPresetId,
  config: ProviderConfig,
  externalSignal?: AbortSignal
): Promise<FetchModelsResult> {
  const meta = getProviderMeta(providerId);
  const effectiveConfig: ProviderConfig = {
    ...config,
    baseUrl: config.baseUrl.trim() || meta.defaultBaseUrl,
  };

  const validationErr = validateProviderConfig(effectiveConfig, false);
  if (validationErr) {
    return { ok: false, models: [], message: validationErr };
  }

  const useGeminiNative = isGeminiNativeProvider(
    providerId,
    effectiveConfig.baseUrl
  );
  const { signal, cleanup } = mergeAbortSignals(15000, externalSignal);

  try {
    if (useGeminiNative) {
      const collected: FetchedModelInfo[] = [];
      let pageToken: string | undefined;

      for (let page = 0; page < 5; page += 1) {
        const url = buildGeminiModelsUrl(effectiveConfig.baseUrl, pageToken);
        const res = await resilientFetch(url, {
          method: 'GET',
          headers: {
            'x-goog-api-key': effectiveConfig.apiKey.trim(),
          },
          signal,
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          return {
            ok: false,
            models: [],
            message: mapHttpError(res.status, errText),
          };
        }

        const data = (await res.json()) as Record<string, unknown>;
        collected.push(...parseGeminiModelsResponse(data));
        pageToken =
          typeof data.nextPageToken === 'string' && data.nextPageToken.trim()
            ? data.nextPageToken.trim()
            : undefined;
        if (!pageToken) break;
      }

      // Deduplicate across pages and preserve sorted order
      const deduped = parseGeminiModelsResponse({
        models: collected.map((m) => ({
          name: `models/${m.id}`,
          displayName: m.displayName,
          description: m.description,
          supportedGenerationMethods: ['generateContent'],
        })),
      });

      if (deduped.length === 0) {
        return {
          ok: false,
          models: [],
          message: '接口已响应，但未发现可用于对话生成的 Gemini 模型',
        };
      }

      return {
        ok: true,
        models: deduped,
        message: `已同步 ${deduped.length} 个可用 Gemini 模型`,
      };
    }

    const modelsUrl = buildModelsUrl(effectiveConfig.baseUrl);
    const res = await resilientFetch(modelsUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${effectiveConfig.apiKey.trim()}`,
      },
      signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      if (providerId === 'doubao' && (res.status === 404 || res.status === 400)) {
        return {
          ok: false,
          models: [],
          message:
            '火山引擎豆包需在控制台创建推理接入点，不支持直接拉取模型列表，请手动填写 ep-xxxx 接入点 ID',
        };
      }
      return {
        ok: false,
        models: [],
        message: mapHttpError(res.status, errText),
      };
    }

    const data = await res.json();
    const models = parseOpenAIModelsResponse(data);
    if (models.length === 0) {
      return {
        ok: false,
        models: [],
        message:
          providerId === 'doubao'
            ? '未拉取到接入点列表，请手动填写火山方舟推理接入点 ID (ep-xxxx)'
            : '接口已响应，但未解析到可用对话模型，请手动输入模型名称',
      };
    }

    return {
      ok: true,
      models,
      message: `已同步 ${models.length} 个可用模型`,
    };
  } catch (err) {
    if (externalSignal?.aborted) {
      return { ok: false, models: [], message: '已取消抓取' };
    }
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        models: [],
        message: useGeminiNative
          ? '抓取模型超时 (15s)：请检查 Karing VPN 节点（建议美/日/新）与 TUN 分流规则后重试'
          : '抓取模型超时 (15s)，请检查网络或代理设置',
      };
    }
    return {
      ok: false,
      models: [],
      message: formatNetworkError(err, 'models', useGeminiNative),
    };
  } finally {
    cleanup();
  }
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  resolvedModel?: string;
  thoughtTokens?: number;
  fallbackNote?: string;
  transport?: string;
}

export async function testAIConnection(
  config: ProviderConfig,
  providerId?: ProviderPresetId
): Promise<ConnectionTestResult> {
  const validationErr = validateProviderConfig(config, true);
  if (validationErr) {
    return { ok: false, latencyMs: 0, message: validationErr };
  }

  const useGeminiNative = isGeminiNativeProvider(providerId, config.baseUrl);
  const thinkingMode = resolveTaskThinkingMode(
    providerId,
    config.model,
    config.thinkingMode,
    config.baseUrl,
    'test'
  );
  const start = performance.now();
  const testTimeoutMs = resolveThinkingTimeoutMs(thinkingMode, 25000, true);
  const { signal, cleanup } = mergeAbortSignals(testTimeoutMs);

  try {
    if (useGeminiNative) {
      const modelId = normalizeGeminiModelId(config.model);
      const endpoint = buildGeminiGenerateUrl(config.baseUrl, modelId);
      const thinkingConfig = buildGeminiThinkingConfig(modelId, thinkingMode);

      const postGemini = async (withThinking: boolean) => {
        const isGeminiThinkingOn =
          withThinking &&
          ((Boolean(thinkingConfig) && thinkingConfig?.thinkingBudget !== 0) ||
            (thinkingMode === 'auto' &&
              !/^(gemini-1\.|gemini-2\.0(?!.*thinking)|gemma-[123]\b)/.test(
                modelId.toLowerCase()
              )));
        const generationConfig: Record<string, unknown> = {
          maxOutputTokens: resolveMaxOutputTokens(
            'test',
            thinkingMode,
            isGeminiThinkingOn,
            withThinking ? thinkingConfig?.thinkingBudget : undefined,
            {
              providerId,
              model: modelId,
              baseUrl: config.baseUrl,
            }
          ),
        };
        if (withThinking && thinkingConfig) {
          generationConfig.thinkingConfig = thinkingConfig;
        }
        const body: Record<string, unknown> = {
          contents: [{ role: 'user', parts: [{ text: 'Reply with OK.' }] }],
          generationConfig,
        };
        return resilientFetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': config.apiKey.trim(),
          },
          body: JSON.stringify(body),
          signal,
        });
      };

      let fallbackNote: string | undefined;
      let res = await postGemini(true);
      if (!res.ok && thinkingConfig) {
        const firstErr = await res.text().catch(() => '');
        if (isThinkingParamError(res.status, firstErr) && thinkingMode === 'auto') {
          fallbackNote = '所选模型不支持默认思考参数，已按标准模式探测';
          res = await postGemini(false);
        } else {
          const latencyMs = Math.round(performance.now() - start);
          return {
            ok: false,
            latencyMs,
            message: mapHttpError(res.status, firstErr),
          };
        }
      }

      const latencyMs = Math.round(performance.now() - start);
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return {
          ok: false,
          latencyMs,
          message: mapHttpError(res.status, errText),
        };
      }

      const data = await res.json();
      const extracted = extractGeminiResponseContent(data);
      if (!extracted.text) {
        return {
          ok: false,
          latencyMs,
          message:
            extracted.finishReason === 'MAX_TOKENS'
              ? '模型思考耗尽了输出上限，请检查模型配置或重试'
              : '接口已响应，但 Gemini 未返回可见文本内容',
        };
      }

      const transport = res.headers.get('x-numa-transport') || undefined;
      const resolvedLabel = extracted.resolvedModel
        ? `（实测模型 ${extracted.resolvedModel}）`
        : '';
      const thoughtHint = extracted.thoughtTokens
        ? `，思考 ${extracted.thoughtTokens} tok`
        : '';
      const transportHint = transport ? `，通道 ${transport}` : '';
      const fallbackSuffix = fallbackNote ? `；${fallbackNote}` : '';
      return {
        ok: true,
        latencyMs,
        resolvedModel: extracted.resolvedModel,
        thoughtTokens: extracted.thoughtTokens,
        fallbackNote,
        transport,
        message: `连接成功 (${latencyMs} ms)，请求 ${modelId} 响应正常${resolvedLabel}${thoughtHint}${transportHint}${fallbackSuffix}`,
      };
    }

    // OpenAI-compatible path
    const endpoint = buildEndpointUrl(config.baseUrl);
    const thinkingParams = buildOpenAIThinkingParams(
      providerId,
      config.model,
      thinkingMode
    );
    const thinkingField = thinkingParams.thinking as
      | { type?: string }
      | undefined;
    const isThinkingOffExplicit =
      thinkingField?.type === 'disabled' ||
      thinkingParams.enable_thinking === false ||
      thinkingParams.reasoning_effort === 'none' ||
      thinkingMode === 'off';
    const initialThinkingOn =
      !isThinkingOffExplicit &&
      (thinkingField?.type === 'enabled' ||
        thinkingParams.enable_thinking === true ||
        (typeof thinkingParams.reasoning_effort === 'string' &&
          thinkingParams.reasoning_effort !== 'none') ||
        /(reasoner|\br1\b|-r1|thinking|deepseek-flash|deepseek-v4|^o[134])/i.test(
          config.model
        ));

    const postOpenAI = async (
      params: Record<string, unknown>,
      thinkingOn: boolean
    ) => {
      const explicitBudget =
        typeof params.thinking_budget === 'number'
          ? params.thinking_budget
          : undefined;
      const body: Record<string, unknown> = {
        model: config.model.trim(),
        messages: [{ role: 'user', content: 'Reply with OK.' }],
        max_tokens: resolveMaxOutputTokens(
          'test',
          thinkingMode,
          thinkingOn,
          explicitBudget,
          {
            providerId,
            model: config.model,
            baseUrl: config.baseUrl,
          }
        ),
        ...params,
      };
      return resilientFetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey.trim()}`,
        },
        body: JSON.stringify(body),
        signal,
      });
    };

    let fallbackNote: string | undefined;
    let res = await postOpenAI(thinkingParams, initialThinkingOn);
    if (!res.ok && Object.keys(thinkingParams).length > 0) {
      const firstErr = await res.text().catch(() => '');
      if (isThinkingParamError(res.status, firstErr)) {
        const isDeepSeekDisabled =
          thinkingField?.type === 'disabled' &&
          (providerId === 'deepseek' ||
            /(deepseek-flash|deepseek-v4)/i.test(config.model));
        if (isDeepSeekDisabled) {
          res = await postOpenAI({ reasoning_effort: 'none' }, false);
          if (!res.ok) {
            const secondErr = await res.text().catch(() => '');
            if (isThinkingParamError(res.status, secondErr)) {
              fallbackNote = '所选模型不支持当前关闭参数，已按兼容模式探测';
              res = await postOpenAI({}, false);
            } else {
              const latencyMs = Math.round(performance.now() - start);
              return {
                ok: false,
                latencyMs,
                message: mapHttpError(res.status, secondErr),
              };
            }
          } else {
            fallbackNote = '所选网关使用 reasoning_effort 兼容关闭思考';
          }
        } else if (thinkingMode === 'auto' || thinkingMode === 'off') {
          fallbackNote = '所选模型不支持当前思考参数，已按标准模式探测';
          res = await postOpenAI({}, false);
        } else {
          const latencyMs = Math.round(performance.now() - start);
          return {
            ok: false,
            latencyMs,
            message: mapHttpError(res.status, firstErr),
          };
        }
      } else {
        const latencyMs = Math.round(performance.now() - start);
        return {
          ok: false,
          latencyMs,
          message: mapHttpError(res.status, firstErr),
        };
      }
    }

    const latencyMs = Math.round(performance.now() - start);
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        latencyMs,
        message: mapHttpError(res.status, errText),
      };
    }

    const data = await res.json();
    const extracted = extractOpenAIResponseContent(data);
    if (!extracted.text) {
      return {
        ok: false,
        latencyMs,
        message: extracted.hasReasoningOnly
          ? '模型仅返回了思考内容而未输出正文，请调低思考深度后重试'
          : '接口已响应，但返回结构不符合 OpenAI Chat Completions 标准',
      };
    }

    const transport = res.headers.get('x-numa-transport') || undefined;
    const resolvedLabel = extracted.resolvedModel
      ? `（实测模型 ${extracted.resolvedModel}）`
      : '';
    const thoughtHint = extracted.thoughtTokens
      ? `，思考 ${extracted.thoughtTokens} tok`
      : '';
    const transportHint = transport ? `，通道 ${transport}` : '';
    const fallbackSuffix = fallbackNote ? `；${fallbackNote}` : '';
    return {
      ok: true,
      latencyMs,
      resolvedModel: extracted.resolvedModel,
      thoughtTokens: extracted.thoughtTokens,
      fallbackNote,
      transport,
      message: `连接成功 (${latencyMs} ms)，请求 ${config.model.trim()} 响应正常${resolvedLabel}${thoughtHint}${transportHint}${fallbackSuffix}`,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        latencyMs,
        message: useGeminiNative
          ? '连接超时 (25s)：请检查 Karing VPN 节点（建议美/日/新）与 TUN 分流规则后重试'
          : '连接超时 (25s)：请检查网络或代理设置',
      };
    }
    return {
      ok: false,
      latencyMs,
      message: formatNetworkError(err, 'test', useGeminiNative),
    };
  } finally {
    cleanup();
  }
}

export function buildCompactTagCatalog(): string {
  return ALL_TAG_IDS.map(
    (id) =>
      `${id}(${TAG_CATALOG[id].level}:${TAG_CATALOG[id].label},${TAG_EXPECTED_MS[id]})`
  ).join('|');
}

export function buildDiagnosisSystemPrompt(
  scope: DiagnosisScope = 'summary'
): string {
  const tagReference = buildCompactTagCatalog();
  const inputGuide =
    scope === 'single'
      ? `累计批次输入(m="s"): s={sc累计组数,mode,stg,q总题,a(0-1),ms,sr(速度比),p50,p90,d?:{pn历史组,da准确率差pp,dsr速度差}}; hb={st(bal/acc/spd/hes),fk首键ms,tp输入ms,br退格%,sc自纠,fat末段pp}; tg=[{t,n,a,ms,sr,h犹豫,e主错因}]; bad/slow="t|expr|ok|in|ms|fk|bk|ep|path"(cb10借位十位/ones个位/dec小数点/swap倒序/inc未完/calc误算); pl/bs=计划与瓶颈bn/zpd/候选rec。`
      : `复盘输入(m="sum"): ov={sc组,q题,a(0-1),ms,p50,p90,dsrPct提速%}; ep=早中近分期[{k,sc,q,a,ms,sr}]; lv=L1..L6掌控(M熟/S稳/W弱/C危); hb={st,fk,tp,br,sc,fat}; tg=Top5弱+Top2强[{t,n,a,ra近率,sr,m掌控,tr趋势i/s/d,e}]; err/bad/slow=错因与样本"t|expr|ok|in|ms|fk|bk|ep|path"; pl/bs=计划与瓶颈bn/zpd。`;

  const reviewSpec =
    scope === 'single'
      ? `"multi_session_review": "30~70字点评本批累计训练对比d的变化或组间稳定性节奏建议"`
      : `"multi_session_review": "50~100字点评ep跨期演变与下阶段节奏建议"`;

  return `你是Numa口算教练。按压缩数据输出诊断、速算技巧、推荐攻克题型与下阶段权重。只输出单个合法json对象，禁代码块/多余文本/未转义换行/LaTeX反斜杠(用+ - × ÷)，不出具体题。

tag表(ms基准): ${tagReference}
${inputGuide}
策略: a<0.85优先提准；a>=0.88且sr>1.3拆解提速；有bn保留20%~35%补基权重；zpd.adv=true引入15%~25%高一级tag。

json模板:
{
  "diagnosis_summary": "70~135字诊断(优势/核心弱项/瓶颈或进阶状态)",
  "habit_analysis": "45~95字结合fk/br/轨迹分析错慢成因",
  ${reviewSpec},
  "tips": ["针对弱项速算拆解1", "速算技巧2"],
  "recommended_focus_tags": [
    { "tag": "sub_100_borrow", "priority": "high", "reason": "12~32字理由" },
    { "tag": "add_100_carry", "priority": "medium", "reason": "12~32字理由" },
    { "tag": "mul_table", "priority": "consolidate", "reason": "12~32字理由" }
  ],
  "next_stage": {
    "stage_name": "简洁阶段名",
    "daily_questions": 25,
    "target_accuracy": 0.92,
    "target_avg_ms": 3000,
    "weights": [{ "tag": "sub_100_borrow", "weight": 0.45 }, { "tag": "add_100_carry", "weight": 0.35 }, { "tag": "mul_table", "weight": 0.20 }]
  }
}
规则: weights含2~5个合法tag且和=1；recommended_focus_tags含3个(high/medium/consolidate)；daily_questions 15~60整数。`;
}

function buildDiagnosisUserPrompt(
  scope: DiagnosisScope,
  payload: unknown,
  sessionsAnalyzed = 1
): string {
  const prefix =
    scope === 'single'
      ? sessionsAnalyzed > 1
        ? `以下是我自上次分析后累计完成的 ${sessionsAnalyzed} 组训练压缩统计数据（附历史精简对比），请生成累计深度诊断与下阶段权重 json：`
        : '以下是我本批待分析练习的压缩统计数据（附历史精简对比），请生成深度诊断与下阶段权重 json：'
      : '以下是我全周期分阶段压缩的口算总览数据，请生成总结复盘诊断与下阶段权重 json：';
  return `${prefix}\n${JSON.stringify(payload)}`;
}

export interface DiagnosisTokenEstimate {
  scope: DiagnosisScope;
  estimatedInputTokens: number;
  systemTokens: number;
  payloadTokens: number;
  sessionsAnalyzed: number;
  totalQuestions: number;
}

export function estimateDiagnosisPromptTokens(
  sessions: SessionRecord[],
  currentPlan: AIStagePlan,
  scope: DiagnosisScope = 'single',
  diagnoses: AIDiagnosisResult[] = []
): DiagnosisTokenEstimate {
  const targetSessions =
    scope === 'single'
      ? (() => {
          const pending = selectPendingIncrementalSessions(sessions, diagnoses);
          return pending.length > 0
            ? pending
            : selectSessionsForOverwriteSingle(sessions, diagnoses);
        })()
      : undefined;

  const compressed = buildCompressedDiagnosisPayload(
    sessions,
    currentPlan,
    scope,
    targetSessions ? { targetSessions } : undefined
  );
  const systemPrompt = buildDiagnosisSystemPrompt(scope);
  const userPrompt = buildDiagnosisUserPrompt(
    scope,
    compressed.payload,
    compressed.sessionsAnalyzed
  );
  const systemTokens = estimateTokenCount(systemPrompt);
  const payloadTokens = estimateTokenCount(userPrompt);
  return {
    scope,
    estimatedInputTokens: systemTokens + payloadTokens,
    systemTokens,
    payloadTokens,
    sessionsAnalyzed: compressed.sessionsAnalyzed,
    totalQuestions: compressed.totalQuestions,
  };
}

export async function requestAIDiagnosis(
  aiConfig: AIConfig,
  sessions: SessionRecord[],
  currentPlan: AIStagePlan,
  scope: DiagnosisScope = 'single',
  options?: {
    diagnoses?: AIDiagnosisResult[];
    overwriteLatest?: boolean;
  }
): Promise<AIDiagnosisResult> {
  const providerMeta = getProviderMeta(aiConfig.activeProvider);
  const config = aiConfig.providers[aiConfig.activeProvider];

  const validationErr = validateProviderConfig(config, true);
  if (validationErr) {
    throw new Error(
      `${validationErr}（请在「设置」页配置 ${providerMeta.shortName}）`
    );
  }

  if (sessions.length === 0) {
    throw new Error('暂无答题记录，请先完成一组练习或首次摸底测试再发起 AI 诊断');
  }

  let targetSessions: SessionRecord[] | undefined;
  if (scope === 'single') {
    if (options?.overwriteLatest) {
      targetSessions = selectSessionsForOverwriteSingle(
        sessions,
        options?.diagnoses ?? []
      );
    } else if (options?.diagnoses) {
      const pending = selectPendingIncrementalSessions(
        sessions,
        options.diagnoses
      );
      if (pending.length > 0) {
        targetSessions = pending;
      }
    }
  }

  const compressed = buildCompressedDiagnosisPayload(
    sessions,
    currentPlan,
    scope,
    targetSessions ? { targetSessions } : undefined
  );
  const systemPrompt = buildDiagnosisSystemPrompt(scope);
  const userPrompt = buildDiagnosisUserPrompt(
    scope,
    compressed.payload,
    compressed.sessionsAnalyzed
  );
  const taskKind: AITaskKind =
    scope === 'single' ? 'diagnosis_single' : 'diagnosis_summary';

  const useGeminiNative = isGeminiNativeProvider(
    aiConfig.activeProvider,
    config.baseUrl
  );
  const thinkingMode = resolveTaskThinkingMode(
    aiConfig.activeProvider,
    config.model,
    config.thinkingMode,
    config.baseUrl,
    taskKind
  );
  const start = performance.now();
  const latestSessionAt = sessions.reduce(
    (max, s) => Math.max(max, s.finishedAt || s.startedAt || 0),
    0
  );
  const targetSession = compressed.sessionId
    ? sessions.find((s) => s.id === compressed.sessionId)
    : undefined;
  const sourceSessionIds = compressed.sessionIds;
  const sourceSessionCount = compressed.sessionsAnalyzed;
  const sourceTotalQuestions = compressed.totalQuestions;
  const sourceLastSessionAt =
    scope === 'single' && targetSession
      ? targetSession.finishedAt || targetSession.startedAt || latestSessionAt
      : latestSessionAt;
  const diagTimeoutMs = resolveThinkingTimeoutMs(thinkingMode, 90000);
  const { signal, cleanup } = mergeAbortSignals(diagTimeoutMs);

  try {
    if (useGeminiNative) {
      const modelId = normalizeGeminiModelId(config.model);
      const endpoint = buildGeminiGenerateUrl(config.baseUrl, modelId);
      const isGemma = /^gemma-/i.test(modelId);
      const isGemini3Plus = /^gemini-([3-9]|helium)/i.test(modelId);
      const thinkingConfig = buildGeminiThinkingConfig(modelId, thinkingMode);

      const postGeminiDiagnosis = async (
        withThinkingCfg: boolean,
        withJsonMime: boolean
      ) => {
        const effectiveCfg = withThinkingCfg ? thinkingConfig : undefined;
        const isGeminiThinkingOn =
          (Boolean(effectiveCfg) && effectiveCfg?.thinkingBudget !== 0) ||
          (thinkingMode === 'auto' &&
            !/^(gemini-1\.|gemini-2\.0(?!.*thinking)|gemma-[123]\b)/.test(
              modelId.toLowerCase()
            ));
        const generationConfig: Record<string, unknown> = {
          maxOutputTokens: resolveMaxOutputTokens(
            taskKind,
            thinkingMode,
            isGeminiThinkingOn,
            effectiveCfg?.thinkingBudget,
            {
              providerId: aiConfig.activeProvider,
              model: modelId,
              baseUrl: config.baseUrl,
            }
          ),
        };
        if (!isGemma && withJsonMime) {
          generationConfig.responseMimeType = 'application/json';
        }
        if (!isGemini3Plus) {
          generationConfig.temperature = 0.4;
        }
        if (effectiveCfg) {
          generationConfig.thinkingConfig = effectiveCfg;
        }

        const body: Record<string, unknown> = isGemma
          ? {
              contents: [
                {
                  role: 'user',
                  parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }],
                },
              ],
              generationConfig,
            }
          : {
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
              generationConfig,
            };

        return resilientFetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': config.apiKey.trim(),
          },
          body: JSON.stringify(body),
          signal,
        });
      };

      let fallbackNote: string | undefined;
      let usedJsonMime = !isGemma;
      let res = await postGeminiDiagnosis(true, usedJsonMime);
      if (!res.ok) {
        const firstErr = await res.text().catch(() => '');
        const isMimeOnlyErr =
          /responseMimeType|response_mime_type|json/i.test(firstErr) &&
          !/thinkingConfig|thinkingBudget|thinkingLevel|thinking/i.test(firstErr);
        if (res.status === 400 && isMimeOnlyErr && usedJsonMime) {
          // Retry strictly preserving the user's selected thinkingConfig, only relaxing responseMimeType
          usedJsonMime = false;
          res = await postGeminiDiagnosis(true, false);
        } else {
          throw new Error(mapHttpError(res.status, firstErr));
        }
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(mapHttpError(res.status, errText));
      }

      let data = await res.json();
      let extracted = extractGeminiResponseContent(data);

      const parseResult = () =>
        parseAndValidateDiagnosis(extracted.text, providerMeta.name, modelId, {
          scope,
          sourceSessionId: compressed.sessionId,
          sourceSessionIds,
          thinkingMode,
          thoughtTokens: extracted.thoughtTokens,
          promptTokens: extracted.promptTokens,
          completionTokens: extracted.completionTokens,
          totalTokens: extracted.totalTokens,
          resolvedModel: extracted.resolvedModel,
          latencyMs: Math.round(performance.now() - start),
          fallbackNote,
          sourceSessionCount,
          sourceTotalQuestions,
          sourceLastSessionAt,
          calibration: {
            tagExpectedMs: TAG_EXPECTED_MS,
            currentAvgMs: compressed.overallAvgMs,
          },
        });

      try {
        if (!extracted.text) {
          throw new Error(
            extracted.finishReason === 'MAX_TOKENS'
              ? '模型输出达到 Token 上限，未能完整生成诊断正文，请重试或适当调整思考深度'
              : 'Gemini 未返回有效诊断内容'
          );
        }
        return parseResult();
      } catch (firstParseErr) {
        // Retry once without responseMimeType while STRICTLY preserving the user's selected thinkingMode
        if (usedJsonMime && extracted.finishReason !== 'MAX_TOKENS') {
          usedJsonMime = false;
          const retryRes = await postGeminiDiagnosis(true, false);
          if (retryRes.ok) {
            data = await retryRes.json();
            extracted = extractGeminiResponseContent(data);
            if (extracted.text) {
              return parseResult();
            }
          }
        }
        throw firstParseErr;
      }
    }

    // OpenAI-compatible path
    const endpoint = buildEndpointUrl(config.baseUrl);

    const postOpenAIDiagnosis = async (
      modeToUse: ThinkingMode | null,
      withJsonFormat: boolean,
      overrideThinkingParams?: Record<string, unknown>
    ) => {
      const thinkingParams = overrideThinkingParams
        ? overrideThinkingParams
        : modeToUse !== null
          ? buildOpenAIThinkingParams(
              aiConfig.activeProvider,
              config.model,
              modeToUse
            )
          : {};
      const thinkingField = thinkingParams.thinking as
        | { type?: string }
        | undefined;
      const isThinkingOffExplicit =
        overrideThinkingParams?.reasoning_effort === 'none' ||
        thinkingField?.type === 'disabled' ||
        thinkingParams.enable_thinking === false ||
        thinkingParams.reasoning_effort === 'none' ||
        modeToUse === 'off';
      const isThinkingOn =
        !isThinkingOffExplicit &&
        modeToUse !== null &&
        (thinkingField?.type === 'enabled' ||
          thinkingParams.enable_thinking === true ||
          (typeof thinkingParams.reasoning_effort === 'string' &&
            thinkingParams.reasoning_effort !== 'none') ||
          /(reasoner|\br1\b|-r1|thinking|deepseek-flash|deepseek-v4|^o[134])/i.test(
            config.model
          ));
      const explicitBudget =
        typeof thinkingParams.thinking_budget === 'number'
          ? thinkingParams.thinking_budget
          : undefined;

      const body: Record<string, unknown> = {
        model: config.model.trim(),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        max_tokens: resolveMaxOutputTokens(
          taskKind,
          modeToUse ?? 'off',
          isThinkingOn,
          explicitBudget,
          {
            providerId: aiConfig.activeProvider,
            model: config.model,
            baseUrl: config.baseUrl,
          }
        ),
        ...(isThinkingOn ? {} : { temperature: 0.4 }),
        ...(withJsonFormat ? { response_format: { type: 'json_object' } } : {}),
        ...thinkingParams,
      };
      return resilientFetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey.trim()}`,
        },
        body: JSON.stringify(body),
        signal,
      });
    };

    let fallbackNote: string | undefined;
    let usedJsonFormat = true;
    let res = await postOpenAIDiagnosis(thinkingMode, usedJsonFormat);
    if (!res.ok) {
      const firstErr = await res.text().catch(() => '');
      const isFormatOnlyErr =
        res.status === 400 &&
        /response_format|json_object/i.test(firstErr) &&
        !/thinking|reasoning_effort|enable_thinking|thinking_budget/i.test(
          firstErr
        );
      if (isFormatOnlyErr && usedJsonFormat) {
        // Retry with the exact same user-selected thinkingMode, only dropping response_format
        usedJsonFormat = false;
        res = await postOpenAIDiagnosis(thinkingMode, false);
      } else if (isThinkingParamError(res.status, firstErr)) {
        const sentParams = buildOpenAIThinkingParams(
          aiConfig.activeProvider,
          config.model,
          thinkingMode
        );
        const sentThinking = sentParams.thinking as { type?: string } | undefined;
        const canRetryReasoningNone =
          sentThinking?.type === 'disabled' &&
          (aiConfig.activeProvider === 'deepseek' ||
            /(deepseek-flash|deepseek-v4)/i.test(config.model));
        if (canRetryReasoningNone) {
          res = await postOpenAIDiagnosis('off', usedJsonFormat, {
            reasoning_effort: 'none',
          });
          if (!res.ok) {
            const secondErr = await res.text().catch(() => '');
            if (isThinkingParamError(res.status, secondErr)) {
              fallbackNote = '所选模型不支持关闭参数，已按接口默认模式执行';
              res = await postOpenAIDiagnosis(null, false);
              usedJsonFormat = false;
            } else {
              throw new Error(mapHttpError(res.status, secondErr));
            }
          } else {
            fallbackNote = '已使用 reasoning_effort=none 兼容关闭思考';
          }
        } else if (thinkingMode === 'auto' || thinkingMode === 'off') {
          fallbackNote = '所选模型不支持部分兼容参数，已按接口默认模式执行';
          usedJsonFormat = false;
          res = await postOpenAIDiagnosis(null, false);
        } else {
          // Never silently downgrade an explicitly selected thinking tier
          throw new Error(mapHttpError(res.status, firstErr));
        }
      } else {
        throw new Error(mapHttpError(res.status, firstErr));
      }
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(mapHttpError(res.status, errText));
    }

    let data = await res.json();
    let extracted = extractOpenAIResponseContent(data);

    const parseOpenAIResult = () =>
      parseAndValidateDiagnosis(
        extracted.text,
        providerMeta.name,
        config.model.trim(),
        {
          scope,
          sourceSessionId: compressed.sessionId,
          sourceSessionIds,
          thinkingMode,
          thoughtTokens: extracted.thoughtTokens,
          promptTokens: extracted.promptTokens,
          completionTokens: extracted.completionTokens,
          totalTokens: extracted.totalTokens,
          resolvedModel: extracted.resolvedModel,
          latencyMs: Math.round(performance.now() - start),
          fallbackNote,
          sourceSessionCount,
          sourceTotalQuestions,
          sourceLastSessionAt,
          calibration: {
            tagExpectedMs: TAG_EXPECTED_MS,
            currentAvgMs: compressed.overallAvgMs,
          },
        }
      );

    try {
      if (!extracted.text) {
        throw new Error(
          extracted.hasReasoningOnly || extracted.finishReason === 'length'
            ? '模型推理占用了全部输出额度而未输出诊断正文，请重试或检查模型上限'
            : '模型返回格式异常，缺少有效诊断正文'
        );
      }
      return parseOpenAIResult();
    } catch (firstParseErr) {
      // Retry once without response_format while STRICTLY keeping the user's selected thinkingMode
      if (
        usedJsonFormat &&
        !extracted.hasReasoningOnly &&
        extracted.finishReason !== 'length'
      ) {
        usedJsonFormat = false;
        const retryRes = await postOpenAIDiagnosis(thinkingMode, false);
        if (retryRes.ok) {
          data = await retryRes.json();
          extracted = extractOpenAIResponseContent(data);
          if (extracted.text) {
            return parseOpenAIResult();
          }
        }
      }
      throw firstParseErr;
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      const sec = Math.round(diagTimeoutMs / 1000);
      throw new Error(
        useGeminiNative
          ? `AI 诊断超时 (${sec}s)：请检查 Karing VPN 节点（建议美/日/新）与 TUN 分流规则后重试`
          : `AI 诊断超时 (${sec}s)，请检查网络状态后重试`
      );
    }
    if (
      err instanceof TypeError ||
      (err instanceof Error &&
        /Failed to fetch|NetworkError|Load failed|原生回退失败/i.test(err.message))
    ) {
      throw new Error(formatNetworkError(err, 'diagnosis', useGeminiNative));
    }
    throw err;
  } finally {
    cleanup();
  }
}

interface CallModelTextOptions {
  aiConfig: AIConfig;
  systemPrompt: string;
  userMessages: Array<{ role: 'user' | 'assistant'; content: string }>;
  jsonMode?: boolean;
  timeoutMs?: number;
  task?: AITaskKind;
  thinkingOverride?: ThinkingMode;
}

interface CallModelTextResult {
  text: string;
  resolvedModel?: string;
  providerName: string;
  model: string;
  latencyMs: number;
  effectiveThinking: ThinkingMode;
  thoughtTokens?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

async function callAIModelText(
  opts: CallModelTextOptions
): Promise<CallModelTextResult> {
  const {
    aiConfig,
    systemPrompt,
    userMessages,
    jsonMode = false,
    timeoutMs = 60000,
    task = 'lesson',
    thinkingOverride,
  } = opts;
  const providerId = aiConfig.activeProvider;
  const config = aiConfig.providers[providerId];
  const meta = getProviderMeta(providerId);
  const apiKey = config?.apiKey?.trim() ?? '';
  const baseUrl = config?.baseUrl?.trim() || meta.defaultBaseUrl;
  const model = config?.model?.trim() ?? '';

  if (!apiKey) {
    throw new Error(`请先在设置中填写 ${meta.shortName} 的 API Key`);
  }
  if (!baseUrl) {
    throw new Error(`请先填写 ${meta.shortName} 的 Base URL`);
  }
  if (!model) {
    throw new Error(`请先填写或抓取 ${meta.shortName} 的模型名称`);
  }

  const useGeminiNative = isGeminiNativeProvider(providerId, baseUrl);
  const effectiveThinking =
    thinkingOverride ??
    resolveTaskThinkingMode(
      providerId,
      model,
      config?.thinkingMode,
      baseUrl,
      task
    );

  const startedAt = Date.now();
  const effectiveTimeoutMs = resolveThinkingTimeoutMs(effectiveThinking, timeoutMs);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), effectiveTimeoutMs);

  const runOnce = async (
    thinkingModeToUse: ThinkingMode | null,
    allowJsonFormat: boolean,
    overrideThinkingParams?: Record<string, unknown>
  ): Promise<CallModelTextResult> => {
    if (useGeminiNative) {
      const modelId = normalizeGeminiModelId(model);
      const url = buildGeminiGenerateUrl(baseUrl, modelId);
      const isGemma = /^gemma-/i.test(modelId);
      const isGemini3Plus = /^gemini-([3-9]|helium)/i.test(modelId);
      const effectiveModeForBudget = thinkingModeToUse ?? 'off';
      const thinkingConfig =
        thinkingModeToUse !== null
          ? buildGeminiThinkingConfig(modelId, thinkingModeToUse)
          : undefined;
      const isGeminiThinkingOn =
        (Boolean(thinkingConfig) && thinkingConfig?.thinkingBudget !== 0) ||
        (effectiveModeForBudget === 'auto' &&
          !/^(gemini-1\.|gemini-2\.0(?!.*thinking)|gemma-[123]\b)/.test(
            modelId.toLowerCase()
          ));

      const generationConfig: Record<string, unknown> = {
        maxOutputTokens: resolveMaxOutputTokens(
          task,
          effectiveModeForBudget,
          isGeminiThinkingOn,
          thinkingConfig?.thinkingBudget,
          {
            providerId,
            model: modelId,
            baseUrl,
          }
        ),
      };
      if (!isGemini3Plus) {
        generationConfig.temperature = jsonMode ? 0.3 : 0.45;
      }
      if (!isGemma && allowJsonFormat && jsonMode) {
        generationConfig.responseMimeType = 'application/json';
      }
      if (thinkingConfig) {
        generationConfig.thinkingConfig = thinkingConfig;
      }

      const contents = userMessages.map((msg, idx) => ({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [
          {
            text:
              isGemma && idx === 0 && msg.role === 'user'
                ? `${systemPrompt}\n\n${msg.content}`
                : msg.content,
          },
        ],
      }));

      const body: Record<string, unknown> = isGemma
        ? { contents, generationConfig }
        : {
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig,
          };

      const res = await resilientFetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const rawText = await res.text();
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
          const parsed = JSON.parse(rawText) as { error?: { message?: string } };
          if (parsed?.error?.message) msg = parsed.error.message;
        } catch {
          if (rawText.trim()) msg = rawText.trim().slice(0, 220);
        }
        const err = new Error(msg) as Error & {
          status?: number;
          rawBody?: string;
        };
        err.status = res.status;
        err.rawBody = rawText;
        throw err;
      }

      const data = JSON.parse(rawText) as unknown;
      const extracted = extractGeminiResponseContent(data);
      if (!extracted.text) {
        const emptyErr = new Error(
          extracted.finishReason === 'MAX_TOKENS'
            ? '模型输出被思考 Token 占满，请重试或检查模型上限'
            : '模型返回为空，请检查模型名称或稍后重试'
        ) as Error & { retryableEmpty?: boolean };
        emptyErr.retryableEmpty = false;
        throw emptyErr;
      }
      return {
        text: extracted.text,
        resolvedModel: extracted.resolvedModel,
        providerName: meta.name,
        model: modelId,
        latencyMs: Math.max(1, Date.now() - startedAt),
        effectiveThinking: thinkingModeToUse ?? 'auto',
        thoughtTokens: extracted.thoughtTokens,
        promptTokens: extracted.promptTokens,
        completionTokens: extracted.completionTokens,
        totalTokens: extracted.totalTokens,
      };
    }

    const url = buildEndpointUrl(baseUrl);
    const thinkingParams = overrideThinkingParams
      ? overrideThinkingParams
      : thinkingModeToUse !== null
        ? buildOpenAIThinkingParams(providerId, model, thinkingModeToUse)
        : {};
    const thinkingField = thinkingParams.thinking as
      | { type?: string }
      | undefined;
    const isThinkingOffExplicit =
      overrideThinkingParams?.reasoning_effort === 'none' ||
      thinkingField?.type === 'disabled' ||
      thinkingParams.enable_thinking === false ||
      thinkingParams.reasoning_effort === 'none' ||
      thinkingModeToUse === 'off';
    const isThinkingOn =
      !isThinkingOffExplicit &&
      thinkingModeToUse !== null &&
      (thinkingField?.type === 'enabled' ||
        thinkingParams.enable_thinking === true ||
        (typeof thinkingParams.reasoning_effort === 'string' &&
          thinkingParams.reasoning_effort !== 'none') ||
        /(reasoner|\br1\b|-r1|thinking|deepseek-flash|deepseek-v4|^o[134])/i.test(
          model
        ));
    const explicitBudget =
      typeof thinkingParams.thinking_budget === 'number'
        ? thinkingParams.thinking_budget
        : undefined;

    const body: Record<string, unknown> = {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        ...userMessages.map((msg) => ({
          role: msg.role,
          content: msg.content,
        })),
      ],
      max_tokens: resolveMaxOutputTokens(
        task,
        thinkingModeToUse ?? 'off',
        isThinkingOn,
        explicitBudget,
        {
          providerId,
          model,
          baseUrl,
        }
      ),
      ...(isThinkingOn ? {} : { temperature: jsonMode ? 0.3 : 0.45 }),
      ...(allowJsonFormat && jsonMode
        ? { response_format: { type: 'json_object' } }
        : {}),
      ...thinkingParams,
    };

    const res = await resilientFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const rawText = await res.text();
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(rawText) as { error?: { message?: string } };
        if (parsed?.error?.message) msg = parsed.error.message;
      } catch {
        if (rawText.trim()) msg = rawText.trim().slice(0, 220);
      }
      const err = new Error(msg) as Error & {
        status?: number;
        rawBody?: string;
      };
      err.status = res.status;
      err.rawBody = rawText;
      throw err;
    }

    const data = JSON.parse(rawText) as unknown;
    const extracted = extractOpenAIResponseContent(data);
    if (!extracted.text) {
      const emptyErr = new Error(
        extracted.hasReasoningOnly || extracted.finishReason === 'length'
          ? '推理过程占满了输出额度，请重试或检查模型上限'
          : '模型未返回有效内容，请重试'
      ) as Error & { retryableEmpty?: boolean };
      emptyErr.retryableEmpty = false;
      throw emptyErr;
    }

    return {
      text: extracted.text,
      resolvedModel: extracted.resolvedModel,
      providerName: meta.name,
      model,
      latencyMs: Math.max(1, Date.now() - startedAt),
      effectiveThinking: thinkingModeToUse ?? 'auto',
      thoughtTokens: extracted.thoughtTokens,
      promptTokens: extracted.promptTokens,
      completionTokens: extracted.completionTokens,
      totalTokens: extracted.totalTokens,
    };
  };

  try {
    try {
      return await runOnce(effectiveThinking, true);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message : '';
      const rawBody = (err as { rawBody?: string })?.rawBody ?? '';
      const combinedErr = `${msg} ${rawBody}`;
      const isFormatOnlyIssue =
        status === 400 &&
        /response_format|responseMimeType|response_mime_type|json_object/i.test(
          combinedErr
        ) &&
        !/thinking|reasoning_effort|enable_thinking|thinking_budget|thinkingLevel/i.test(
          combinedErr
        );
      if (isFormatOnlyIssue && jsonMode) {
        return await runOnce(effectiveThinking, false);
      }
      const isParamIssue =
        status === 400 &&
        /thinking|reasoning_effort|enable_thinking|budget|level|response_format|responseMimeType|systemInstruction|unsupported|invalid/i.test(
          combinedErr
        );
      if (isParamIssue) {
        const sentParams = buildOpenAIThinkingParams(
          providerId,
          model,
          effectiveThinking
        );
        const sentThinking = sentParams.thinking as
          | { type?: string }
          | undefined;
        const canRetryReasoningNone =
          !useGeminiNative &&
          sentThinking?.type === 'disabled' &&
          (providerId === 'deepseek' ||
            /(deepseek-flash|deepseek-v4)/i.test(model));
        if (canRetryReasoningNone) {
          try {
            return await runOnce('off', true, { reasoning_effort: 'none' });
          } catch {
            return await runOnce(null, false);
          }
        }
        if (effectiveThinking === 'auto' || effectiveThinking === 'off') {
          return await runOnce(null, false);
        }
      }
      throw err;
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('AI 响应超时，请检查网络或代理通道后重试');
    }
    if (
      err instanceof TypeError ||
      (err instanceof Error &&
        /Failed to fetch|NetworkError|timed out|socket|connect|ECONNREFUSED|ECONNRESET|SSL/i.test(
          err.message
        ))
    ) {
      throw new Error(formatNetworkError(err, 'diagnosis', useGeminiNative));
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Request an AI-powered personalized mental math technique lesson tailored to the user's
 * mistakes and per-keystroke input path habits for a target tag (or weakest area).
 */
export async function requestAITechniqueLesson(
  aiConfig: AIConfig,
  tag: TagId | 'general',
  sessions: SessionRecord[],
  currentPlan: AIStagePlan,
  customQuestion?: string
): Promise<AITechniqueLesson> {
  const tagInfo = tag !== 'general' ? TAG_CATALOG[tag] : null;
  const staticGuide = tag !== 'general' ? getTechniqueGuide(tag) : null;
  const compressed = buildCompressedDiagnosisPayload(
    sessions,
    currentPlan,
    'single'
  );
  const tagStats = computeTagStats(flattenAttempts(sessions.slice(-8)));
  const targetStat =
    tag !== 'general' ? tagStats.find((t) => t.tag === tag) : undefined;

  const sortedCandidates = sessions
    .flatMap((s) => s.records)
    .filter((r) =>
      tag === 'general' ? !r.isCorrect || r.selfCorrected : r.primaryTag === tag
    )
    .sort((a, b) => {
      const scoreA =
        (!a.isCorrect ? 4 : 0) + (a.selfCorrected ? 2 : 0) + a.durationMs / 4000;
      const scoreB =
        (!b.isCorrect ? 4 : 0) + (b.selfCorrected ? 2 : 0) + b.durationMs / 4000;
      return scoreB - scoreA;
    });
  const seenExpr = new Set<string>();
  const compactExamples: string[] = [];
  for (const r of sortedCandidates) {
    if (seenExpr.has(r.expression)) continue;
    seenExpr.add(r.expression);
    compactExamples.push(formatCompactAttemptRecord(r));
    if (compactExamples.length >= 8) break;
  }

  const systemPrompt = `你是 Numa 速算教练。结合做题统计与压缩记录("tag|expr|ok|in|ms|fk首键|bk退格|ep错因|path轨迹")及习惯 hb(st,fk,tp,br,sc)，总结直击痛点的速算课。

严格只输出合法 json（禁止代码块、多余文字、未转义换行和 LaTeX 反斜杠，直接用 × ÷ + -）：
{
  "title": "8~18字课程标题",
  "core_method": "35~95字核心速算口诀与一步到位拆解法则",
  "why_it_happens": "45~120字习惯归因（结合首键耗时 fk、退格轨迹解释卡点）",
  "walkthrough": [{ "expression": "优先取自真实错慢题", "steps": ["步骤1", "步骤2"], "answer": "答案" }],
  "micro_drills": [
    { "expression": "举一反三微练习1", "steps": ["简短提示"], "answer": "答案" },
    { "expression": "举一反三微练习2", "steps": ["简短提示"], "answer": "答案" }
  ]
}`;

  const compressedObj = compressed.payload as Record<string, unknown>;
  const userPayload = {
    tag,
    label: tagInfo?.label ?? '综合薄弱项',
    lv: tagInfo?.level ?? 'ALL',
    ...(targetStat
      ? {
          st: {
            n: targetStat.total,
            a: Number(targetStat.accuracy.toFixed(2)),
            ms: targetStat.avgMs,
            sr: targetStat.speedRatio,
            h: Number(targetStat.hesitationRate.toFixed(2)),
          },
        }
      : {
          weak: tagStats
            .slice(0, 3)
            .map(
              (t) => `${t.tag}:${Math.round(t.accuracy * 100)}%,${t.speedRatio}x`
            ),
        }),
    guide: staticGuide
      ? `${staticGuide.name}|${staticGuide.mnemonic}|${staticGuide.pitfall}`
      : null,
    q: customQuestion?.trim() || null,
    hb: compressedObj.hb ?? null,
    ex: compactExamples,
  };

  const userContent = `请生成专项心算技巧与习惯纠正课程 json：\n${JSON.stringify(
    userPayload
  )}`;

  const result = await callAIModelText({
    aiConfig,
    systemPrompt,
    userMessages: [{ role: 'user', content: userContent }],
    jsonMode: true,
    timeoutMs: 65000,
    task: 'lesson',
  });

  try {
    return parseAndValidateTechniqueLesson(
      result.text,
      tag,
      result.providerName,
      result.model,
      {
        resolvedModel: result.resolvedModel,
        latencyMs: result.latencyMs,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        totalTokens: result.totalTokens,
      }
    );
  } catch {
    // Retry once without jsonMode while strictly preserving the user's selected thinking mode
    const retryResult = await callAIModelText({
      aiConfig,
      systemPrompt,
      userMessages: [{ role: 'user', content: userContent }],
      jsonMode: false,
      timeoutMs: 65000,
      task: 'lesson',
      thinkingOverride: result.effectiveThinking,
    });
    return parseAndValidateTechniqueLesson(
      retryResult.text,
      tag,
      retryResult.providerName,
      retryResult.model,
      {
        resolvedModel: retryResult.resolvedModel,
        latencyMs: result.latencyMs + retryResult.latencyMs,
        promptTokens: retryResult.promptTokens ?? result.promptTokens,
        completionTokens:
          retryResult.completionTokens ?? result.completionTokens,
        totalTokens: retryResult.totalTokens ?? result.totalTokens,
      }
    );
  }
}

/**
 * Request AI-curated top focus tags for the CoachPanel topic selector based on
 * local diagnostic baselines, error patterns, and latest diagnosis context.
 */
export async function requestAICoachRecommendations(
  aiConfig: AIConfig,
  sessions: SessionRecord[],
  currentPlan: AIStagePlan,
  latestDiagnosis?: AIDiagnosisResult | null
): Promise<CoachRecommendationState> {
  if (sessions.length === 0) {
    throw new Error('暂无做题记录，请先完成至少 1 组练习后再由 AI 推荐题型');
  }

  const baseline = computeDiagnosticBaseline(sessions, currentPlan);
  const tagStats = computeTagStats(flattenAttempts(sessions.slice(-15)));
  const tagReference = buildCompactTagCatalog();

  const systemPrompt = `你是 Numa 选题调度官。根据分层基线 lv、前置瓶颈 bn 与单题指标 tg，推荐最优先攻克的 3 个互不重复合法 tag。

【合法 tag 清单】
${tagReference}

严格只输出合法 json（禁止代码块）：
{
  "summary": "18~50字总评：最先补哪个瓶颈及排序依据",
  "recommendations": [
    { "tag": "sub_100_borrow", "priority": "high", "reason": "12~35字推荐理由" },
    { "tag": "dec_mul_int", "priority": "medium", "reason": "12~35字推荐理由" },
    { "tag": "dec_div_exact", "priority": "consolidate", "reason": "12~35字巩固或进阶理由" }
  ]
}`;

  const userPayload = {
    stg: currentPlan.stage_name,
    diag: latestDiagnosis?.diagnosis_summary?.slice(0, 120) ?? null,
    lv: baseline.levelMastery
      .filter((l) => l.total > 0)
      .map(
        (l) =>
          `${l.level}:${l.status[0].toUpperCase()}(${l.accuracyPct}%,${l.avgSpeedRatio}x)`
      ),
    bn: baseline.prerequisiteBottlenecks
      .slice(0, 3)
      .map((b) => `${b.prereqTag}->${b.targetTag}`),
    zpd: {
      fl: baseline.zpdFrontier.focusLevel,
      sl: baseline.zpdFrontier.stretchLevel,
      adv: baseline.zpdFrontier.readyForAdvance,
    },
    cand: baseline.candidateFocusTags
      .slice(0, 3)
      .map((c) => `${c.tag}:${c.priority}`),
    tg: tagStats
      .slice(0, 6)
      .map(
        (t) =>
          `${t.tag}|${t.level}|${Math.round(t.accuracy * 100)}%|${t.speedRatio}x|m${t.masteryScore}|h${Math.round(t.hesitationRate * 100)}%|${t.trend[0]}`
      ),
  };

  const userContent = `生成 3 个最优先攻克题型推荐 json：\n${JSON.stringify(
    userPayload
  )}`;

  const parseRecResult = (res: CallModelTextResult): CoachRecommendationState => {
    const parsed = extractJsonFromModelOutput(res.text) as Record<
      string,
      unknown
    >;
    const items = parseRecommendedFocusTags(
      parsed.recommendations ??
        parsed.items ??
        parsed.recommended_focus_tags ??
        parsed.recommendedFocusTags,
      'ai_coach'
    );
    if (items.length === 0) {
      throw new Error('AI 未返回有效的推荐题型标签，请重试');
    }
    const summary =
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : undefined;
    return {
      updatedAt: Date.now(),
      providerName: res.providerName,
      model: res.model,
      ...(res.resolvedModel ? { resolvedModel: res.resolvedModel } : {}),
      ...(summary ? { summary } : {}),
      items: items.slice(0, 3),
    };
  };

  const result = await callAIModelText({
    aiConfig,
    systemPrompt,
    userMessages: [{ role: 'user', content: userContent }],
    jsonMode: true,
    timeoutMs: 35000,
    task: 'recommend',
  });

  try {
    return parseRecResult(result);
  } catch {
    // Retry once without jsonMode while strictly preserving the user's selected thinking mode
    const retry = await callAIModelText({
      aiConfig,
      systemPrompt,
      userMessages: [{ role: 'user', content: userContent }],
      jsonMode: false,
      timeoutMs: 45000,
      task: 'recommend',
      thinkingOverride: result.effectiveThinking,
    });
    return parseRecResult(retry);
  }
}

/**
 * Multi-turn follow-up Q&A inside a saved AI Technique Coach lesson.
 */
export async function requestAICoachReply(
  aiConfig: AIConfig,
  lesson: AITechniqueLesson,
  history: CoachMessage[],
  userQuestion: string
): Promise<string> {
  const question = userQuestion.trim();
  if (!question) {
    throw new Error('请输入你想追问的问题');
  }

  const walkthroughSummary = lesson.walkthrough
    .slice(0, 2)
    .map((w) => `${w.expression}=${w.answer}(${w.steps.slice(0, 2).join('->')})`)
    .join('; ');

  const systemPrompt = `你是 Numa 速算与输入习惯教练。当前辅导课程：
- 主题：${lesson.title} (${lesson.tag})
- 口诀：${lesson.core_method.slice(0, 160)}
- 成因：${lesson.why_it_happens.slice(0, 120)}
- 例题：${walkthroughSummary || '暂无'}

用简洁中文回答追问（220字内），多给数字拆分例子和按键节奏建议。`;

  const recentHistory = history.slice(-6).map((m) => ({
    role: m.role,
    content: m.content.slice(0, 320),
  }));

  const result = await callAIModelText({
    aiConfig,
    systemPrompt,
    userMessages: [
      ...recentHistory,
      { role: 'user', content: question },
    ],
    jsonMode: false,
    timeoutMs: 50000,
    task: 'chat',
  });

  return result.text;
}

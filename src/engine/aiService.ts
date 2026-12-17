import type {
  AIConfig,
  AIDiagnosisResult,
  AIStagePlan,
  AITechniqueLesson,
  CoachMessage,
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
  buildDiagnosisPayload,
  classifyErrorPattern,
  computeTagStats,
  ERROR_PATTERN_LABELS,
  flattenAttempts,
  formatInputPathTrace,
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
    hint: '高性价比中文推理模型（deepseek-flash / deepseek-v4-pro），支持关闭 / 低 / 高 / 极致 (max) 思考额度',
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
    if (/^gemini-3/.test(m)) {
      if (m.includes('pro')) {
        return pickThinkingOptions(['auto', 'low', 'medium', 'high']);
      }
      return pickThinkingOptions(['auto', 'minimal', 'low', 'medium', 'high']);
    }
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

  if (providerId === 'deepseek') {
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

  // Gemini 3 series uses thinkingLevel (Pro min LOW; Flash allows MINIMAL)
  if (/^gemini-3/.test(m)) {
    if (mode === 'off' || mode === 'minimal') {
      return { thinkingLevel: m.includes('pro') ? 'LOW' : 'MINIMAL' };
    }
    if (mode === 'low') return { thinkingLevel: 'LOW' };
    if (mode === 'medium') return { thinkingLevel: 'MEDIUM' };
    return { thinkingLevel: 'HIGH' };
  }

  // Gemini 4+ uses thinkingLevel ONLY (never thinkingBudget, never MINIMAL)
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
  if (mode === 'auto') return {};

  const m = model.trim().toLowerCase();

  if (providerId === 'deepseek') {
    if (mode === 'off') return { thinking: { type: 'disabled' } };
    if (mode === 'minimal' || mode === 'low') {
      return { thinking: { type: 'enabled' }, reasoning_effort: 'low' };
    }
    if (mode === 'medium' || mode === 'high') {
      return { thinking: { type: 'enabled' }, reasoning_effort: 'high' };
    }
    return { thinking: { type: 'enabled' }, reasoning_effort: 'max' };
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
      return {
        badge: `level=${tc.thinkingLevel}`,
        hint: `原生思考等级 ${tc.thinkingLevel}，平衡延迟与规划准确度。`,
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
    if (providerId === 'deepseek') {
      return {
        badge: `thinking:${tType}${effort}`,
        hint: 'DeepSeek 适配关闭 / 低 (low) / 高 (high) / 极致 (max) 档位；若旧端点返回 400 将自动回退。',
      };
    }
    return {
      badge: `thinking:${tType}${effort}`,
      hint: '按厂商兼容参数调节思考开关，若当前模型报错 400 会自动回退。',
    };
  }

  const effort = String(params.reasoning_effort ?? effectiveMode);
  return {
    badge: `effort=${effort}`,
    hint: '通过 reasoning_effort 传递推理深度，不兼容时自动回退默认请求。',
  };
}

/**
 * Strip reasoning-model thinking blocks (e.g., deepseek-reasoner <think>...</think>)
 * and redundant markdown fence markers before JSON extraction.
 */
export function stripThinkingTags(rawText: string): string {
  let cleaned = rawText.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '');
  if (/<think\b[^>]*>/i.test(cleaned) && !/<\/think>/i.test(cleaned)) {
    const braceIdx = cleaned.indexOf('{');
    if (braceIdx !== -1) {
      cleaned = cleaned.slice(braceIdx);
    } else {
      cleaned = cleaned.replace(/<think\b[^>]*>[\s\S]*/gi, '');
    }
  }
  return cleaned.trim();
}

/**
 * Resiliently extract JSON from raw LLM text.
 * Supports reasoning <think> tags, markdown ```json fences, stray backticks, and prose wrappers.
 */
export function extractJsonFromModelOutput(rawText: string): unknown {
  const cleaned = stripThinkingTags(rawText);
  if (!cleaned) {
    throw new Error('模型未返回有效诊断内容（可能仅输出了思考过程），请点击一键重试');
  }

  // 1. Try direct JSON.parse
  try {
    return JSON.parse(cleaned);
  } catch {
    // continue
  }

  // 2. Try all fenced ```json ... ``` or ``` ... ``` blocks (prefer the last valid JSON block)
  const fenceRegex = /```(?:json|JSON)?\s*([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  const fenceCandidates: string[] = [];
  while ((match = fenceRegex.exec(cleaned)) !== null) {
    if (match[1]) fenceCandidates.push(match[1].trim());
  }
  for (let i = fenceCandidates.length - 1; i >= 0; i -= 1) {
    try {
      return JSON.parse(fenceCandidates[i]);
    } catch {
      // continue
    }
  }

  // 3. Strip stray backtick fences and try outermost balanced curly braces { ... }
  const noFences = cleaned.replace(/```(?:json|JSON)?/g, '').trim();
  const firstBrace = noFences.indexOf('{');
  const lastBrace = noFences.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const candidate = noFences.slice(firstBrace, lastBrace + 1);
    try {
      return JSON.parse(candidate);
    } catch {
      // fall through
    }
  }

  throw new Error('AI 返回的内容格式解析失败，请点击「一键重试」或切换更稳定的模型');
}

/**
 * Validate and normalize AI diagnosis response into strict app types.
 */
export function parseAndValidateDiagnosis(
  rawText: string,
  providerName: string,
  model: string,
  extras?: {
    thinkingMode?: ThinkingMode;
    thoughtTokens?: number;
    resolvedModel?: string;
    latencyMs?: number;
    fallbackNote?: string;
    sourceSessionCount?: number;
    sourceTotalQuestions?: number;
    sourceLastSessionAt?: number;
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

  const rawAvgMs = Number(nextStageRaw.target_avg_ms);
  const targetAvgMs =
    Number.isFinite(rawAvgMs) && rawAvgMs >= 800 && rawAvgMs <= 20000
      ? Math.round(rawAvgMs)
      : 3200;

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
    diagnosis_summary: summary,
    ...(habitAnalysis ? { habit_analysis: habitAnalysis } : {}),
    ...(multiSessionReview
      ? { multi_session_review: multiSessionReview }
      : {}),
    tips,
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
  };
}

function parseTechniqueExampleList(val: unknown): TechniqueExample[] {
  if (!Array.isArray(val)) return [];
  const items: TechniqueExample[] = [];
  for (const raw of val) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const expression =
      typeof obj.expression === 'string' ? obj.expression.trim() : '';
    const answer =
      typeof obj.answer === 'string' || typeof obj.answer === 'number'
        ? String(obj.answer).trim()
        : '';
    const rawSteps = Array.isArray(obj.steps)
      ? obj.steps
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim())
      : typeof obj.steps === 'string' && obj.steps.trim()
        ? [obj.steps.trim()]
        : [];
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
  }
): AITechniqueLesson {
  const parsed = extractJsonFromModelOutput(rawText) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('技巧课程 JSON 根节点必须为对象');
  }

  const coreMethod =
    typeof parsed.core_method === 'string' && parsed.core_method.trim().length > 0
      ? parsed.core_method.trim()
      : '';
  if (!coreMethod) {
    throw new Error('技巧教学内容缺少 core_method 核心口诀');
  }

  const defaultTitle =
    tag !== 'general' && tag in TAG_CATALOG
      ? `${TAG_CATALOG[tag].label}专项速算课`
      : '个性化心算技巧课';

  const title =
    typeof parsed.title === 'string' && parsed.title.trim().length > 0
      ? parsed.title.trim()
      : defaultTitle;

  const whyItHappens =
    typeof parsed.why_it_happens === 'string' &&
    parsed.why_it_happens.trim().length > 0
      ? parsed.why_it_happens.trim()
      : '结合近期按键犹豫与高频卡顿，建议先锁定高位整十范围再补尾差。';

  const walkthrough = parseTechniqueExampleList(parsed.walkthrough);
  const microDrills = parseTechniqueExampleList(parsed.micro_drills);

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
    core_method: coreMethod,
    why_it_happens: whyItHappens,
    walkthrough,
    micro_drills: microDrills,
    chat: [],
  };
}

/**
 * Extract final visible text (ignoring `thought: true` parts), resolved model, and thought tokens from Gemini `generateContent` response.
 */
export function extractGeminiResponseContent(data: unknown): {
  text: string;
  thoughtTokens?: number;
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
    finishReason,
    resolvedModel,
  };
}

/**
 * Extract visible text, resolved model, reasoning token count, and finish reason from OpenAI Chat Completions response.
 */
export function extractOpenAIResponseContent(data: unknown): {
  text: string;
  thoughtTokens?: number;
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
    if (lower.startsWith('gemini-4')) score += 500;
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
    else if (lower.includes('hydrogen')) score += 29;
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
      /^(gemini-(2\.5|[3-9])|gemma-4)|thinking/i.test(id);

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
  return /thinking|reasoning|thinkingConfig|thinking_budget|thinkingBudget|thinkingLevel|enable_thinking|responseMimeType|response_mime_type|systemInstruction|unknown.*field|unsupported.*parameter|invalid.*argument|extra_body/i.test(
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
        readTimeout: 90000,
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
      readTimeout: 90000,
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
  const thinkingMode = resolveEffectiveThinkingMode(
    providerId,
    config.model,
    config.thinkingMode,
    config.baseUrl
  );
  const start = performance.now();
  const { signal, cleanup } = mergeAbortSignals(25000);

  try {
    if (useGeminiNative) {
      const modelId = normalizeGeminiModelId(config.model);
      const endpoint = buildGeminiGenerateUrl(config.baseUrl, modelId);
      const thinkingConfig = buildGeminiThinkingConfig(modelId, thinkingMode);

      const postGemini = async (withThinking: boolean) => {
        const body: Record<string, unknown> = {
          contents: [{ role: 'user', parts: [{ text: 'Reply with OK.' }] }],
        };
        if (withThinking && thinkingConfig) {
          body.generationConfig = { thinkingConfig };
        }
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
        if (isThinkingParamError(res.status, firstErr)) {
          fallbackNote = '所选模型不支持当前思考参数，已自动回退默认模式';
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
              ? '模型思考耗尽了输出上限，请调低思考深度后重试'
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

    const postOpenAI = async (withThinking: boolean) => {
      const body: Record<string, unknown> = {
        model: config.model.trim(),
        messages: [{ role: 'user', content: 'Reply with OK.' }],
        ...(withThinking ? thinkingParams : {}),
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
    let res = await postOpenAI(true);
    if (!res.ok && Object.keys(thinkingParams).length > 0) {
      const firstErr = await res.text().catch(() => '');
      if (isThinkingParamError(res.status, firstErr)) {
        fallbackNote = '所选模型不支持当前思考参数，已自动回退默认模式';
        res = await postOpenAI(false);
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

export function buildDiagnosisSystemPrompt(): string {
  const tagReference = ALL_TAG_IDS.map(
    (id) =>
      `- "${id}": ${TAG_CATALOG[id].level} ${TAG_CATALOG[id].label} (例: ${TAG_CATALOG[id].example})`
  ).join('\n');

  return `你是 Numa 口算速成教练。你的职责是分析用户的本地口算答题统计数据（正确率、单题毫秒耗时、典型错题），输出温暖鼓励、专业精准的薄弱点诊断、实用心算速算技巧，以及下一阶段本地规则出题器的权重配置 JSON。

【严禁事项】
- 不要直接出具体题目列表，本地引擎会根据你输出的 weights 自动毫秒级生成精确题目。
- 严格只输出一个合法 JSON 对象，不要包含额外闲聊。

【合法的题型标签清单 (weights[].tag 必须严格从此列表选取)】
${tagReference}

【输入字段说明（请充分结合分析）】
- input_habit_profile：包含首键反应耗时（思考时间）、输入用时、退格自纠率、改错但最终仍出错比例、冲动快错率、卡顿迟疑率及常见错误原因分布。
- multi_session_retrospective：包含跨轮次对比（早期 vs 近期正确率与速度变化）、中位/P90 稳定性比、末段疲劳度变化、整体风格判断（impulsive / hesitant / steady）与关键洞察。
- typical_mistakes[].inputPathTrace：记录用户完整按键轨迹（例如 "1 → 2 → ⌫ → 3 → ✓"），可用于判断用户最初卡在哪个数字、是否边想边删或小数点/借位犹豫。

【必须返回的 JSON 结构】
{
  "diagnosis_summary": "一段 90~180 字的温暖且一针见血的中文分析，明确指出当前优势、薄弱题型与最显著的做题习惯成因。",
  "habit_analysis": "一段 60~120 字的输入习惯深度拆解，明确解释用户为什么会错或为什么变慢（例如：首键很快但末尾频繁退格说明未算完就抢答，或 P90 过高说明特定进借位卡顿）。",
  "multi_session_review": "一段 60~120 字的跨轮次复盘总结，对比近期与早期表现的变化、稳定性与末段疲劳情况，给出下阶段节奏建议。",
  "tips": [
    "第 1 条针对当前弱项与按键习惯的实用心算/速算技巧（带具体算式拆解示例）",
    "第 2 条实用速算技巧",
    "第 3 条实用速算技巧（可选）"
  ],
  "next_stage": {
    "stage_name": "简洁有激励感的阶段名称（如：L2 借位减法提速攻坚）",
    "daily_questions": 30,
    "target_accuracy": 0.92,
    "target_avg_ms": 3000,
    "weights": [
      { "tag": "sub_100_borrow", "weight": 0.45 },
      { "tag": "add_100_carry", "weight": 0.35 },
      { "tag": "mul_table", "weight": 0.20 }
    ]
  }
}

要求：
1. weights 数组包含 2~5 个题型标签，聚焦最薄弱的 1~2 项（高权重）并搭配 1~2 项巩固或适度进阶题型。
2. weights 中所有 weight 之和必须严格等于 1。
3. target_accuracy 为 0.85~0.98 之间的小数；target_avg_ms 为合理目标毫秒数（如 1800~5500）；daily_questions 为 15~60 之间的整数。`;
}

export async function requestAIDiagnosis(
  aiConfig: AIConfig,
  sessions: SessionRecord[],
  currentPlan: AIStagePlan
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

  const payload = buildDiagnosisPayload(sessions, currentPlan);
  const systemPrompt = buildDiagnosisSystemPrompt();
  const userPrompt = `以下是我最近的口算训练数据，请为我生成薄弱点诊断、速算技巧与下一阶段出题权重 JSON：\n${JSON.stringify(
    payload,
    null,
    2
  )}`;

  const useGeminiNative = isGeminiNativeProvider(
    aiConfig.activeProvider,
    config.baseUrl
  );
  const thinkingMode = resolveEffectiveThinkingMode(
    aiConfig.activeProvider,
    config.model,
    config.thinkingMode,
    config.baseUrl
  );
  const start = performance.now();
  const sourceSessionCount = sessions.length;
  const sourceTotalQuestions = sessions.reduce(
    (sum, s) => sum + (s.totalQuestions || s.records.length || 0),
    0
  );
  const sourceLastSessionAt = sessions.reduce(
    (max, s) => Math.max(max, s.finishedAt || s.startedAt || 0),
    0
  );
  const { signal, cleanup } = mergeAbortSignals(90000);

  try {
    if (useGeminiNative) {
      const modelId = normalizeGeminiModelId(config.model);
      const endpoint = buildGeminiGenerateUrl(config.baseUrl, modelId);
      const isGemma = /^gemma-/i.test(modelId);
      const isGemini3Plus = /^gemini-[3-9]/i.test(modelId);
      const thinkingConfig = buildGeminiThinkingConfig(modelId, thinkingMode);

      const postGeminiDiagnosis = async (
        withThinking: boolean,
        withJsonMime: boolean
      ) => {
        const generationConfig: Record<string, unknown> = {};
        if (!isGemma && withJsonMime) {
          generationConfig.responseMimeType = 'application/json';
        }
        if (!isGemini3Plus) {
          generationConfig.temperature = 0.4;
        }
        if (withThinking && thinkingConfig) {
          generationConfig.thinkingConfig = thinkingConfig;
        }

        const body: Record<string, unknown> = isGemma
          ? {
              contents: [
                {
                  role: 'user',
                  parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }],
                },
              ],
              ...(Object.keys(generationConfig).length > 0
                ? { generationConfig }
                : {}),
            }
          : {
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
              ...(Object.keys(generationConfig).length > 0
                ? { generationConfig }
                : {}),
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
      let res = await postGeminiDiagnosis(true, true);
      if (!res.ok) {
        const firstErr = await res.text().catch(() => '');
        if (isThinkingParamError(res.status, firstErr)) {
          const dropMime = /responseMimeType|response_mime_type|json/i.test(
            firstErr
          );
          fallbackNote = '所选模型不支持当前思考参数，已自动回退默认模式';
          res = await postGeminiDiagnosis(false, !dropMime);
        } else {
          throw new Error(mapHttpError(res.status, firstErr));
        }
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(mapHttpError(res.status, errText));
      }

      const data = await res.json();
      const extracted = extractGeminiResponseContent(data);
      if (!extracted.text) {
        if (extracted.finishReason === 'MAX_TOKENS') {
          throw new Error(
            '思考过程消耗了全部输出额度，请将思考深度调低（如设为「低」或「默认」）后重试'
          );
        }
        throw new Error('Gemini 未返回有效诊断内容，请点击一键重试');
      }

      const latencyMs = Math.round(performance.now() - start);
      return parseAndValidateDiagnosis(
        extracted.text,
        providerMeta.name,
        modelId,
        {
          thinkingMode,
          thoughtTokens: extracted.thoughtTokens,
          resolvedModel: extracted.resolvedModel,
          latencyMs,
          fallbackNote,
          sourceSessionCount,
          sourceTotalQuestions,
          sourceLastSessionAt,
        }
      );
    }

    // OpenAI-compatible path
    const endpoint = buildEndpointUrl(config.baseUrl);
    const thinkingParams = buildOpenAIThinkingParams(
      aiConfig.activeProvider,
      config.model,
      thinkingMode
    );
    const isThinkingActive =
      thinkingMode === 'minimal' ||
      thinkingMode === 'low' ||
      thinkingMode === 'medium' ||
      thinkingMode === 'high' ||
      thinkingMode === 'max' ||
      /(reasoner|\br1\b|-r1|thinking|deepseek-flash|deepseek-v4|^o[134])/i.test(
        config.model
      );

    const postOpenAIDiagnosis = async (withThinking: boolean) => {
      const body: Record<string, unknown> = {
        model: config.model.trim(),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        ...(isThinkingActive ? {} : { temperature: 0.4 }),
        ...(withThinking ? thinkingParams : {}),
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
    let res = await postOpenAIDiagnosis(true);
    if (!res.ok && Object.keys(thinkingParams).length > 0) {
      const firstErr = await res.text().catch(() => '');
      if (isThinkingParamError(res.status, firstErr)) {
        fallbackNote = '所选模型不支持当前思考参数，已自动回退默认模式';
        res = await postOpenAIDiagnosis(false);
      } else {
        throw new Error(mapHttpError(res.status, firstErr));
      }
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(mapHttpError(res.status, errText));
    }

    const data = await res.json();
    const extracted = extractOpenAIResponseContent(data);
    if (!extracted.text) {
      if (extracted.hasReasoningOnly) {
        throw new Error(
          '模型仅输出了思考过程而未生成诊断 JSON，请将思考深度调低后重试'
        );
      }
      throw new Error('模型返回格式异常，缺少有效诊断正文');
    }

    const latencyMs = Math.round(performance.now() - start);
    return parseAndValidateDiagnosis(
      extracted.text,
      providerMeta.name,
      config.model.trim(),
      {
        thinkingMode,
        thoughtTokens: extracted.thoughtTokens,
        resolvedModel: extracted.resolvedModel,
        latencyMs,
        fallbackNote,
        sourceSessionCount,
        sourceTotalQuestions,
        sourceLastSessionAt,
      }
    );
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        useGeminiNative
          ? 'AI 诊断超时 (90s)：请检查 Karing VPN 节点（建议美/日/新）与 TUN 分流规则，或适当调低思考深度后重试'
          : 'AI 诊断超时 (90s)，请适当调低思考深度或检查网络后重试'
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
}

async function callAIModelText(opts: CallModelTextOptions): Promise<{
  text: string;
  resolvedModel?: string;
  providerName: string;
  model: string;
  latencyMs: number;
}> {
  const { aiConfig, systemPrompt, userMessages, jsonMode = false, timeoutMs = 60000 } = opts;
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
  const effectiveThinking = resolveEffectiveThinkingMode(
    providerId,
    model,
    config?.thinkingMode,
    baseUrl
  );

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const runOnce = async (allowThinking: boolean, allowJsonFormat: boolean) => {
    if (useGeminiNative) {
      const url = buildGeminiGenerateUrl(baseUrl, model);
      const thinkingConfig = allowThinking
        ? buildGeminiThinkingConfig(model, effectiveThinking)
        : undefined;
      const body = {
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: userMessages.map((msg) => ({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: msg.content }],
        })),
        generationConfig: {
          temperature: jsonMode ? 0.3 : 0.45,
          maxOutputTokens: 2048,
          ...(allowJsonFormat && jsonMode
            ? { responseMimeType: 'application/json' }
            : {}),
          ...(thinkingConfig ? { thinkingConfig } : {}),
        },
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
        const err = new Error(msg) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }

      const data = JSON.parse(rawText) as unknown;
      const extracted = extractGeminiResponseContent(data);
      if (!extracted.text) {
        if (extracted.finishReason === 'MAX_TOKENS') {
          throw new Error('模型输出被思考 Token 占满，请将思考深度调低后重试');
        }
        throw new Error('模型返回为空，请检查模型名称或稍后重试');
      }
      return {
        text: extracted.text,
        resolvedModel: extracted.resolvedModel,
        providerName: meta.name,
        model: normalizeGeminiModelId(model),
        latencyMs: Math.max(1, Date.now() - startedAt),
      };
    }

    const url = buildEndpointUrl(baseUrl);
    const thinkingParams = allowThinking
      ? buildOpenAIThinkingParams(providerId, model, effectiveThinking)
      : {};
    const body = {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        ...userMessages.map((msg) => ({
          role: msg.role,
          content: msg.content,
        })),
      ],
      temperature: jsonMode ? 0.3 : 0.45,
      max_tokens: 2048,
      ...(allowJsonFormat && jsonMode ? { response_format: { type: 'json_object' } } : {}),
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
      const err = new Error(msg) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }

    const data = JSON.parse(rawText) as unknown;
    const extracted = extractOpenAIResponseContent(data);
    if (!extracted.text) {
      if (extracted.hasReasoningOnly || extracted.finishReason === 'length') {
        throw new Error('推理过程占满了输出额度，请调低思考档位或切换高速模型后重试');
      }
      throw new Error('模型未返回有效内容，请重试');
    }

    return {
      text: extracted.text,
      resolvedModel: extracted.resolvedModel,
      providerName: meta.name,
      model,
      latencyMs: Math.max(1, Date.now() - startedAt),
    };
  };

  try {
    try {
      return await runOnce(true, true);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message : '';
      const isParamIssue =
        status === 400 &&
        /thinking|reasoning_effort|enable_thinking|budget|level|response_format|responseMimeType|unsupported/i.test(
          msg
        );
      if (isParamIssue) {
        return await runOnce(false, false);
      }
      throw err;
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('AI 技巧生成超时，请检查网络或代理通道后重试');
    }
    if (
      err instanceof Error &&
      /Failed to fetch|NetworkError|timed out|socket|connect|ECONNREFUSED|ECONNRESET|SSL/i.test(
        err.message
      )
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
  const payload = buildDiagnosisPayload(sessions, currentPlan);

  const relevantRecords = sessions
    .flatMap((s) => s.records)
    .filter((r) => (tag === 'general' ? !r.isCorrect || r.selfCorrected : r.primaryTag === tag))
    .slice(-15)
    .map((r) => ({
      expression: r.expression,
      correctAnswer: r.correctAnswer,
      userInput: r.userInput,
      isCorrect: r.isCorrect,
      durationMs: r.durationMs,
      firstKeyMs: r.firstKeyMs,
      backspaceCount: r.backspaceCount,
      selfCorrected: r.selfCorrected,
      errorPattern: r.errorPattern,
      inputPathTrace: formatInputPathTrace(r),
    }));

  const systemPrompt = `你是 Numa 专属心算速算教练。请结合用户真实做题记录和每一次按键输入路径（inputPathTrace），针对指定题型总结一针见血的心算技巧与作答节奏修正方案。

请严格只输出一个合法 JSON 对象，禁止使用 Markdown 代码块或任何额外解释文字：
{
  "title": "8~18字课程标题（例如：两位数借位减法·凑整破十提速课）",
  "core_method": "40~100字核心速算口诀与一步到位拆解法则，务必通俗直观",
  "why_it_happens": "60~140字习惯归因：明确结合用户的输入轨迹、首键反应耗时、退格删改次数说明错因或卡顿点",
  "walkthrough": [
    {
      "expression": "具体示范算式（优先取自用户真实错题/慢题）",
      "steps": ["第1步拆解...", "第2步心算...", "第3步校验与按键节奏..."],
      "answer": "正确答案"
    }
  ],
  "micro_drills": [
    {
      "expression": "举一反三同类微练习题1",
      "steps": ["速算拆解提示..."],
      "answer": "答案"
    },
    {
      "expression": "举一反三同类微练习题2",
      "steps": ["速算拆解提示..."],
      "answer": "答案"
    }
  ]
}`;

  const userPayload = {
    targetTag: tag,
    tagLabel: tagInfo?.label ?? '综合薄弱项',
    tagLevel: tagInfo?.level ?? 'ALL',
    offlineBaselineGuide: staticGuide
      ? {
          name: staticGuide.name,
          mnemonic: staticGuide.mnemonic,
          formula: staticGuide.formula,
          pitfall: staticGuide.pitfall,
        }
      : null,
    userQuestion: customQuestion?.trim() || null,
    inputHabitProfile: payload.input_habit_profile,
    multiSessionRetrospective: payload.multi_session_retrospective,
    recentRelevantAttempts: relevantRecords,
    typicalMistakes: payload.typical_mistakes.slice(0, 8),
  };

  const result = await callAIModelText({
    aiConfig,
    systemPrompt,
    userMessages: [
      {
        role: 'user',
        content: `请为我定制这个专项的心算技巧与习惯纠正课程：\n${JSON.stringify(
          userPayload,
          null,
          2
        )}`,
      },
    ],
    jsonMode: true,
    timeoutMs: 65000,
  });

  return parseAndValidateTechniqueLesson(
    result.text,
    tag,
    result.providerName,
    result.model,
    {
      resolvedModel: result.resolvedModel,
      latencyMs: result.latencyMs,
    }
  );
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
    .map((w) => `${w.expression} = ${w.answer} (${w.steps.join(' -> ')})`)
    .join('\n');

  const systemPrompt = `你是 Numa 随身速算与输入习惯教练。当前正在辅导用户的专项课程如下：
- 课程主题：${lesson.title}
- 题型标签：${lesson.tag}
- 核心技巧：${lesson.core_method}
- 习惯成因：${lesson.why_it_happens}
- 例题拆解：\n${walkthroughSummary || '暂无'}

请用简洁温暖的中文直接回答用户追问（300字以内），优先给出具体数字拆分例子和键盘按键节奏建议。`;

  const recentHistory = history.slice(-8).map((m) => ({
    role: m.role,
    content: m.content,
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
  });

  return result.text;
}

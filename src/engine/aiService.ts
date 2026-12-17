import type {
  AIConfig,
  AIDiagnosisResult,
  AIStagePlan,
  ProviderConfig,
  ProviderPresetId,
  SessionRecord,
  TagId,
  TagWeight,
} from '../types/numa';
import { ALL_TAG_IDS, TAG_CATALOG } from './tagCatalog';
import { normalizeWeights } from './mathEngine';
import { buildDiagnosisPayload } from './analytics';

export interface ProviderPresetMeta {
  id: ProviderPresetId;
  name: string;
  shortName: string;
  defaultBaseUrl: string;
  defaultModel: string;
  modelPlaceholder: string;
  hint: string;
}

export const PROVIDER_PRESETS: ProviderPresetMeta[] = [
  {
    id: 'gemini',
    name: 'Google AI Studio (Gemini)',
    shortName: 'Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    defaultModel: 'gemini-2.5-flash',
    modelPlaceholder: 'gemini-2.5-flash',
    hint: 'OpenAI 兼容端点，推荐 gemini-2.5-flash',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    shortName: 'DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-chat',
    modelPlaceholder: 'deepseek-chat',
    hint: '高性价比中文分析，默认 deepseek-chat',
  },
  {
    id: 'qwen',
    name: '通义千问 (阿里云百炼)',
    shortName: '通义千问',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    modelPlaceholder: 'qwen-plus',
    hint: '百炼兼容模式，可选 qwen-plus / qwen-turbo',
  },
  {
    id: 'zhipu',
    name: '智谱 AI (GLM)',
    shortName: '智谱 GLM',
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
    modelPlaceholder: 'glm-4-flash',
    hint: '极速免费/低成本模型 glm-4-flash',
  },
  {
    id: 'kimi',
    name: '月之暗面 (Kimi)',
    shortName: 'Kimi',
    defaultBaseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
    modelPlaceholder: 'moonshot-v1-8k',
    hint: 'Moonshot 官方接口，默认 moonshot-v1-8k',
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
    hint: '聚合开源高速模型，默认 DeepSeek-V3',
  },
  {
    id: 'custom',
    name: '自定义 OpenAI 格式',
    shortName: '自定义',
    defaultBaseUrl: '',
    defaultModel: '',
    modelPlaceholder: '例如 gpt-4o-mini / claude-3-5-sonnet',
    hint: '兼容任何 OpenAI /chat/completions 协议接口',
  },
];

export function createDefaultAIConfig(): AIConfig {
  const providers = {} as Record<ProviderPresetId, ProviderConfig>;
  for (const preset of PROVIDER_PRESETS) {
    providers[preset.id] = {
      baseUrl: preset.defaultBaseUrl,
      apiKey: '',
      model: preset.defaultModel,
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
 * Strip reasoning-model thinking blocks (e.g., deepseek-reasoner <think>...</think>)
 * and redundant markdown fence markers before JSON extraction.
 */
export function stripThinkingTags(rawText: string): string {
  // Remove paired <think>...</think> blocks (case-insensitive, multiline)
  let cleaned = rawText.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '');
  // Handle unclosed <think> prefix if model stopped mid-thought before JSON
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
  model: string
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

  const rawTips = Array.isArray(parsed.tips)
    ? parsed.tips
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim())
    : [];
  const tips =
    rawTips.length > 0
      ? rawTips.slice(0, 4)
      : ['做加减法时优先凑整十，减少进退位时的心算记忆负担。', '小数乘除先忽略小数点算整数，最后统一数位定位小数点。'];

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
    tips,
    next_stage: nextStage,
    providerName,
    model,
  };
}

function validateProviderConfig(config: ProviderConfig): string | null {
  if (!config.baseUrl.trim()) {
    return '请先填写 Base URL 接口地址';
  }
  if (!/^https?:\/\//i.test(config.baseUrl.trim())) {
    return 'Base URL 必须以 http:// 或 https:// 开头';
  }
  if (!config.apiKey.trim()) {
    return '请先填写 API Key';
  }
  if (!config.model.trim()) {
    return '请先填写模型名称（火山引擎豆包请填写接入点 ID）';
  }
  return null;
}

function mapHttpError(status: number, bodyText: string): string {
  const snippet = bodyText.slice(0, 180).replace(/\s+/g, ' ').trim();
  if (status === 401) {
    return `鉴权失败 (401)：请检查 API Key 是否正确或已过期。${snippet ? ` 详情：${snippet}` : ''}`;
  }
  if (status === 403) {
    return `权限不足 (403)：当前密钥无权访问该模型或账号余额不足。${snippet ? ` 详情：${snippet}` : ''}`;
  }
  if (status === 404) {
    return `接口或模型不存在 (404)：请检查 Base URL 与模型名称是否正确。${snippet ? ` 详情：${snippet}` : ''}`;
  }
  if (status === 429) {
    return `请求过于频繁或配额已用尽 (429)：请稍后重试或检查账户额度。`;
  }
  return `请求失败 (HTTP ${status})：${snippet || '请检查接口配置'}`;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
}

export async function testAIConnection(
  config: ProviderConfig
): Promise<ConnectionTestResult> {
  const validationErr = validateProviderConfig(config);
  if (validationErr) {
    return { ok: false, latencyMs: 0, message: validationErr };
  }

  const endpoint = buildEndpointUrl(config.baseUrl);
  const start = performance.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: config.model.trim(),
        messages: [
          {
            role: 'user',
            content: 'Reply with OK only.',
          },
        ],
        max_tokens: 12,
        temperature: 0,
      }),
      signal: controller.signal,
    });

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
    const reply = data?.choices?.[0]?.message?.content;
    if (typeof reply !== 'string') {
      return {
        ok: false,
        latencyMs,
        message: '接口已响应，但返回结构不符合 OpenAI Chat Completions 标准',
      };
    }

    return {
      ok: true,
      latencyMs,
      message: `连接成功 (${latencyMs} ms)，模型 ${config.model.trim()} 响应正常`,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        latencyMs,
        message: '连接超时 (15s)：请检查网络或代理设置',
      };
    }
    return {
      ok: false,
      latencyMs,
      message: `网络请求被拦截或连接失败（若在网页端测试，部分厂商接口可能限制浏览器 CORS，打包为 Capacitor Android APK 后可直连）：${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function buildDiagnosisSystemPrompt(): string {
  const tagReference = ALL_TAG_IDS.map(
    (id) => `- "${id}": ${TAG_CATALOG[id].level} ${TAG_CATALOG[id].label} (例: ${TAG_CATALOG[id].example})`
  ).join('\n');

  return `你是 Numa 口算速成教练。你的职责是分析用户的本地口算答题统计数据（正确率、单题毫秒耗时、典型错题），输出温暖鼓励、专业精准的薄弱点诊断、实用心算速算技巧，以及下一阶段本地规则出题器的权重配置 JSON。

【严禁事项】
- 不要直接出具体题目列表，本地引擎会根据你输出的 weights 自动毫秒级生成精确题目。
- 严格只输出一个合法 JSON 对象，不要包含额外闲聊。

【合法的题型标签清单 (weights[].tag 必须严格从此列表选取)】
${tagReference}

【必须返回的 JSON 结构】
{
  "diagnosis_summary": "一段 80~160 字的温暖鼓励式中文分析，明确指出当前优势与具体薄弱点（如借位慢、小数点易错、某题型准确率低）。",
  "tips": [
    "第 1 条针对当前弱项的实用心算/速算技巧（带简短心算思路示例）",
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

  const validationErr = validateProviderConfig(config);
  if (validationErr) {
    throw new Error(`${validationErr}（请在「设置」页配置 ${providerMeta.shortName}）`);
  }

  if (sessions.length === 0) {
    throw new Error('暂无答题记录，请先完成一组练习或首次摸底测试再发起 AI 诊断');
  }

  const payload = buildDiagnosisPayload(sessions, currentPlan);
  const endpoint = buildEndpointUrl(config.baseUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: config.model.trim(),
        messages: [
          { role: 'system', content: buildDiagnosisSystemPrompt() },
          {
            role: 'user',
            content: `以下是我最近的口算训练数据，请为我生成薄弱点诊断、速算技巧与下一阶段出题权重 JSON：\n${JSON.stringify(
              payload,
              null,
              2
            )}`,
          },
        ],
        temperature: 0.4,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(mapHttpError(res.status, errText));
    }

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new Error('模型返回格式异常，缺少 choices[0].message.content');
    }

    return parseAndValidateDiagnosis(
      content,
      providerMeta.name,
      config.model.trim()
    );
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('AI 诊断超时 (45s)，请检查网络后重试');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

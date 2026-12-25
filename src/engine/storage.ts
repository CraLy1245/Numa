import type {
  ActiveDrillDraft,
  AdaptivePace,
  AdaptivePhase,
  AdaptivePreferences,
  AdaptiveProfile,
  AdaptiveScope,
  AdaptiveSessionLength,
  AdaptiveSessionState,
  AIStagePlan,
  AITechniqueLesson,
  AttemptRecord,
  CoachRecommendationState,
  CoachTagRecommendation,
  DailyCheckinRecord,
  FetchedModelInfo,
  InputStep,
  LevelId,
  NetworkProxySettings,
  NumaBackupPayload,
  NumaState,
  ProviderPresetId,
  ProviderVerificationState,
  ResolvedTheme,
  SessionMode,
  SessionRecord,
  TagId,
  ThemePreference,
  ThinkingMode,
} from '../types/numa';
import { createDefaultAIConfig, PROVIDER_PRESETS } from './aiService';
import { classifyErrorPattern } from './analytics';
import { normalizeWeights } from './mathEngine';
import { TAG_CATALOG } from './tagCatalog';

export const STORAGE_KEY = 'numa_app_state_v1';
export const DRILL_DRAFT_KEY = 'numa_active_drill_v1';
const BACKUP_DB_NAME = 'numa_backup_db';
const BACKUP_STORE_NAME = 'state_store';
const BACKUP_RECORD_KEY = 'primary_state';
const DRILL_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const VALID_THINKING_MODES: ThinkingMode[] = [
  'auto',
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'max',
];
const VALID_SESSION_MODES: SessionMode[] = [
  'placement',
  'plan',
  'level',
  'mistakes',
  'review',
  'adaptive',
];
const VALID_ADAPTIVE_PHASES: AdaptivePhase[] = [
  'warmup',
  'climb',
  'challenge',
  'breather',
  'recovery',
  'finish',
];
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

export function sanitizeTheme(val: unknown): ThemePreference {
  if (val === 'system' || val === 'light' || val === 'dark') {
    return val;
  }
  return 'system';
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean
): ResolvedTheme {
  if (preference === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return preference;
}

export function getNextThemePreference(
  current: ThemePreference
): ThemePreference {
  if (current === 'system') return 'light';
  if (current === 'light') return 'dark';
  return 'system';
}

export function sanitizeLastVerified(
  val: unknown
): ProviderVerificationState | undefined {
  if (!val || typeof val !== 'object') return undefined;
  const rec = val as Record<string, unknown>;
  if (
    typeof rec.ok !== 'boolean' ||
    typeof rec.testedAt !== 'number' ||
    !Number.isFinite(rec.testedAt) ||
    typeof rec.model !== 'string' ||
    !rec.model.trim()
  ) {
    return undefined;
  }
  return {
    ok: rec.ok,
    testedAt: rec.testedAt,
    model: rec.model.trim(),
    ...(typeof rec.resolvedModel === 'string' && rec.resolvedModel.trim()
      ? { resolvedModel: rec.resolvedModel.trim() }
      : {}),
    ...(typeof rec.latencyMs === 'number' && Number.isFinite(rec.latencyMs)
      ? { latencyMs: rec.latencyMs }
      : {}),
    ...(typeof rec.replyPreview === 'string' && rec.replyPreview
      ? { replyPreview: rec.replyPreview }
      : {}),
    ...(typeof rec.error === 'string' && rec.error ? { error: rec.error } : {}),
  };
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

export const DEFAULT_NETWORK_PROXY: NetworkProxySettings = {
  mode: 'auto',
  host: '127.0.0.1',
  port: 3066,
  protocol: 'http',
};

export function sanitizeNetworkProxy(val: unknown): NetworkProxySettings {
  if (!val || typeof val !== 'object') {
    return { ...DEFAULT_NETWORK_PROXY };
  }
  const rec = val as Record<string, unknown>;
  const mode =
    rec.mode === 'auto' || rec.mode === 'direct' || rec.mode === 'custom'
      ? rec.mode
      : DEFAULT_NETWORK_PROXY.mode;
  const host =
    typeof rec.host === 'string' && rec.host.trim()
      ? rec.host.trim()
      : DEFAULT_NETWORK_PROXY.host;
  const rawPort = Number(rec.port);
  const port =
    Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535
      ? rawPort
      : DEFAULT_NETWORK_PROXY.port;
  const protocol = rec.protocol === 'socks' ? 'socks' : 'http';
  return { mode, host, port, protocol };
}

export const DEFAULT_ADAPTIVE_PREFERENCES: AdaptivePreferences = {
  scope: 'all',
  pace: 'balanced',
  sessionLength: 'endless',
};

export function sanitizeAdaptivePreferences(val: unknown): AdaptivePreferences {
  if (!val || typeof val !== 'object') {
    return { ...DEFAULT_ADAPTIVE_PREFERENCES };
  }
  const rec = val as Record<string, unknown>;
  const scope: AdaptiveScope =
    rec.scope === 'all' || rec.scope === 'integer' || rec.scope === 'decimal_plus'
      ? rec.scope
      : DEFAULT_ADAPTIVE_PREFERENCES.scope;
  const pace: AdaptivePace =
    rec.pace === 'gentle' || rec.pace === 'balanced' || rec.pace === 'ambitious'
      ? rec.pace
      : DEFAULT_ADAPTIVE_PREFERENCES.pace;
  const sessionLength: AdaptiveSessionLength =
    rec.sessionLength === 'endless' ||
    rec.sessionLength === 15 ||
    rec.sessionLength === 20
      ? rec.sessionLength
      : DEFAULT_ADAPTIVE_PREFERENCES.sessionLength;
  return { scope, pace, sessionLength };
}

export function sanitizeAdaptiveProfile(
  val: unknown
): AdaptiveProfile | undefined {
  if (!val || typeof val !== 'object') return undefined;
  const rec = val as Record<string, unknown>;
  if (
    typeof rec.skillRating !== 'number' ||
    !Number.isFinite(rec.skillRating) ||
    typeof rec.peakRating !== 'number' ||
    !Number.isFinite(rec.peakRating)
  ) {
    return undefined;
  }
  const skillRating = Math.max(2, Math.min(100, Number(rec.skillRating.toFixed(1))));
  const peakRating = Math.max(
    skillRating,
    Math.min(100, Number(rec.peakRating.toFixed(1)))
  );
  const uncertainty =
    typeof rec.uncertainty === 'number' && Number.isFinite(rec.uncertainty)
      ? Math.max(4, Math.min(16, Number(rec.uncertainty.toFixed(1))))
      : 8;
  const totalQuestions =
    typeof rec.totalQuestions === 'number' && Number.isFinite(rec.totalQuestions)
      ? Math.max(0, Math.round(rec.totalQuestions))
      : 0;
  const sessionCount =
    typeof rec.sessionCount === 'number' && Number.isFinite(rec.sessionCount)
      ? Math.max(0, Math.round(rec.sessionCount))
      : 0;
  const updatedAt =
    typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt)
      ? rec.updatedAt
      : Date.now();
  return {
    skillRating,
    uncertainty,
    peakRating,
    totalQuestions,
    sessionCount,
    updatedAt,
  };
}

function sanitizeAdaptiveSessionState(
  val: unknown
): AdaptiveSessionState | undefined {
  if (!val || typeof val !== 'object') return undefined;
  const rec = val as Record<string, unknown>;
  const phase =
    typeof rec.phase === 'string' &&
    (VALID_ADAPTIVE_PHASES as string[]).includes(rec.phase)
      ? (rec.phase as AdaptivePhase)
      : null;
  if (
    !phase ||
    typeof rec.skillRating !== 'number' ||
    !Number.isFinite(rec.skillRating) ||
    typeof rec.startRating !== 'number' ||
    !Number.isFinite(rec.startRating) ||
    typeof rec.currentTargetD !== 'number' ||
    !Number.isFinite(rec.currentTargetD)
  ) {
    return undefined;
  }
  const scope: AdaptiveScope =
    rec.scope === 'all' || rec.scope === 'integer' || rec.scope === 'decimal_plus'
      ? rec.scope
      : 'all';
  const pace: AdaptivePace =
    rec.pace === 'gentle' || rec.pace === 'balanced' || rec.pace === 'ambitious'
      ? rec.pace
      : 'balanced';
  const targetCount =
    rec.targetCount === null ||
    (typeof rec.targetCount === 'number' &&
      Number.isInteger(rec.targetCount) &&
      rec.targetCount > 0)
      ? rec.targetCount
      : null;
  const num = (v: unknown, fallback = 0) =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  const recentTags = Array.isArray(rec.recentTags)
    ? rec.recentTags.filter((t): t is TagId => typeof t === 'string' && t in TAG_CATALOG)
    : [];
  const recentFeelings = Array.isArray(rec.recentFeelings)
    ? rec.recentFeelings.filter(
        (f): f is AdaptiveSessionState['recentFeelings'][number] =>
          f === 'breezy' || f === 'flow' || f === 'strained' || f === 'struggling'
      )
    : [];
  const recentCanonicalKeys = Array.isArray(rec.recentCanonicalKeys)
    ? rec.recentCanonicalKeys.filter((k): k is string => typeof k === 'string')
    : [];

  return {
    scope,
    pace,
    targetCount,
    startRating: rec.startRating,
    skillRating: rec.skillRating,
    uncertainty: num(rec.uncertainty, 8),
    previousPeakRating: num(rec.previousPeakRating, rec.startRating),
    sessionPeakDifficulty: num(rec.sessionPeakDifficulty, rec.currentTargetD),
    sessionConqueredPeak: num(rec.sessionConqueredPeak, 0),
    currentTargetD: rec.currentTargetD,
    currentIntensity: Math.max(0, Math.min(1, num(rec.currentIntensity, 0.5))),
    phase,
    phaseStep: Math.max(0, Math.round(num(rec.phaseStep, 0))),
    waveIndex: Math.max(0, Math.round(num(rec.waveIndex, 0))),
    momentum: Math.max(-1, Math.min(1, num(rec.momentum, 0))),
    consecutiveEasy: Math.max(0, Math.round(num(rec.consecutiveEasy, 0))),
    consecutiveBreezy: Math.max(0, Math.round(num(rec.consecutiveBreezy, 0))),
    consecutiveStruggle: Math.max(0, Math.round(num(rec.consecutiveStruggle, 0))),
    breatherRemaining: Math.max(0, Math.round(num(rec.breatherRemaining, 0))),
    recentFeelings,
    recentTags,
    recentCanonicalKeys,
    questionsAnswered: Math.max(0, Math.round(num(rec.questionsAnswered, 0))),
    challengeCount: Math.max(0, Math.round(num(rec.challengeCount, 0))),
    challengeCorrect: Math.max(0, Math.round(num(rec.challengeCorrect, 0))),
    recoveryCount: Math.max(0, Math.round(num(rec.recoveryCount, 0))),
    lastAdjustmentLabel:
      typeof rec.lastAdjustmentLabel === 'string' && rec.lastAdjustmentLabel.trim()
        ? rec.lastAdjustmentLabel.trim()
        : '稳步爬坡',
  };
}

export function sanitizeLessons(val: unknown): AITechniqueLesson[] {
  if (!Array.isArray(val)) return [];
  const clean: AITechniqueLesson[] = [];
  for (const item of val) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<AITechniqueLesson>;
    if (
      typeof rec.id !== 'string' ||
      typeof rec.title !== 'string' ||
      typeof rec.core_method !== 'string'
    ) {
      continue;
    }
    clean.push({
      id: rec.id,
      tag: rec.tag ?? 'general',
      title: rec.title,
      createdAt:
        typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt)
          ? rec.createdAt
          : Date.now(),
      providerName: typeof rec.providerName === 'string' ? rec.providerName : '',
      model: typeof rec.model === 'string' ? rec.model : '',
      ...(typeof rec.resolvedModel === 'string' && rec.resolvedModel
        ? { resolvedModel: rec.resolvedModel }
        : {}),
      ...(typeof rec.latencyMs === 'number' && Number.isFinite(rec.latencyMs)
        ? { latencyMs: rec.latencyMs }
        : {}),
      ...(typeof rec.promptTokens === 'number' &&
      Number.isFinite(rec.promptTokens) &&
      rec.promptTokens > 0
        ? { promptTokens: rec.promptTokens }
        : {}),
      ...(typeof rec.completionTokens === 'number' &&
      Number.isFinite(rec.completionTokens) &&
      rec.completionTokens > 0
        ? { completionTokens: rec.completionTokens }
        : {}),
      ...(typeof rec.totalTokens === 'number' &&
      Number.isFinite(rec.totalTokens) &&
      rec.totalTokens > 0
        ? { totalTokens: rec.totalTokens }
        : {}),
      core_method: rec.core_method,
      why_it_happens:
        typeof rec.why_it_happens === 'string' ? rec.why_it_happens : '',
      walkthrough: Array.isArray(rec.walkthrough) ? rec.walkthrough : [],
      micro_drills: Array.isArray(rec.micro_drills) ? rec.micro_drills : [],
      chat: Array.isArray(rec.chat) ? rec.chat : [],
    });
    if (clean.length >= 15) break;
  }
  return clean;
}

export function sanitizeCoachRecommendations(
  val: unknown
): CoachRecommendationState | undefined {
  if (!val || typeof val !== 'object') return undefined;
  const rec = val as Record<string, unknown>;
  const rawItems = Array.isArray(rec.items) ? rec.items : [];
  const items: CoachTagRecommendation[] = [];
  const seen = new Set<TagId>();

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const tag = typeof obj.tag === 'string' ? (obj.tag.trim() as TagId) : null;
    if (!tag || !(tag in TAG_CATALOG) || seen.has(tag)) continue;
    const priority =
      obj.priority === 'high' ||
      obj.priority === 'medium' ||
      obj.priority === 'consolidate'
        ? obj.priority
        : 'medium';
    const reason =
      typeof obj.reason === 'string' ? obj.reason.trim() : '';
    if (!reason) continue;
    const source =
      obj.source === 'ai_coach' ||
      obj.source === 'ai_diagnosis' ||
      obj.source === 'algorithm'
        ? obj.source
        : undefined;
    seen.add(tag);
    items.push({
      tag,
      priority,
      reason,
      ...(source ? { source } : {}),
    });
    if (items.length >= 5) break;
  }

  if (items.length === 0) return undefined;

  return {
    updatedAt:
      typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt)
        ? rec.updatedAt
        : Date.now(),
    ...(typeof rec.providerName === 'string' && rec.providerName.trim()
      ? { providerName: rec.providerName.trim() }
      : {}),
    ...(typeof rec.model === 'string' && rec.model.trim()
      ? { model: rec.model.trim() }
      : {}),
    ...(typeof rec.resolvedModel === 'string' && rec.resolvedModel.trim()
      ? { resolvedModel: rec.resolvedModel.trim() }
      : {}),
    ...(typeof rec.summary === 'string' && rec.summary.trim()
      ? { summary: rec.summary.trim() }
      : {}),
    items,
  };
}

export function sanitizeCheckins(
  val: unknown
): Record<string, DailyCheckinRecord> {
  if (!val || typeof val !== 'object') return {};
  const result: Record<string, DailyCheckinRecord> = {};
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  for (const [key, item] of Object.entries(val as Record<string, unknown>)) {
    if (!dateRe.test(key) || !item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const checkedInAt =
      typeof rec.checkedInAt === 'number' && Number.isFinite(rec.checkedInAt)
        ? rec.checkedInAt
        : Date.now();
    const note =
      typeof rec.note === 'string' && rec.note.trim()
        ? rec.note.trim().slice(0, 120)
        : undefined;
    result[key] = {
      dateKey: key,
      checkedInAt,
      ...(note ? { note } : {}),
    };
  }
  return result;
}

export function createInitialState(): NumaState {
  return {
    settings: {
      theme: 'system',
      autoJudge: true,
      soundFeedback: true,
      defaultQuestionCount: 15,
      networkProxy: { ...DEFAULT_NETWORK_PROXY },
      adaptivePreferences: { ...DEFAULT_ADAPTIVE_PREFERENCES },
    },
    aiConfig: createDefaultAIConfig(),
    sessions: [],
    currentPlan: DEFAULT_PLAN,
    diagnoses: [],
    lessons: [],
    coachRecommendations: undefined,
    placementCompleted: false,
    estimatedLevel: 'L1',
    resolvedReviewMap: {},
    checkins: {},
    adaptiveProfile: undefined,
  };
}

export function normalizeLoadedState(raw: unknown): NumaState {
  const initial = createInitialState();
  if (!raw || typeof raw !== 'object') return initial;

  try {
    const parsed = raw as Partial<NumaState>;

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
            lastVerified: sanitizeLastVerified(saved.lastVerified),
          };
        }
      }
    }

    return {
      settings: {
        ...initial.settings,
        ...(parsed.settings ?? {}),
        theme: sanitizeTheme(parsed.settings?.theme),
        networkProxy: sanitizeNetworkProxy(parsed.settings?.networkProxy),
        adaptivePreferences: sanitizeAdaptivePreferences(
          parsed.settings?.adaptivePreferences
        ),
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
      lessons: sanitizeLessons(parsed.lessons),
      coachRecommendations: sanitizeCoachRecommendations(
        parsed.coachRecommendations
      ),
      placementCompleted: Boolean(parsed.placementCompleted),
      estimatedLevel: parsed.estimatedLevel ?? 'L1',
      resolvedReviewMap:
        parsed.resolvedReviewMap && typeof parsed.resolvedReviewMap === 'object'
          ? parsed.resolvedReviewMap
          : {},
      checkins: sanitizeCheckins(parsed.checkins),
      adaptiveProfile: sanitizeAdaptiveProfile(parsed.adaptiveProfile),
    };
  } catch {
    return initial;
  }
}

export function hasLocalStorageState(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export function loadNumaState(): NumaState {
  const initial = createInitialState();
  if (typeof window === 'undefined' || !window.localStorage) return initial;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return initial;
    return normalizeLoadedState(JSON.parse(raw));
  } catch {
    return initial;
  }
}

function openBackupDatabase(): Promise<IDBDatabase | null> {
  if (
    typeof window === 'undefined' ||
    typeof indexedDB === 'undefined' ||
    !indexedDB
  ) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(BACKUP_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(BACKUP_STORE_NAME)) {
          db.createObjectStore(BACKUP_STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function mirrorStateToIndexedDB(state: NumaState): void {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return;
  void openBackupDatabase().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(BACKUP_STORE_NAME, 'readwrite');
      const store = tx.objectStore(BACKUP_STORE_NAME);
      store.put(JSON.stringify(state), BACKUP_RECORD_KEY);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
      tx.onabort = () => db.close();
    } catch {
      db.close();
    }
  });
}

export async function restoreStateFromIndexedDB(): Promise<NumaState | null> {
  const db = await openBackupDatabase();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BACKUP_STORE_NAME, 'readonly');
      const store = tx.objectStore(BACKUP_STORE_NAME);
      const req = store.get(BACKUP_RECORD_KEY);
      req.onsuccess = () => {
        const val = req.result;
        db.close();
        if (!val) {
          resolve(null);
          return;
        }
        try {
          const parsed = typeof val === 'string' ? JSON.parse(val) : val;
          resolve(normalizeLoadedState(parsed));
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export function loadActiveDrillDraft(): ActiveDrillDraft | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(DRILL_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveDrillDraft>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.mode !== 'string' ||
      !(VALID_SESSION_MODES as string[]).includes(parsed.mode) ||
      !Array.isArray(parsed.questions) ||
      parsed.questions.length === 0 ||
      typeof parsed.index !== 'number' ||
      !Number.isInteger(parsed.index) ||
      parsed.index < 0 ||
      parsed.index >= parsed.questions.length ||
      !Array.isArray(parsed.records) ||
      typeof parsed.startedAt !== 'number' ||
      typeof parsed.savedAt !== 'number'
    ) {
      return null;
    }
    if (Date.now() - parsed.savedAt > DRILL_DRAFT_MAX_AGE_MS) {
      window.localStorage.removeItem(DRILL_DRAFT_KEY);
      return null;
    }
    const sanitizedAdaptive =
      parsed.mode === 'adaptive'
        ? sanitizeAdaptiveSessionState(parsed.adaptiveState)
        : undefined;
    return {
      mode: parsed.mode as SessionMode,
      stageName: typeof parsed.stageName === 'string' ? parsed.stageName : '心算训练',
      questions: parsed.questions,
      index: parsed.index,
      records: parsed.records,
      startedAt: parsed.startedAt,
      savedAt: parsed.savedAt,
      ...(sanitizedAdaptive ? { adaptiveState: sanitizedAdaptive } : {}),
    };
  } catch {
    return null;
  }
}

export function saveActiveDrillDraft(draft: ActiveDrillDraft | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (!draft) {
      window.localStorage.removeItem(DRILL_DRAFT_KEY);
    } else {
      window.localStorage.setItem(DRILL_DRAFT_KEY, JSON.stringify(draft));
    }
  } catch {
    // Quota exceeded or private browsing — fail silently
  }
}

export async function clearAllPersistedStorage(): Promise<void> {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(DRILL_DRAFT_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  const db = await openBackupDatabase();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(BACKUP_STORE_NAME, 'readwrite');
      const store = tx.objectStore(BACKUP_STORE_NAME);
      store.delete(BACKUP_RECORD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export function saveNumaState(state: NumaState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Quota exceeded or private browsing — fail silently
  }
  mirrorStateToIndexedDB(state);
}

export function createBackupPayload(
  state: NumaState,
  includeApiKeys = false
): NumaBackupPayload {
  const sanitizedProviders = { ...state.aiConfig.providers };
  for (const preset of PROVIDER_PRESETS) {
    const { lastVerified: _omitVerified, ...rest } = sanitizedProviders[preset.id];
    sanitizedProviders[preset.id] = {
      ...rest,
      apiKey: includeApiKeys ? rest.apiKey : '',
    };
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
      lessons: sanitizeLessons(state.lessons),
      coachRecommendations: sanitizeCoachRecommendations(
        state.coachRecommendations
      ),
      placementCompleted: state.placementCompleted,
      estimatedLevel: state.estimatedLevel,
      resolvedReviewMap: state.resolvedReviewMap,
      checkins: sanitizeCheckins(state.checkins),
      adaptiveProfile: sanitizeAdaptiveProfile(state.adaptiveProfile),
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
          lastVerified: sanitizeLastVerified(
            mergedProviders[preset.id].lastVerified
          ),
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
      theme:
        d.settings?.theme !== undefined
          ? sanitizeTheme(d.settings.theme)
          : sanitizeTheme(currentState.settings.theme),
      networkProxy: d.settings?.networkProxy
        ? sanitizeNetworkProxy(d.settings.networkProxy)
        : sanitizeNetworkProxy(currentState.settings.networkProxy),
      adaptivePreferences:
        d.settings?.adaptivePreferences !== undefined
          ? sanitizeAdaptivePreferences(d.settings.adaptivePreferences)
          : sanitizeAdaptivePreferences(currentState.settings.adaptivePreferences),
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
    lessons:
      d.lessons !== undefined
        ? sanitizeLessons(d.lessons)
        : sanitizeLessons(currentState.lessons),
    coachRecommendations:
      d.coachRecommendations !== undefined
        ? sanitizeCoachRecommendations(d.coachRecommendations)
        : sanitizeCoachRecommendations(currentState.coachRecommendations),
    placementCompleted:
      typeof d.placementCompleted === 'boolean'
        ? d.placementCompleted
        : currentState.placementCompleted,
    estimatedLevel: (d.estimatedLevel as LevelId) ?? currentState.estimatedLevel,
    resolvedReviewMap:
      d.resolvedReviewMap && typeof d.resolvedReviewMap === 'object'
        ? d.resolvedReviewMap
        : currentState.resolvedReviewMap,
    checkins:
      d.checkins !== undefined
        ? sanitizeCheckins(d.checkins)
        : sanitizeCheckins(currentState.checkins),
    adaptiveProfile:
      d.adaptiveProfile !== undefined
        ? sanitizeAdaptiveProfile(d.adaptiveProfile)
        : sanitizeAdaptiveProfile(currentState.adaptiveProfile),
  };
}

/**
 * Deterministic realistic sample sessions with keystroke input paths for previewing
 * multi-session habit retrospective, error causes, and Stats charts immediately.
 */
export function buildSampleDemoData(): Pick<
  NumaState,
  'sessions' | 'currentPlan' | 'diagnoses' | 'placementCompleted' | 'estimatedLevel'
> {
  const now = Date.now();
  const day = 86400 * 1000;

  const makePathFromString = (
    finalVal: string,
    firstKeyMs: number,
    totalMs: number,
    isCorrect: boolean,
    opts?: { selfCorrectFrom?: string }
  ): {
    steps: InputStep[];
    backspaces: number;
    selfCorrected: boolean;
  } => {
    const steps: InputStep[] = [];
    let backspaces = 0;
    let t = firstKeyMs;

    if (opts?.selfCorrectFrom) {
      const wrongPrefix = opts.selfCorrectFrom;
      steps.push({
        t,
        kind: wrongPrefix === '.' ? 'decimal' : 'digit',
        key: wrongPrefix[0] ?? '0',
        value: wrongPrefix,
      });
      t += 320;
      backspaces += 1;
      steps.push({ t, kind: 'backspace', key: '⌫', value: '' });
      t += 480;
    }

    const span = Math.max(200, totalMs - t);
    const charStep = Math.round(span / Math.max(1, finalVal.length + 1));
    let buf = '';
    for (const ch of finalVal) {
      buf += ch;
      steps.push({
        t: Math.min(totalMs, t),
        kind: ch === '.' ? 'decimal' : 'digit',
        key: ch,
        value: buf,
      });
      t += charStep;
    }
    steps.push({
      t: totalMs,
      kind: 'submit',
      key: '✓',
      value: finalVal,
    });
    return {
      steps,
      backspaces,
      selfCorrected: Boolean(opts?.selfCorrectFrom) && isCorrect,
    };
  };

  const makeAttempt = (
    sid: string,
    ts: number,
    expression: string,
    userInput: string,
    correctAnswer: string,
    durationMs: number,
    primaryTag: TagId,
    opts?: { firstKeyMs?: number; selfCorrectFrom?: string }
  ): AttemptRecord => {
    const info = TAG_CATALOG[primaryTag];
    const isCorrect = userInput === correctAnswer;
    const firstKeyMs =
      opts?.firstKeyMs ?? Math.max(420, Math.round(durationMs * 0.62));
    const trace = makePathFromString(
      userInput,
      firstKeyMs,
      durationMs,
      isCorrect,
      opts
    );
    return {
      id: `${sid}_${Math.random().toString(36).slice(2, 7)}`,
      sessionId: sid,
      timestamp: ts,
      expression,
      userInput,
      correctAnswer,
      isCorrect,
      durationMs,
      level: info.level,
      primaryTag,
      tags: [primaryTag, info.category, info.level],
      inputPath: trace.steps,
      firstKeyMs,
      typingDurationMs: Math.max(0, durationMs - firstKeyMs),
      backspaceCount: trace.backspaces,
      clearCount: 0,
      selfCorrected: trace.selfCorrected,
      submitMode: isCorrect ? 'auto' : 'manual',
      ...(isCorrect
        ? {}
        : { errorPattern: classifyErrorPattern(userInput, correctAnswer) }),
    };
  };

  const s1Id = 'demo_s1';
  const s1Ts = now - day * 3;
  const s1Records: AttemptRecord[] = [
    makeAttempt(s1Id, s1Ts, '8 + 7', '15', '15', 1450, 'add_20_carry'),
    makeAttempt(s1Id, s1Ts, '15 - 8', '7', '7', 2300, 'sub_20_borrow'),
    makeAttempt(s1Id, s1Ts, '47 + 28', '75', '75', 3100, 'add_100_carry'),
    makeAttempt(s1Id, s1Ts, '73 - 28', '55', '45', 4650, 'sub_100_borrow', {
      firstKeyMs: 2900,
    }),
    makeAttempt(s1Id, s1Ts, '64 - 29', '35', '35', 4200, 'sub_100_borrow'),
    makeAttempt(s1Id, s1Ts, '7 × 8', '56', '56', 1600, 'mul_table'),
    makeAttempt(s1Id, s1Ts, '54 ÷ 6', '9', '9', 1850, 'div_table'),
    makeAttempt(s1Id, s1Ts, '3.6 + 2.7', '6.3', '6.3', 3400, 'dec_add_sub_1dp'),
    makeAttempt(s1Id, s1Ts, '2.4 × 5', '1.2', '12', 4900, 'dec_mul_int', {
      firstKeyMs: 3100,
    }),
    makeAttempt(s1Id, s1Ts, '3.6 ÷ 0.9', '4', '4', 3950, 'dec_div_exact'),
  ];

  const s2Id = 'demo_s2';
  const s2Ts = now - day * 2;
  const s2Records: AttemptRecord[] = [
    makeAttempt(s2Id, s2Ts, '82 - 37', '45', '45', 3600, 'sub_100_borrow'),
    makeAttempt(s2Id, s2Ts, '61 - 28', '43', '33', 4400, 'sub_100_borrow', {
      firstKeyMs: 2600,
    }),
    makeAttempt(s2Id, s2Ts, '53 - 19', '34', '34', 3200, 'sub_100_borrow', {
      firstKeyMs: 1800,
      selfCorrectFrom: '4',
    }),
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
    makeAttempt(s3Id, s3Ts, '91 - 46', '45', '45', 6200, 'sub_100_borrow', {
      firstKeyMs: 3600,
      selfCorrectFrom: '5',
    }),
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
        scope: 'summary',
        diagnosis_summary:
          '你的表内乘除与 20 以内加减已经非常稳健，反应均在 2 秒以内。当前最主要的提速空间在「100 以内借位减法」（偶发十位忘退 1，且耗时偏高）以及「小数乘整数」的小数点定位。集中强化这两项 3~5 天即可显著跃升。',
        habit_analysis:
          '从按键路径看，你在 73-28 与 61-28 上先按下高十位数字 5/4 才发现退位误差；在 91-46 上能主动退格 5→⌫→45 自纠成功，说明心算检查意识很好，建议改用凑整补差先算十位整减再加尾差。',
        multi_session_review:
          '连续 3 组练习中，正确率从 80% 稳步提升至 100%，单题平均耗时从 3.14s 压缩至 3.39s 内波动收敛；核心错因集中在进退位偏差 (±10) 与小数末位去 0 移位。',
        tips: [
          '借位减法用「凑整补差法」：例如 73 - 28，先算 73 - 30 = 43，再把多减的 2 加回来得 45，避免十位退位出错。',
          '小数乘整数采用「先整后点」：计算 2.4 × 5 时先算 24 × 5 = 120，因数有 1 位小数，从右往左移 1 位直接得 12。',
          '一位小数除法同步放大 10 倍：看到 3.6 ÷ 0.9 立刻在脑中转化为 36 ÷ 9 = 4，直接套用九九表秒答。',
        ],
        recommended_focus_tags: [
          {
            tag: 'sub_100_borrow',
            priority: 'high',
            reason: '借位减法偶发十位忘退 1 且需退格自纠，建议改用凑整补差法提速。',
            source: 'ai_diagnosis',
          },
          {
            tag: 'dec_mul_int',
            priority: 'medium',
            reason: '整数积末尾带 0 时易错点小数位（如 2.4 × 5 误写 1.2），需专项巩固定位。',
            source: 'ai_diagnosis',
          },
          {
            tag: 'dec_div_exact',
            priority: 'consolidate',
            reason: '当前正确率已稳定，可结合同倍扩整数心算把均耗进一步压至 2.2s 内。',
            source: 'ai_diagnosis',
          },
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

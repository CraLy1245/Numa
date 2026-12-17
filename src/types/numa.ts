export type LevelId = 'L1' | 'L2' | 'L3' | 'L4' | 'L5' | 'L6';

export type TagId =
  // L1: 20以内整数加减
  | 'add_20_no_carry'
  | 'add_20_carry'
  | 'sub_20_no_borrow'
  | 'sub_20_borrow'
  // L2: 100以内整数加减
  | 'add_100_no_carry'
  | 'add_100_carry'
  | 'sub_100_no_borrow'
  | 'sub_100_borrow'
  // L3: 表内乘除与整十乘除
  | 'mul_table'
  | 'div_table'
  | 'mul_tens'
  | 'div_tens'
  // L4: 多位数乘除与三位数加减
  | 'mul_2x1'
  | 'add_sub_3digit'
  | 'mul_2x2'
  | 'div_multi'
  // L5: 小数基本运算
  | 'dec_add_sub_1dp'
  | 'dec_mul_int'
  | 'dec_mul_dec_1dp'
  | 'dec_div_exact'
  // L6: 整数与小数综合混算
  | 'mixed_int_dec_add_sub'
  | 'mixed_int_dec_mul_div'
  | 'mixed_two_step';

export interface Question {
  id: string;
  expression: string;
  answer: string; // Canonical exact decimal string produced via decimal.js
  level: LevelId;
  primaryTag: TagId;
  tags: string[];
  hasDecimal: boolean;
}

export interface AttemptRecord {
  id: string;
  sessionId: string;
  timestamp: number;
  expression: string;
  userInput: string;
  correctAnswer: string;
  isCorrect: boolean;
  durationMs: number;
  level: LevelId;
  primaryTag: TagId;
  tags: string[];
}

export type SessionMode = 'placement' | 'plan' | 'level' | 'mistakes' | 'review';

export type ReviewReason = 'wrong' | 'slow' | 'both';

export interface ReviewItem {
  expression: string;
  correctAnswer: string;
  level: LevelId;
  primaryTag: TagId;
  tags: string[];
  reason: ReviewReason;
  lastTimestamp: number;
  lastDurationMs: number;
  tagAvgMs: number;
  lastUserInput?: string;
}

export interface SessionRecord {
  id: string;
  mode: SessionMode;
  stageName: string;
  startedAt: number;
  finishedAt: number;
  totalQuestions: number;
  correctCount: number;
  accuracy: number; // 0 to 1
  avgMs: number;
  records: AttemptRecord[];
}

export interface TagWeight {
  tag: TagId;
  weight: number; // 0..1, sum normalized to 1
}

export interface AIStagePlan {
  stage_name: string;
  daily_questions: number;
  target_accuracy: number; // 0..1
  target_avg_ms: number;
  weights: TagWeight[];
}

export type ThinkingMode =
  | 'auto'
  | 'off'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'max';

export interface FetchedModelInfo {
  id: string;
  displayName?: string;
  description?: string;
  supportsThinking?: boolean;
}

export interface AIDiagnosisResult {
  id: string;
  createdAt: number;
  diagnosis_summary: string;
  tips: string[];
  next_stage: AIStagePlan;
  providerName: string;
  model: string;
  resolvedModel?: string;
  latencyMs?: number;
  fallbackNote?: string;
  sourceSessionCount?: number;
  sourceTotalQuestions?: number;
  sourceLastSessionAt?: number;
  thinkingMode?: ThinkingMode;
  thoughtTokens?: number;
}

export type ProviderPresetId =
  | 'gemini'
  | 'deepseek'
  | 'qwen'
  | 'zhipu'
  | 'kimi'
  | 'doubao'
  | 'siliconflow'
  | 'custom';

export interface ProviderVerificationState {
  ok: boolean;
  testedAt: number;
  model: string;
  resolvedModel?: string;
  latencyMs?: number;
  replyPreview?: string;
  error?: string;
}

export interface ProviderConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  thinkingMode?: ThinkingMode;
  fetchedModels?: FetchedModelInfo[];
  lastVerified?: ProviderVerificationState;
}

export interface ActiveDrillDraft {
  mode: SessionMode;
  stageName: string;
  questions: Question[];
  index: number;
  records: AttemptRecord[];
  startedAt: number;
  savedAt: number;
}

export interface AIConfig {
  activeProvider: ProviderPresetId;
  providers: Record<ProviderPresetId, ProviderConfig>;
}

export interface AppSettings {
  theme: 'light' | 'dark';
  autoJudge: boolean;
  soundFeedback: boolean;
  defaultQuestionCount: number;
}

export interface NumaState {
  settings: AppSettings;
  aiConfig: AIConfig;
  sessions: SessionRecord[];
  currentPlan: AIStagePlan;
  diagnoses: AIDiagnosisResult[];
  placementCompleted: boolean;
  estimatedLevel: LevelId;
  resolvedReviewMap: Record<string, number>;
}

export interface NumaBackupPayload {
  schemaVersion: 1;
  exportedAt: string;
  app: 'Numa';
  data: Omit<NumaState, 'aiConfig'> & {
    // By default we include non-secret activeProvider/model/baseUrl and keep apiKeys optional
    includeApiKeys?: boolean;
    aiConfig?: AIConfig;
  };
}

export type TabId = 'train' | 'plan' | 'stats' | 'settings';

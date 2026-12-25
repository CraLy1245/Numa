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

export type AdaptiveScope = 'all' | 'integer' | 'decimal_plus';

export type AdaptivePace = 'gentle' | 'balanced' | 'ambitious';

export type AdaptiveSessionLength = 'endless' | 15 | 20;

export type AdaptivePhase =
  | 'warmup'
  | 'climb'
  | 'challenge'
  | 'breather'
  | 'recovery'
  | 'finish';

export type AdaptiveAttemptFeeling =
  | 'breezy'
  | 'flow'
  | 'strained'
  | 'struggling';

export interface AdaptivePreferences {
  scope: AdaptiveScope;
  pace: AdaptivePace;
  sessionLength: AdaptiveSessionLength;
}

export interface AdaptiveProfile {
  skillRating: number; // 0..100 continuous steady-state rating
  uncertainty: number; // higher when cold-starting or rusty
  peakRating: number; // highest conquered steady/challenge rating
  totalQuestions: number;
  sessionCount: number;
  updatedAt: number;
}

export interface AdaptiveSessionSummary {
  scope: AdaptiveScope;
  pace: AdaptivePace;
  isEndless: boolean;
  startRating: number;
  endRating: number;
  peakDifficulty: number;
  previousPeakRating: number;
  newHighReached: boolean;
  challengeCount: number;
  challengeCorrect: number;
  recoveryCount: number;
}

export interface AdaptiveSessionState {
  scope: AdaptiveScope;
  pace: AdaptivePace;
  targetCount: number | null; // null = endless flow mode
  startRating: number;
  skillRating: number;
  uncertainty: number;
  previousPeakRating: number;
  sessionPeakDifficulty: number;
  sessionConqueredPeak: number;
  currentTargetD: number;
  currentIntensity: number;
  phase: AdaptivePhase;
  phaseStep: number;
  waveIndex: number;
  momentum: number; // smoothed EMA performance (-1..1)
  consecutiveEasy: number;
  consecutiveBreezy: number;
  consecutiveStruggle: number;
  breatherRemaining: number;
  recentFeelings: AdaptiveAttemptFeeling[];
  recentTags: TagId[];
  recentCanonicalKeys: string[];
  questionsAnswered: number;
  challengeCount: number;
  challengeCorrect: number;
  recoveryCount: number;
  lastAdjustmentLabel: string;
}

export interface Question {
  id: string;
  expression: string;
  answer: string; // Canonical exact decimal string produced via decimal.js
  level: LevelId;
  primaryTag: TagId;
  tags: string[];
  hasDecimal: boolean;
  difficulty?: number;
  intensity?: number;
  adaptivePhase?: AdaptivePhase;
}

export type InputEventKind = 'digit' | 'decimal' | 'backspace' | 'clear' | 'submit';

export interface InputStep {
  t: number; // ms elapsed since question start
  kind: InputEventKind;
  key: string; // '0'-'9', '.', '⌫', 'C', '✓'
  value: string; // input buffer right after this action
}

export type ErrorPatternId =
  | 'carry_borrow_10'
  | 'ones_digit_slip'
  | 'decimal_shift'
  | 'digit_transposition'
  | 'incomplete_input'
  | 'other_calc_error';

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
  inputPath?: InputStep[];
  firstKeyMs?: number;
  typingDurationMs?: number;
  backspaceCount?: number;
  clearCount?: number;
  selfCorrected?: boolean;
  submitMode?: 'auto' | 'manual';
  errorPattern?: ErrorPatternId;
  difficulty?: number;
  intensity?: number;
  adaptivePhase?: AdaptivePhase;
  adaptiveFeeling?: AdaptiveAttemptFeeling;
}

export type SessionMode =
  | 'placement'
  | 'plan'
  | 'level'
  | 'mistakes'
  | 'review'
  | 'adaptive';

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
  missCount?: number;
  selfCorrected?: boolean;
  priorityScore?: number;
  lastInputPath?: InputStep[];
  lastErrorPattern?: ErrorPatternId;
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
  adaptiveSummary?: AdaptiveSessionSummary;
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

export interface CoachTagRecommendation {
  tag: TagId;
  priority: 'high' | 'medium' | 'consolidate';
  reason: string;
  source?: 'ai_coach' | 'ai_diagnosis' | 'algorithm';
}

export interface CoachRecommendationState {
  updatedAt: number;
  providerName?: string;
  model?: string;
  resolvedModel?: string;
  summary?: string;
  items: CoachTagRecommendation[];
}

export type DiagnosisScope = 'single' | 'summary';

export interface AIDiagnosisResult {
  id: string;
  createdAt: number;
  scope?: DiagnosisScope;
  sourceSessionId?: string;
  sourceSessionIds?: string[];
  diagnosis_summary: string;
  habit_analysis?: string;
  multi_session_review?: string;
  tips: string[];
  recommended_focus_tags?: CoachTagRecommendation[];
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
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface TechniqueExample {
  expression: string;
  steps: string[];
  answer: string;
}

export interface CoachMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
}

export interface AITechniqueLesson {
  id: string;
  tag: TagId | 'general';
  title: string;
  createdAt: number;
  providerName: string;
  model: string;
  resolvedModel?: string;
  latencyMs?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  core_method: string;
  why_it_happens: string;
  walkthrough: TechniqueExample[];
  micro_drills: TechniqueExample[];
  chat?: CoachMessage[];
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
  adaptiveState?: AdaptiveSessionState;
}

export interface AIConfig {
  activeProvider: ProviderPresetId;
  providers: Record<ProviderPresetId, ProviderConfig>;
}

export type NetworkProxyMode = 'auto' | 'direct' | 'custom';

export interface NetworkProxySettings {
  mode: NetworkProxyMode;
  host: string;
  port: number;
  protocol: 'http' | 'socks';
}

export type ThemePreference = 'system' | 'light' | 'dark';

export type ResolvedTheme = 'light' | 'dark';

export interface AppSettings {
  theme: ThemePreference;
  autoJudge: boolean;
  soundFeedback: boolean;
  defaultQuestionCount: number;
  networkProxy?: NetworkProxySettings;
  adaptivePreferences?: AdaptivePreferences;
}

export interface DailyCheckinRecord {
  dateKey: string; // Local YYYY-MM-DD
  checkedInAt: number;
  note?: string;
}

export interface NumaState {
  settings: AppSettings;
  aiConfig: AIConfig;
  sessions: SessionRecord[];
  currentPlan: AIStagePlan;
  diagnoses: AIDiagnosisResult[];
  lessons?: AITechniqueLesson[];
  coachRecommendations?: CoachRecommendationState;
  placementCompleted: boolean;
  estimatedLevel: LevelId;
  resolvedReviewMap: Record<string, number>;
  checkins?: Record<string, DailyCheckinRecord>;
  adaptiveProfile?: AdaptiveProfile;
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

export type TabId = 'train' | 'checkin' | 'plan' | 'stats' | 'settings';

export type PlanSubTab = 'stage' | 'diagnosis' | 'coach';

export type SettingsSubTab = 'general' | 'ai' | 'network' | 'data';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import type {
  AdaptivePreferences,
  AppSettings,
  CoachMessage,
  DiagnosisScope,
  LevelId,
  NumaState,
  PlanSubTab,
  ProviderConfig,
  ProviderPresetId,
  ResolvedTheme,
  SessionRecord,
  SettingsSubTab,
  TabId,
  TagId,
  ThinkingMode,
} from './types/numa';
import {
  buildSampleDemoData,
  clearAllPersistedStorage,
  createBackupPayload,
  createInitialState,
  DEFAULT_ADAPTIVE_PREFERENCES,
  DEFAULT_PLAN,
  getNextThemePreference,
  hasLocalStorageState,
  loadActiveDrillDraft,
  loadNumaState,
  parseBackupPayload,
  resolveTheme,
  restoreStateFromIndexedDB,
  saveActiveDrillDraft,
  saveNumaState,
} from './engine/storage';
import {
  ADAPTIVE_PACE_CONFIG,
  ADAPTIVE_SCOPE_META,
  createAdaptiveSession,
  finalizeAdaptiveProfile,
  resolveAdaptiveProfile,
} from './engine/adaptiveEngine';
import {
  generateLevelSession,
  generatePlacementTest,
  generateWeightedSession,
} from './engine/mathEngine';
import {
  buildReviewQuestions,
  computeCheckinSummary,
  computeDiagnosisEligibility,
  computePlacementRecommendation,
  computeRecommendedFocusTags,
  computeTagStats,
  computeTodayProgress,
  extractReviewQueue,
  flattenAttempts,
  selectPendingIncrementalSessions,
} from './engine/analytics';
import {
  getProviderMeta,
  requestAICoachReply,
  requestAICoachRecommendations,
  requestAIDiagnosis,
  requestAITechniqueLesson,
  setActiveNetworkProxy,
  testAIConnection,
  type ConnectionTestResult,
} from './engine/aiService';
import { getLevelInfo, TAG_CATALOG } from './engine/tagCatalog';
import {
  installGlobalTouchFeedback,
  setGlobalSoundFeedback,
} from './engine/touchFeedback';
import { BottomNav } from './components/BottomNav';
import { CheckinView } from './components/CheckinView';
import {
  DrillSession,
  type ActiveDrillConfig,
  type SessionCompleteMeta,
} from './components/DrillSession';
import { TrainView } from './components/TrainView';
import { PlanView } from './components/PlanView';
import { StatsView } from './components/StatsView';
import { SettingsView } from './components/SettingsView';

const TAB_ORDER: TabId[] = ['train', 'checkin', 'plan', 'stats', 'settings'];

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export default function App() {
  const [state, setState] = useState<NumaState>(() => loadNumaState());
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    getSystemPrefersDark()
  );
  const hadLocalAtBootRef = useRef(hasLocalStorageState());
  const [storageReady, setStorageReady] = useState(() => hadLocalAtBootRef.current);
  const [activeTab, setActiveTab] = useState<TabId>('train');
  const [planSubTab, setPlanSubTab] = useState<PlanSubTab>('stage');
  const [diagnosisScope, setDiagnosisScope] = useState<DiagnosisScope>('single');
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>('general');
  const [coachSelectedTag, setCoachSelectedTag] = useState<TagId>(() => {
    const initialRecs = computeRecommendedFocusTags(
      state.sessions,
      state.currentPlan,
      state.diagnoses[0] ?? null,
      state.coachRecommendations
    );
    return initialRecs.items[0]?.tag ?? 'sub_100_borrow';
  });
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachReplying, setCoachReplying] = useState(false);
  const [coachRecLoading, setCoachRecLoading] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);
  const coachInFlightRef = useRef(false);
  const coachReplyInFlightRef = useRef(false);
  const coachRecInFlightRef = useRef(false);
  const hasManualCoachTagRef = useRef(false);

  const [activeDrill, setActiveDrill] = useState<ActiveDrillConfig | null>(() => {
    if (
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('autostart') === '1'
    ) {
      return {
        mode: 'placement',
        stageName: '首次摸底测试 (L1–L6)',
        questions: generatePlacementTest(),
      };
    }
    const draft = loadActiveDrillDraft();
    if (draft) {
      return {
        mode: draft.mode,
        stageName: draft.stageName,
        questions: draft.questions,
        initialIndex: draft.index,
        initialRecords: draft.records,
        initialStartedAt: draft.startedAt,
        ...(draft.mode === 'adaptive' && draft.adaptiveState
          ? {
              adaptive: {
                initialState: draft.adaptiveState,
                tagStats: computeTagStats(flattenAttempts(state.sessions)),
              },
            }
          : {}),
      };
    }
    return null;
  });

  const [diagnosisLoading, setDiagnosisLoading] = useState(false);
  const [diagnosisError, setDiagnosisError] = useState<string | null>(null);
  const [diagnosisToast, setDiagnosisToast] = useState<{
    kind: 'success' | 'error';
    title: string;
    detail: string;
  } | null>(null);
  const [verifyingModel, setVerifyingModel] = useState(false);
  const diagnosisInFlightRef = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    if (!diagnosisToast) return;
    const delay = diagnosisToast.kind === 'error' ? 5500 : 4000;
    const timer = window.setTimeout(() => {
      setDiagnosisToast(null);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [diagnosisToast]);

  // Recover records & API config from IndexedDB mirror if WebView localStorage was cleared across installs
  useEffect(() => {
    if (hadLocalAtBootRef.current) return;
    let cancelled = false;
    void restoreStateFromIndexedDB()
      .then((backup) => {
        if (cancelled || !backup) return;
        const backupHasData =
          backup.sessions.length > 0 ||
          backup.diagnoses.length > 0 ||
          backup.placementCompleted ||
          Object.values(backup.aiConfig.providers).some(
            (p) => p.apiKey.trim().length > 0
          );
        if (!backupHasData) return;
        setState((prev) => {
          const currentIsEmpty =
            prev.sessions.length === 0 &&
            prev.diagnoses.length === 0 &&
            !prev.placementCompleted &&
            !Object.values(prev.aiConfig.providers).some(
              (p) => p.apiKey.trim().length > 0
            );
          return currentIsEmpty ? backup : prev;
        });
      })
      .finally(() => {
        if (!cancelled) setStorageReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Track OS/system color scheme changes (plus visibilitychange/focus re-sync for Android OEM ROMs)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => setSystemPrefersDark(mql.matches);
    sync();

    const handleChange = (e: MediaQueryListEvent) => {
      setSystemPrefersDark(e.matches);
    };
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleChange);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(handleChange);
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        sync();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', sync);

    return () => {
      if (typeof mql.removeEventListener === 'function') {
        mql.removeEventListener('change', handleChange);
      } else if (typeof mql.removeListener === 'function') {
        mql.removeListener(handleChange);
      }
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', sync);
    };
  }, []);

  const resolvedTheme: ResolvedTheme = resolveTheme(
    state.settings.theme,
    systemPrefersDark
  );

  // Sync Tailwind dark class on <html>, theme-color meta, and Capacitor 8 SystemBars
  useEffect(() => {
    const isDark = resolvedTheme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', isDark ? '#000000' : '#F8F9FB');
    }

    try {
      const cap = (
        window as {
          Capacitor?: {
            Plugins?: {
              SystemBars?: {
                setStyle?: (opts: { style: 'DARK' | 'LIGHT' }) => Promise<void> | void;
              };
            };
          };
        }
      ).Capacitor;
      const result = cap?.Plugins?.SystemBars?.setStyle?.({
        style: isDark ? 'DARK' : 'LIGHT',
      });
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
    } catch {
      // Ignore when running outside Capacitor or unsupported WebView
    }
  }, [resolvedTheme]);

  // Sync network proxy settings immediately into native transport layer
  useEffect(() => {
    setActiveNetworkProxy(state.settings.networkProxy);
  }, [state.settings.networkProxy]);

  // Sync global sound feedback flag & install zero-latency pointer press controller
  useEffect(() => {
    setGlobalSoundFeedback(state.settings.soundFeedback);
  }, [state.settings.soundFeedback]);

  useEffect(() => installGlobalTouchFeedback(), []);

  // Persist to localStorage & IndexedDB once cold-start recovery check finishes
  useEffect(() => {
    if (storageReady) {
      saveNumaState(state);
    }
  }, [state, storageReady]);

  const coachRecInfo = useMemo(
    () =>
      computeRecommendedFocusTags(
        state.sessions,
        state.currentPlan,
        state.diagnoses[0] ?? null,
        state.coachRecommendations
      ),
    [
      state.sessions,
      state.currentPlan,
      state.diagnoses,
      state.coachRecommendations,
    ]
  );

  useEffect(() => {
    if (!hasManualCoachTagRef.current) {
      const topTag = coachRecInfo.items[0]?.tag;
      if (topTag) {
        setCoachSelectedTag(topTag);
      }
    }
  }, [coachRecInfo]);

  const todayProgress = useMemo(
    () => computeTodayProgress(state.sessions, state.currentPlan),
    [state.sessions, state.currentPlan]
  );

  const checkinSummary = useMemo(
    () =>
      computeCheckinSummary(
        state.sessions,
        state.checkins ?? {},
        state.currentPlan.daily_questions
      ),
    [state.sessions, state.checkins, state.currentPlan.daily_questions]
  );

  const pendingAnalysisCount = useMemo(
    () => selectPendingIncrementalSessions(state.sessions, state.diagnoses).length,
    [state.sessions, state.diagnoses]
  );

  const reviewQueue = useMemo(
    () => extractReviewQueue(state.sessions, state.resolvedReviewMap),
    [state.sessions, state.resolvedReviewMap]
  );

  const tagStats = useMemo(
    () => computeTagStats(flattenAttempts(state.sessions)),
    [state.sessions]
  );

  const adaptivePreferences = useMemo(
    () => state.settings.adaptivePreferences ?? DEFAULT_ADAPTIVE_PREFERENCES,
    [state.settings.adaptivePreferences]
  );

  const adaptiveProfile = useMemo(
    () =>
      resolveAdaptiveProfile(
        state.adaptiveProfile,
        state.sessions,
        state.estimatedLevel
      ),
    [state.adaptiveProfile, state.estimatedLevel, state.sessions]
  );

  const weaknessWeights = useMemo(() => {
    if (tagStats.length === 0) return undefined;
    const weights: Partial<Record<TagId, number>> = {};
    for (const stat of tagStats) {
      const score = Math.max(
        0.1,
        1.05 - stat.recentAccuracy + stat.hesitationRate * 0.45
      );
      weights[stat.tag] = score;
    }
    return weights;
  }, [tagStats]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    if (patch.networkProxy) {
      setActiveNetworkProxy(patch.networkProxy);
    }
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  }, []);

  const handleUpdateAdaptivePreferences = useCallback(
    (patch: Partial<AdaptivePreferences>) => {
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          adaptivePreferences: {
            ...(prev.settings.adaptivePreferences ?? DEFAULT_ADAPTIVE_PREFERENCES),
            ...patch,
          },
        },
      }));
    },
    []
  );

  const handleStartPlacement = useCallback(() => {
    setActiveDrill({
      mode: 'placement',
      stageName: '首次摸底测试 (L1–L6)',
      questions: generatePlacementTest(),
    });
  }, []);

  const handleStartPlanDrill = useCallback(() => {
    const count = Math.min(30, Math.max(10, state.currentPlan.daily_questions));
    setActiveDrill({
      mode: 'plan',
      stageName: state.currentPlan.stage_name,
      questions: generateWeightedSession(state.currentPlan.weights, count),
    });
  }, [state.currentPlan]);

  const handleStartAdaptiveDrill = useCallback(() => {
    const { state: initialState, firstQuestion } = createAdaptiveSession(
      adaptiveProfile,
      adaptivePreferences,
      tagStats
    );
    const scopeMeta = ADAPTIVE_SCOPE_META[adaptivePreferences.scope];
    const paceCfg = ADAPTIVE_PACE_CONFIG[adaptivePreferences.pace];
    const modeTag =
      adaptivePreferences.sessionLength === 'endless'
        ? '无尽'
        : `${adaptivePreferences.sessionLength}题`;
    setActiveDrill({
      mode: 'adaptive',
      stageName: `心流自由练 · ${scopeMeta.shortLabel} · ${paceCfg.label}(${modeTag})`,
      questions: [firstQuestion],
      adaptive: {
        initialState,
        tagStats,
      },
    });
  }, [adaptivePreferences, adaptiveProfile, tagStats]);

  const handleStartLevelDrill = useCallback(
    (level: LevelId) => {
      const info = getLevelInfo(level);
      setActiveDrill({
        mode: 'level',
        stageName: `${info.id} · ${info.title}`,
        questions: generateLevelSession(
          level,
          state.settings.defaultQuestionCount,
          undefined,
          weaknessWeights
        ),
      });
    },
    [state.settings.defaultQuestionCount, weaknessWeights]
  );

  const handleStartWeakTagsDrill = useCallback(
    (tags: TagId[], customCount?: number) => {
      if (tags.length === 0) return;
      const weights = tags.map((tag) => ({ tag, weight: 1 / tags.length }));
      const count = customCount ?? state.settings.defaultQuestionCount;
      setActiveDrill({
        mode: 'mistakes',
        stageName:
          tags.length === 1
            ? `${TAG_CATALOG[tags[0]]?.label ?? tags[0]} · 专项特训`
            : '薄弱题型定向强化',
        questions: generateWeightedSession(weights, count),
      });
    },
    [state.settings.defaultQuestionCount]
  );

  const handleStartReviewDrill = useCallback(() => {
    const questions = buildReviewQuestions(reviewQueue, 15);
    if (questions.length === 0) return;
    setActiveDrill({
      mode: 'review',
      stageName: '错题与卡顿专项消灭',
      questions,
    });
  }, [reviewQueue]);

  const handleRestartDrill = useCallback(() => {
    if (!activeDrill) return;
    if (activeDrill.mode === 'placement') {
      handleStartPlacement();
    } else if (activeDrill.mode === 'plan') {
      handleStartPlanDrill();
    } else if (activeDrill.mode === 'adaptive') {
      handleStartAdaptiveDrill();
    } else if (activeDrill.mode === 'review') {
      handleStartReviewDrill();
    } else if (activeDrill.mode === 'level') {
      const levelId = activeDrill.questions[0]?.level ?? 'L1';
      handleStartLevelDrill(levelId);
    } else {
      const tags = Array.from(
        new Set(activeDrill.questions.map((q) => q.primaryTag))
      );
      handleStartWeakTagsDrill(tags);
    }
  }, [
    activeDrill,
    handleStartAdaptiveDrill,
    handleStartLevelDrill,
    handleStartPlacement,
    handleStartPlanDrill,
    handleStartReviewDrill,
    handleStartWeakTagsDrill,
  ]);

  const handleSessionComplete = useCallback(
    (session: SessionRecord, meta?: SessionCompleteMeta) => {
      setState((prev) => {
        const nextSessions = [...prev.sessions, session];
        // Eliminate any review items answered correctly during a review drill
        let nextResolved = prev.resolvedReviewMap;
        if (session.mode === 'review') {
          nextResolved = { ...prev.resolvedReviewMap };
          for (const rec of session.records) {
            if (rec.isCorrect) {
              nextResolved[rec.expression] = rec.timestamp;
            }
          }
        }

        if (session.mode === 'placement') {
          const rec = computePlacementRecommendation(session.records);
          return {
            ...prev,
            sessions: nextSessions,
            resolvedReviewMap: nextResolved,
            placementCompleted: true,
            estimatedLevel: rec.estimatedLevel,
            currentPlan:
              prev.diagnoses.length === 0 ? rec.recommendedPlan : prev.currentPlan,
          };
        }

        if (session.mode === 'adaptive' && session.adaptiveSummary) {
          const baseProfile = resolveAdaptiveProfile(
            prev.adaptiveProfile,
            prev.sessions,
            prev.estimatedLevel
          );
          const nextAdaptiveProfile = finalizeAdaptiveProfile(
            baseProfile,
            session.adaptiveSummary,
            session.totalQuestions,
            session.finishedAt,
            meta?.adaptiveConqueredPeak
          );
          return {
            ...prev,
            sessions: nextSessions,
            resolvedReviewMap: nextResolved,
            adaptiveProfile: nextAdaptiveProfile,
          };
        }

        return {
          ...prev,
          sessions: nextSessions,
          resolvedReviewMap: nextResolved,
        };
      });
    },
    []
  );

  const handleCheckInDay = useCallback((dateKey: string, note?: string) => {
    setState((prev) => {
      const existing = prev.checkins?.[dateKey];
      const trimmedNote = note?.trim();
      return {
        ...prev,
        checkins: {
          ...(prev.checkins ?? {}),
          [dateKey]: {
            dateKey,
            checkedInAt: existing?.checkedInAt ?? Date.now(),
            ...(trimmedNote ? { note: trimmedNote.slice(0, 120) } : {}),
          },
        },
      };
    });
  }, []);

  const handleSelectProvider = useCallback((id: ProviderPresetId) => {
    setState((prev) => ({
      ...prev,
      aiConfig: {
        ...prev.aiConfig,
        activeProvider: id,
      },
    }));
  }, []);

  const handleUpdateProviderConfig = useCallback(
    (id: ProviderPresetId, patch: Partial<ProviderConfig>) => {
      setState((prev) => {
        const existing = prev.aiConfig.providers[id];
        const touchesCredentialsOrTarget =
          !('lastVerified' in patch) &&
          (('model' in patch && patch.model !== existing.model) ||
            ('baseUrl' in patch && patch.baseUrl !== existing.baseUrl) ||
            ('apiKey' in patch && patch.apiKey !== existing.apiKey));
        return {
          ...prev,
          aiConfig: {
            ...prev.aiConfig,
            providers: {
              ...prev.aiConfig.providers,
              [id]: {
                ...existing,
                ...patch,
                ...(touchesCredentialsOrTarget
                  ? { lastVerified: undefined }
                  : {}),
              },
            },
          },
        };
      });
    },
    []
  );

  const handleChangeThinkingMode = useCallback((thinkingMode: ThinkingMode) => {
    setState((prev) => {
      const activeId = prev.aiConfig.activeProvider;
      return {
        ...prev,
        aiConfig: {
          ...prev.aiConfig,
          providers: {
            ...prev.aiConfig.providers,
            [activeId]: {
              ...prev.aiConfig.providers[activeId],
              thinkingMode,
            },
          },
        },
      };
    });
  }, []);

  const handleVerifyCurrentModel =
    useCallback(async (): Promise<ConnectionTestResult> => {
      const snap = stateRef.current;
      const activeId = snap.aiConfig.activeProvider;
      const cfg = snap.aiConfig.providers[activeId];
      setVerifyingModel(true);
      try {
        const res = await testAIConnection(cfg, activeId);
        const requestedModel =
          cfg.model.trim() || getProviderMeta(activeId).defaultModel;
        setState((prev) => ({
          ...prev,
          aiConfig: {
            ...prev.aiConfig,
            providers: {
              ...prev.aiConfig.providers,
              [activeId]: {
                ...prev.aiConfig.providers[activeId],
                lastVerified: {
                  ok: res.ok,
                  testedAt: Date.now(),
                  model: requestedModel,
                  resolvedModel: res.resolvedModel,
                  latencyMs: res.latencyMs,
                  error: res.ok ? undefined : res.message,
                },
              },
            },
          },
        }));
        return res;
      } finally {
        setVerifyingModel(false);
      }
    }, []);

  const handleRunDiagnosis = useCallback(
    async (scope: DiagnosisScope = 'single', overwriteLatest = false) => {
      if (diagnosisInFlightRef.current) return;
      const snap = stateRef.current;
      const eligibility = computeDiagnosisEligibility(
        snap.sessions,
        snap.diagnoses,
        scope
      );
      if (!overwriteLatest && !eligibility.canGenerateNew) {
        setDiagnosisError(eligibility.hint);
        return;
      }

      diagnosisInFlightRef.current = true;
      setDiagnosisLoading(true);
      setDiagnosisError(null);
      setDiagnosisToast(null);
      const activeProviderAtStart = snap.aiConfig.activeProvider;

      try {
        const result = await requestAIDiagnosis(
          snap.aiConfig,
          snap.sessions,
          snap.currentPlan,
          scope,
          {
            diagnoses: snap.diagnoses,
            overwriteLatest,
          }
        );

        setState((prev) => {
          let nextDiagnoses: typeof prev.diagnoses;
          if (overwriteLatest && prev.diagnoses.length > 0) {
            const replaceIdx = prev.diagnoses.findIndex(
              (d) => (d.scope ?? 'summary') === scope
            );
            nextDiagnoses =
              replaceIdx >= 0
                ? [result, ...prev.diagnoses.filter((_, idx) => idx !== replaceIdx)]
                : [result, ...prev.diagnoses];
          } else {
            nextDiagnoses = [result, ...prev.diagnoses];
          }
          const prevCfg = prev.aiConfig.providers[activeProviderAtStart];
          return {
            ...prev,
            currentPlan: result.next_stage,
            diagnoses: nextDiagnoses,
            coachRecommendations: undefined,
            aiConfig: {
              ...prev.aiConfig,
              providers: {
                ...prev.aiConfig.providers,
                [activeProviderAtStart]: {
                  ...prevCfg,
                  lastVerified: {
                    ok: true,
                    testedAt: Date.now(),
                    model: prevCfg.model.trim() || result.model,
                    resolvedModel: result.resolvedModel,
                    latencyMs: result.latencyMs,
                  },
                },
              },
            },
          };
        });
        hasManualCoachTagRef.current = false;

        const scopeLabel = scope === 'single' ? '累计分析' : '全部复盘';
        const modelLabel = result.resolvedModel ?? result.model;
        const latencyLabel =
          typeof result.latencyMs === 'number' ? ` · ${result.latencyMs}ms` : '';
        const tokenLabel =
          typeof result.totalTokens === 'number' && result.totalTokens > 0
            ? ` · ${result.totalTokens} tok`
            : '';
        setDiagnosisToast({
          kind: 'success',
          title: overwriteLatest ? `已覆盖重算${scopeLabel}` : `AI ${scopeLabel}已完成`,
          detail: `${modelLabel}${latencyLabel}${tokenLabel}`,
        });
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'AI 诊断请求失败，请检查网络或配置';
        setDiagnosisError(message);
        setDiagnosisToast({
          kind: 'error',
          title: 'AI 分析失败',
          detail: message,
        });
      } finally {
        diagnosisInFlightRef.current = false;
        setDiagnosisLoading(false);
      }
    },
    []
  );

  const handleOpenSettings = useCallback(
    (subTab: SettingsSubTab = 'general') => {
      setSettingsSubTab(subTab);
      setActiveTab('settings');
    },
    []
  );

  const handleSelectCoachTag = useCallback((tag: TagId) => {
    hasManualCoachTagRef.current = true;
    setCoachSelectedTag(tag);
  }, []);

  const handleOpenCoachForTag = useCallback((tag: TagId) => {
    saveActiveDrillDraft(null);
    setActiveDrill(null);
    hasManualCoachTagRef.current = true;
    setCoachSelectedTag(tag);
    setCoachError(null);
    setPlanSubTab('coach');
    setActiveTab('plan');
  }, []);

  const handleRefreshCoachRecommendations = useCallback(async () => {
    if (coachRecInFlightRef.current) return;
    coachRecInFlightRef.current = true;
    setCoachRecLoading(true);
    setCoachError(null);
    const snap = stateRef.current;
    const activeProviderAtStart = snap.aiConfig.activeProvider;
    try {
      const recState = await requestAICoachRecommendations(
        snap.aiConfig,
        snap.sessions,
        snap.currentPlan,
        snap.diagnoses[0] ?? null
      );
      hasManualCoachTagRef.current = false;
      setState((prev) => {
        const prevCfg = prev.aiConfig.providers[activeProviderAtStart];
        return {
          ...prev,
          coachRecommendations: recState,
          aiConfig: {
            ...prev.aiConfig,
            providers: {
              ...prev.aiConfig.providers,
              [activeProviderAtStart]: {
                ...prevCfg,
                lastVerified: {
                  ok: true,
                  testedAt: Date.now(),
                  model: prevCfg.model.trim() || recState.model || '',
                  resolvedModel: recState.resolvedModel,
                },
              },
            },
          },
        };
      });
      if (recState.items[0]?.tag) {
        setCoachSelectedTag(recState.items[0].tag);
      }
    } catch (err) {
      setCoachError(
        err instanceof Error
          ? err.message
          : '获取 AI 推荐题型失败，请检查网络或模型配置'
      );
    } finally {
      coachRecInFlightRef.current = false;
      setCoachRecLoading(false);
    }
  }, []);

  const handleGenerateLesson = useCallback(
    async (tag: TagId, customQuestion?: string) => {
      if (coachInFlightRef.current) return;
      coachInFlightRef.current = true;
      setCoachLoading(true);
      setCoachError(null);
      const snap = stateRef.current;
      try {
        const lesson = await requestAITechniqueLesson(
          snap.aiConfig,
          tag,
          snap.sessions,
          snap.currentPlan,
          customQuestion
        );
        setState((prev) => ({
          ...prev,
          lessons: [lesson, ...(prev.lessons ?? [])].slice(0, 15),
        }));
      } catch (err) {
        setCoachError(
          err instanceof Error ? err.message : '生成 AI 技巧课程失败，请重试'
        );
      } finally {
        coachInFlightRef.current = false;
        setCoachLoading(false);
      }
    },
    []
  );

  const handleCoachFollowUp = useCallback(
    async (lessonId: string, question: string) => {
      const trimmed = question.trim();
      if (!trimmed || coachReplyInFlightRef.current) return;
      const snap = stateRef.current;
      const target = (snap.lessons ?? []).find((l) => l.id === lessonId);
      if (!target) return;

      coachReplyInFlightRef.current = true;
      setCoachReplying(true);
      setCoachError(null);

      const userMsg: CoachMessage = {
        id: `msg_${Date.now().toString(36)}_u`,
        role: 'user',
        content: trimmed,
        createdAt: Date.now(),
      };

      try {
        const replyText = await requestAICoachReply(
          snap.aiConfig,
          target,
          target.chat ?? [],
          trimmed
        );
        const assistantMsg: CoachMessage = {
          id: `msg_${Date.now().toString(36)}_a`,
          role: 'assistant',
          content: replyText,
          createdAt: Date.now(),
        };
        setState((prev) => ({
          ...prev,
          lessons: (prev.lessons ?? []).map((item) =>
            item.id === lessonId
              ? { ...item, chat: [...(item.chat ?? []), userMsg, assistantMsg] }
              : item
          ),
        }));
      } catch (err) {
        setCoachError(
          err instanceof Error ? err.message : '教练追问响应失败，请重试'
        );
      } finally {
        coachReplyInFlightRef.current = false;
        setCoachReplying(false);
      }
    },
    []
  );

  const handleExportBackup = useCallback(
    (includeKeys: boolean) => {
      const payload = createBackupPayload(state, includeKeys);
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `numa-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    },
    [state]
  );

  const handleImportBackup = useCallback((jsonText: string) => {
    setState((prev) => parseBackupPayload(jsonText, prev));
  }, []);

  const handleResetAllData = useCallback(() => {
    saveActiveDrillDraft(null);
    setDiagnosisError(null);
    setDiagnosisToast(null);
    setCoachError(null);
    hasManualCoachTagRef.current = false;
    setState((prev) => ({
      ...prev,
      sessions: [],
      diagnoses: [],
      lessons: [],
      coachRecommendations: undefined,
      currentPlan: DEFAULT_PLAN,
      placementCompleted: false,
      estimatedLevel: 'L1',
      resolvedReviewMap: {},
      checkins: {},
      adaptiveProfile: undefined,
    }));
  }, []);

  const handleFactoryReset = useCallback(() => {
    void clearAllPersistedStorage();
    setActiveDrill(null);
    setDiagnosisError(null);
    setDiagnosisToast(null);
    setCoachError(null);
    hasManualCoachTagRef.current = false;
    setState(createInitialState());
  }, []);

  const handleLoadDemoData = useCallback(() => {
    const demo = buildSampleDemoData();
    hasManualCoachTagRef.current = false;
    setState((prev) => ({
      ...prev,
      ...demo,
      coachRecommendations: undefined,
      resolvedReviewMap: {},
      adaptiveProfile: undefined,
    }));
  }, []);

  return (
    <div className="h-dvh w-full bg-[#EFEFF2] dark:bg-[#050507] overflow-hidden">
      {/* Mobile Portrait App Shell (max-w-md centered on desktop) */}
      <div className="max-w-md mx-auto h-dvh bg-[#F8F9FB] dark:bg-[#000000] sm:border-x sm:border-[#E4E4E7] sm:dark:border-[#1E1E22] relative flex flex-col overflow-hidden">
        {diagnosisToast && (
          <div className="pointer-events-none absolute inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-50 px-4">
            <div
              role={diagnosisToast.kind === 'error' ? 'alert' : 'status'}
              aria-live="polite"
              className={`pointer-events-auto numa-surface-hero rounded-2xl px-3.5 py-2.5 flex items-start gap-2.5 shadow-xl numa-pop-in border ${
                diagnosisToast.kind === 'error'
                  ? '!border-rose-500/40'
                  : '!border-emerald-500/40'
              }`}
            >
              {diagnosisToast.kind === 'error' ? (
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              )}
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  {diagnosisToast.title}
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-[#71717A] dark:text-[#A1A1AA] line-clamp-2 break-words">
                  {diagnosisToast.detail}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!activeDrill &&
                  !(activeTab === 'plan' && planSubTab === 'diagnosis') && (
                    <button
                      type="button"
                      onClick={() => {
                        setDiagnosisToast(null);
                        setPlanSubTab('diagnosis');
                        setActiveTab('plan');
                      }}
                      className="px-2.5 h-7 rounded-lg bg-[#2563EB]/10 dark:bg-[#3B82F6]/20 text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] numa-press"
                    >
                      查看
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => setDiagnosisToast(null)}
                  aria-label="关闭提示"
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[#71717A] hover:text-[#09090B] dark:hover:text-[#FAFAFA] numa-press"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {activeDrill ? (
          <DrillSession
            config={activeDrill}
            autoJudge={state.settings.autoJudge}
            soundFeedback={state.settings.soundFeedback}
            onToggleAutoJudge={() =>
              updateSettings({ autoJudge: !state.settings.autoJudge })
            }
            onComplete={handleSessionComplete}
            onDraftChange={saveActiveDrillDraft}
            onExit={() => {
              saveActiveDrillDraft(null);
              setActiveDrill(null);
            }}
            onRestart={handleRestartDrill}
            onGoToPlanDiagnosis={() => {
              saveActiveDrillDraft(null);
              setActiveDrill(null);
              setDiagnosisScope('single');
              setPlanSubTab('diagnosis');
              setActiveTab('plan');
            }}
            onOpenCoachForTag={handleOpenCoachForTag}
          />
        ) : (
          <>
            <main className="relative z-10 flex-1 min-h-0 overflow-hidden">
              <div
                className="numa-tab-panel flex flex-col"
                data-state={
                  TAB_ORDER.indexOf('train') === TAB_ORDER.indexOf(activeTab)
                    ? 'active'
                    : 'before'
                }
                aria-hidden={activeTab !== 'train'}
              >
                <TrainView
                  themePreference={state.settings.theme}
                  resolvedTheme={resolvedTheme}
                  defaultQuestionCount={state.settings.defaultQuestionCount}
                  placementCompleted={state.placementCompleted}
                  estimatedLevel={state.estimatedLevel}
                  currentPlan={state.currentPlan}
                  todayProgress={todayProgress}
                  checkinStreak={checkinSummary.currentStreak}
                  checkedInToday={checkinSummary.today.isCheckedIn}
                  reviewQueue={reviewQueue}
                  tagStats={tagStats}
                  hasAnyHistory={state.sessions.length > 0}
                  adaptiveProfile={adaptiveProfile}
                  adaptivePreferences={adaptivePreferences}
                  onToggleTheme={() =>
                    updateSettings({
                      theme: getNextThemePreference(state.settings.theme),
                    })
                  }
                  onSetQuestionCount={(defaultQuestionCount) =>
                    updateSettings({ defaultQuestionCount })
                  }
                  onUpdateAdaptivePreferences={handleUpdateAdaptivePreferences}
                  onStartPlacement={handleStartPlacement}
                  onStartPlanDrill={handleStartPlanDrill}
                  onStartAdaptiveDrill={handleStartAdaptiveDrill}
                  onStartReviewDrill={handleStartReviewDrill}
                  onStartLevelDrill={handleStartLevelDrill}
                  onStartTagDrill={(tag, count) =>
                    handleStartWeakTagsDrill([tag], count)
                  }
                  onStartWeakTagsDrill={handleStartWeakTagsDrill}
                />
              </div>

              <div
                className="numa-tab-panel flex flex-col"
                data-state={
                  activeTab === 'checkin'
                    ? 'active'
                    : TAB_ORDER.indexOf('checkin') < TAB_ORDER.indexOf(activeTab)
                      ? 'before'
                      : 'after'
                }
                aria-hidden={activeTab !== 'checkin'}
              >
                <CheckinView
                  sessions={state.sessions}
                  checkins={state.checkins ?? {}}
                  currentPlan={state.currentPlan}
                  soundFeedback={state.settings.soundFeedback}
                  isActive={activeTab === 'checkin'}
                  storageReady={storageReady}
                  onCheckInDay={handleCheckInDay}
                  onStartPlanDrill={handleStartPlanDrill}
                  onOpenPlanDiagnosis={() => {
                    setDiagnosisScope('single');
                    setPlanSubTab('diagnosis');
                    setActiveTab('plan');
                  }}
                />
              </div>

              <div
                className="numa-tab-panel flex flex-col"
                data-state={
                  activeTab === 'plan'
                    ? 'active'
                    : TAB_ORDER.indexOf('plan') < TAB_ORDER.indexOf(activeTab)
                      ? 'before'
                      : 'after'
                }
                aria-hidden={activeTab !== 'plan'}
              >
                <PlanView
                  currentPlan={state.currentPlan}
                  diagnoses={state.diagnoses}
                  sessions={state.sessions}
                  aiConfig={state.aiConfig}
                  todayProgress={todayProgress}
                  diagnosisScope={diagnosisScope}
                  onChangeDiagnosisScope={setDiagnosisScope}
                  diagnosisLoading={diagnosisLoading}
                  diagnosisError={diagnosisError}
                  verifyingModel={verifyingModel}
                  activeSubTab={planSubTab}
                  onChangeSubTab={setPlanSubTab}
                  coachSelectedTag={coachSelectedTag}
                  onSelectCoachTag={handleSelectCoachTag}
                  coachRecommendationsInfo={coachRecInfo}
                  coachRecLoading={coachRecLoading}
                  onRefreshCoachRecommendations={
                    handleRefreshCoachRecommendations
                  }
                  lessons={state.lessons ?? []}
                  coachLoading={coachLoading}
                  coachReplying={coachReplying}
                  coachError={coachError}
                  onGenerateLesson={handleGenerateLesson}
                  onSendCoachFollowUp={handleCoachFollowUp}
                  onStartTagDrill={(tag, count) =>
                    handleStartWeakTagsDrill([tag], count)
                  }
                  onStartPlacement={handleStartPlacement}
                  onStartPlanDrill={handleStartPlanDrill}
                  onRunDiagnosis={handleRunDiagnosis}
                  onVerifyCurrentModel={handleVerifyCurrentModel}
                  onChangeThinkingMode={handleChangeThinkingMode}
                  onOpenSettings={() => handleOpenSettings('ai')}
                />
              </div>

              <div
                className="numa-tab-panel flex flex-col"
                data-state={
                  activeTab === 'stats'
                    ? 'active'
                    : TAB_ORDER.indexOf('stats') < TAB_ORDER.indexOf(activeTab)
                      ? 'before'
                      : 'after'
                }
                aria-hidden={activeTab !== 'stats'}
              >
                <StatsView
                  sessions={state.sessions}
                  estimatedLevel={state.estimatedLevel}
                  theme={resolvedTheme}
                  reviewQueue={reviewQueue}
                  onStartPlacement={handleStartPlacement}
                  onStartReviewDrill={handleStartReviewDrill}
                  onStartWeakTagsDrill={handleStartWeakTagsDrill}
                  onOpenCoachForTag={handleOpenCoachForTag}
                  onLoadDemoData={handleLoadDemoData}
                />
              </div>

              <div
                className="numa-tab-panel flex flex-col"
                data-state={
                  TAB_ORDER.indexOf('settings') === TAB_ORDER.indexOf(activeTab)
                    ? 'active'
                    : 'after'
                }
                aria-hidden={activeTab !== 'settings'}
              >
                <SettingsView
                  settings={state.settings}
                  resolvedTheme={resolvedTheme}
                  aiConfig={state.aiConfig}
                  sessionCount={state.sessions.length}
                  isVisible={activeTab === 'settings'}
                  activeSubTab={settingsSubTab}
                  onChangeSubTab={setSettingsSubTab}
                  onUpdateSettings={updateSettings}
                  onSelectProvider={handleSelectProvider}
                  onUpdateProviderConfig={handleUpdateProviderConfig}
                  onExportBackup={handleExportBackup}
                  onImportBackup={handleImportBackup}
                  onResetAllData={handleResetAllData}
                  onFactoryReset={handleFactoryReset}
                />
              </div>
            </main>

            <BottomNav
              activeTab={activeTab}
              onChange={setActiveTab}
              planDot={
                diagnosisLoading
                  ? 'loading'
                  : diagnosisError
                    ? 'error'
                    : diagnosisToast?.kind === 'success'
                      ? 'ready'
                      : null
              }
              pendingAnalysisCount={pendingAnalysisCount}
              checkedInToday={checkinSummary.today.isCheckedIn}
              statsReviewCount={reviewQueue.length}
            />
          </>
        )}
      </div>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AIDiagnosisResult,
  AppSettings,
  LevelId,
  NumaState,
  ProviderConfig,
  ProviderPresetId,
  SessionRecord,
  TabId,
  TagId,
  ThinkingMode,
} from './types/numa';
import {
  buildSampleDemoData,
  createBackupPayload,
  DEFAULT_PLAN,
  loadNumaState,
  parseBackupPayload,
  saveNumaState,
} from './engine/storage';
import {
  generateLevelSession,
  generatePlacementTest,
  generateWeightedSession,
} from './engine/mathEngine';
import {
  buildReviewQuestions,
  computePlacementRecommendation,
  computeTodayProgress,
  extractReviewQueue,
} from './engine/analytics';
import { getLevelInfo } from './engine/tagCatalog';
import { BottomNav } from './components/BottomNav';
import { DrillSession, type ActiveDrillConfig } from './components/DrillSession';
import { TrainView } from './components/TrainView';
import { PlanView } from './components/PlanView';
import { StatsView } from './components/StatsView';
import { SettingsView } from './components/SettingsView';

export default function App() {
  const [state, setState] = useState<NumaState>(() => loadNumaState());
  const [activeTab, setActiveTab] = useState<TabId>('train');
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
    return null;
  });

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (state.settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [state.settings.theme]);

  // Persist to localStorage on every state update
  useEffect(() => {
    saveNumaState(state);
  }, [state]);

  // Native mobile behavior: always start at the top when switching tabs or drill screens
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [activeTab, activeDrill]);

  const todayProgress = useMemo(
    () => computeTodayProgress(state.sessions, state.currentPlan),
    [state.sessions, state.currentPlan]
  );

  const reviewQueue = useMemo(
    () => extractReviewQueue(state.sessions, state.resolvedReviewMap),
    [state.sessions, state.resolvedReviewMap]
  );

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  }, []);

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

  const handleStartLevelDrill = useCallback(
    (level: LevelId) => {
      const info = getLevelInfo(level);
      setActiveDrill({
        mode: 'level',
        stageName: `${info.id} · ${info.title}`,
        questions: generateLevelSession(
          level,
          state.settings.defaultQuestionCount
        ),
      });
    },
    [state.settings.defaultQuestionCount]
  );

  const handleStartWeakTagsDrill = useCallback(
    (tags: TagId[]) => {
      if (tags.length === 0) return;
      const weights = tags.map((tag) => ({ tag, weight: 1 / tags.length }));
      setActiveDrill({
        mode: 'mistakes',
        stageName: '薄弱题型定向强化',
        questions: generateWeightedSession(
          weights,
          state.settings.defaultQuestionCount
        ),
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
    handleStartLevelDrill,
    handleStartPlacement,
    handleStartPlanDrill,
    handleStartReviewDrill,
    handleStartWeakTagsDrill,
  ]);

  const handleSessionComplete = useCallback((session: SessionRecord) => {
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
      return {
        ...prev,
        sessions: nextSessions,
        resolvedReviewMap: nextResolved,
      };
    });
  }, []);

  const handleApplyDiagnosis = useCallback((result: AIDiagnosisResult) => {
    setState((prev) => ({
      ...prev,
      currentPlan: result.next_stage,
      diagnoses: [result, ...prev.diagnoses],
    }));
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
      setState((prev) => ({
        ...prev,
        aiConfig: {
          ...prev.aiConfig,
          providers: {
            ...prev.aiConfig.providers,
            [id]: {
              ...prev.aiConfig.providers[id],
              ...patch,
            },
          },
        },
      }));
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
    setState((prev) => ({
      ...prev,
      sessions: [],
      diagnoses: [],
      currentPlan: DEFAULT_PLAN,
      placementCompleted: false,
      estimatedLevel: 'L1',
      resolvedReviewMap: {},
    }));
  }, []);

  const handleLoadDemoData = useCallback(() => {
    const demo = buildSampleDemoData();
    setState((prev) => ({
      ...prev,
      ...demo,
      resolvedReviewMap: {},
    }));
  }, []);

  return (
    <div className="min-h-dvh w-full bg-[#F4F4F5] dark:bg-[#09090B]">
      {/* Mobile Portrait App Shell (max-w-md centered on desktop) */}
      <div className="max-w-md mx-auto min-h-dvh bg-[#FAFAFA] dark:bg-[#000000] sm:border-x sm:border-[#EAEAEA] sm:dark:border-[#27272A] relative">
        {activeDrill ? (
          <DrillSession
            config={activeDrill}
            autoJudge={state.settings.autoJudge}
            soundFeedback={state.settings.soundFeedback}
            onToggleAutoJudge={() =>
              updateSettings({ autoJudge: !state.settings.autoJudge })
            }
            onComplete={handleSessionComplete}
            onExit={() => setActiveDrill(null)}
            onRestart={handleRestartDrill}
            onGoToPlanDiagnosis={() => {
              setActiveDrill(null);
              setActiveTab('plan');
            }}
          />
        ) : (
          <>
            <main className="min-h-dvh">
              {activeTab === 'train' && (
                <TrainView
                  theme={state.settings.theme}
                  defaultQuestionCount={state.settings.defaultQuestionCount}
                  placementCompleted={state.placementCompleted}
                  estimatedLevel={state.estimatedLevel}
                  currentPlan={state.currentPlan}
                  todayProgress={todayProgress}
                  reviewQueue={reviewQueue}
                  hasAnyHistory={state.sessions.length > 0}
                  onToggleTheme={() =>
                    updateSettings({
                      theme:
                        state.settings.theme === 'dark' ? 'light' : 'dark',
                    })
                  }
                  onSetQuestionCount={(defaultQuestionCount) =>
                    updateSettings({ defaultQuestionCount })
                  }
                  onStartPlacement={handleStartPlacement}
                  onStartPlanDrill={handleStartPlanDrill}
                  onStartReviewDrill={handleStartReviewDrill}
                  onStartLevelDrill={handleStartLevelDrill}
                />
              )}

              {activeTab === 'plan' && (
                <PlanView
                  currentPlan={state.currentPlan}
                  diagnoses={state.diagnoses}
                  sessions={state.sessions}
                  aiConfig={state.aiConfig}
                  todayProgress={todayProgress}
                  onStartPlacement={handleStartPlacement}
                  onStartPlanDrill={handleStartPlanDrill}
                  onApplyDiagnosis={handleApplyDiagnosis}
                  onChangeThinkingMode={handleChangeThinkingMode}
                  onOpenSettings={() => setActiveTab('settings')}
                />
              )}

              {activeTab === 'stats' && (
                <StatsView
                  sessions={state.sessions}
                  estimatedLevel={state.estimatedLevel}
                  theme={state.settings.theme}
                  reviewQueue={reviewQueue}
                  onStartPlacement={handleStartPlacement}
                  onStartReviewDrill={handleStartReviewDrill}
                  onStartWeakTagsDrill={handleStartWeakTagsDrill}
                  onLoadDemoData={handleLoadDemoData}
                />
              )}

              {activeTab === 'settings' && (
                <SettingsView
                  settings={state.settings}
                  aiConfig={state.aiConfig}
                  sessionCount={state.sessions.length}
                  onUpdateSettings={updateSettings}
                  onSelectProvider={handleSelectProvider}
                  onUpdateProviderConfig={handleUpdateProviderConfig}
                  onExportBackup={handleExportBackup}
                  onImportBackup={handleImportBackup}
                  onResetAllData={handleResetAllData}
                />
              )}
            </main>

            <BottomNav activeTab={activeTab} onChange={setActiveTab} />
          </>
        )}
      </div>
    </div>
  );
}

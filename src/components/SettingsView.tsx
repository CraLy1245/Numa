import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Database,
  Download,
  Eye,
  EyeOff,
  Info,
  Loader2,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Wifi,
} from 'lucide-react';
import type {
  AIConfig,
  AppSettings,
  NetworkProxyMode,
  NetworkProxySettings,
  ProviderConfig,
  ProviderPresetId,
  ResolvedTheme,
  SettingsSubTab,
  ThinkingMode,
} from '../types/numa';
import {
  describeThinkingBehavior,
  diagnoseProviderNetwork,
  fetchProviderModels,
  getProviderMeta,
  getThinkingOptionsForModel,
  isGeminiNativeProvider,
  PROVIDER_PRESETS,
  resolveEffectiveThinkingMode,
  testAIConnection,
  type ConnectionTestResult,
  type FetchModelsResult,
  type NetworkDiagnosticReport,
} from '../engine/aiService';
import { playFeedbackTone } from '../engine/sound';
import { triggerHaptic } from '../engine/haptics';
import { PagedViewport } from './PagedViewport';
import { SegmentedPager } from './SegmentedPager';

interface SettingsViewProps {
  settings: AppSettings;
  resolvedTheme: ResolvedTheme;
  aiConfig: AIConfig;
  sessionCount: number;
  isVisible?: boolean;
  activeSubTab: SettingsSubTab;
  onChangeSubTab: (tab: SettingsSubTab) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSelectProvider: (id: ProviderPresetId) => void;
  onUpdateProviderConfig: (
    id: ProviderPresetId,
    patch: Partial<ProviderConfig>
  ) => void;
  onExportBackup: (includeKeys: boolean) => void;
  onImportBackup: (jsonText: string) => void;
  onResetAllData: () => void;
  onFactoryReset: () => void;
}

const SETTINGS_PAGES: SettingsSubTab[] = ['general', 'ai', 'network', 'data'];

export function SettingsView({
  settings,
  resolvedTheme,
  aiConfig,
  sessionCount,
  isVisible = true,
  activeSubTab,
  onChangeSubTab,
  onUpdateSettings,
  onSelectProvider,
  onUpdateProviderConfig,
  onExportBackup,
  onImportBackup,
  onResetAllData,
  onFactoryReset,
}: SettingsViewProps) {
  const activeId = aiConfig.activeProvider;
  const activeMeta = getProviderMeta(activeId);
  const activeCfg = aiConfig.providers[activeId];
  const fetchedModels = activeCfg.fetchedModels ?? [];
  const activeModel = activeCfg.model.trim() || activeMeta.defaultModel;
  const effectiveBaseUrl =
    activeCfg.baseUrl.trim() || activeMeta.defaultBaseUrl;
  const isCustomBaseUrl =
    activeId === 'custom' ||
    activeCfg.baseUrl.trim() !== activeMeta.defaultBaseUrl;
  const useGeminiNative = isGeminiNativeProvider(activeId, effectiveBaseUrl);

  const [showKey, setShowKey] = useState(false);
  const [providerListOpen, setProviderListOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(() => isCustomBaseUrl);
  const [modelHintOpen, setModelHintOpen] = useState(false);

  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchResult, setFetchResult] = useState<FetchModelsResult | null>(
    null
  );
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(
    null
  );
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagReport, setDiagReport] = useState<NetworkDiagnosticReport | null>(
    null
  );
  const [includeKeysInBackup, setIncludeKeysInBackup] = useState(false);
  const [backupNotice, setBackupNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmFactoryReset, setConfirmFactoryReset] = useState(false);

  const proxyCfg: NetworkProxySettings = settings.networkProxy ?? {
    mode: 'auto',
    host: '127.0.0.1',
    port: 3066,
    protocol: 'http',
  };

  const updateProxy = (patch: Partial<NetworkProxySettings>) => {
    setDiagReport(null);
    setTestResult(null);
    onUpdateSettings({
      networkProxy: { ...proxyCfg, ...patch },
    });
  };

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const manualAbortRef = useRef<AbortController | null>(null);

  const lastAutoFetchSigRef = useRef<string>(
    fetchedModels.length > 0 && activeCfg.apiKey.trim().length > 0
      ? `${activeId}::${effectiveBaseUrl}::${activeCfg.apiKey.trim()}`
      : ''
  );

  const latestCfgRef = useRef(activeCfg);
  latestCfgRef.current = activeCfg;

  const thinkingOptions = useMemo(
    () =>
      getThinkingOptionsForModel(
        activeId,
        activeCfg.model,
        effectiveBaseUrl
      ),
    [activeId, activeCfg.model, effectiveBaseUrl]
  );

  const effectiveThinkingMode: ThinkingMode = useMemo(
    () =>
      resolveEffectiveThinkingMode(
        activeId,
        activeCfg.model,
        activeCfg.thinkingMode,
        effectiveBaseUrl
      ),
    [activeId, activeCfg.model, activeCfg.thinkingMode, effectiveBaseUrl]
  );

  const thinkingInfo = useMemo(
    () =>
      describeThinkingBehavior(
        activeId,
        activeCfg.model,
        effectiveThinkingMode,
        effectiveBaseUrl
      ),
    [activeId, activeCfg.model, effectiveThinkingMode, effectiveBaseUrl]
  );

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return fetchedModels;
    return fetchedModels.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        (m.displayName && m.displayName.toLowerCase().includes(q))
    );
  }, [fetchedModels, modelSearch]);

  const modelNotInFetchedList =
    fetchedModels.length > 0 &&
    activeCfg.model.trim().length > 0 &&
    !fetchedModels.some((m) => m.id === activeCfg.model.trim());

  const runModelFetch = useCallback(
    async (
      targetProvider: ProviderPresetId,
      targetConfig: ProviderConfig,
      signal?: AbortSignal,
      autoOpenOnSuccess = false
    ) => {
      setFetchingModels(true);
      setFetchResult(null);
      const res = await fetchProviderModels(
        targetProvider,
        targetConfig,
        signal
      );
      if (signal?.aborted) {
        setFetchingModels(false);
        return;
      }
      setFetchingModels(false);
      setFetchResult(res);

      if (res.ok && res.models.length > 0) {
        const shouldFillEmptyModel = !targetConfig.model.trim();
        onUpdateProviderConfig(targetProvider, {
          fetchedModels: res.models,
          ...(shouldFillEmptyModel ? { model: res.models[0].id } : {}),
        });
        if (autoOpenOnSuccess) {
          setModelPickerOpen(true);
        }
      }
    },
    [onUpdateProviderConfig]
  );

  useEffect(() => {
    return () => {
      manualAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    const trimmedKey = activeCfg.apiKey.trim();
    if (
      activeId === 'doubao' ||
      trimmedKey.length < 16 ||
      !/^https?:\/\//i.test(effectiveBaseUrl)
    ) {
      return;
    }

    const sig = `${activeId}::${effectiveBaseUrl}::${trimmedKey}`;
    if (lastAutoFetchSigRef.current === sig) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      lastAutoFetchSigRef.current = sig;
      void runModelFetch(activeId, latestCfgRef.current, controller.signal, false);
    }, 750);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeId, activeCfg.apiKey, effectiveBaseUrl, isVisible, runModelFetch]);

  const handleSelectProvider = (id: ProviderPresetId) => {
    manualAbortRef.current?.abort();
    onSelectProvider(id);
    setProviderListOpen(false);
    setModelPickerOpen(false);
    setModelSearch('');
    setTestResult(null);
    setFetchResult(null);

    const nextMeta = getProviderMeta(id);
    const nextCfg = aiConfig.providers[id];
    const nextBase = nextCfg.baseUrl.trim() || nextMeta.defaultBaseUrl;
    const nextModels = nextCfg.fetchedModels ?? [];
    setAdvancedOpen(
      id === 'custom' || nextCfg.baseUrl.trim() !== nextMeta.defaultBaseUrl
    );
    if (nextModels.length > 0 && nextCfg.apiKey.trim().length > 0) {
      lastAutoFetchSigRef.current = `${id}::${nextBase}::${nextCfg.apiKey.trim()}`;
    } else {
      lastAutoFetchSigRef.current = '';
    }
  };

  const handleManualFetchModels = () => {
    manualAbortRef.current?.abort();
    const controller = new AbortController();
    manualAbortRef.current = controller;
    const sig = `${activeId}::${effectiveBaseUrl}::${activeCfg.apiKey.trim()}`;
    lastAutoFetchSigRef.current = sig;
    void runModelFetch(activeId, activeCfg, controller.signal, true);
  };

  const handleResetPreset = () => {
    onUpdateProviderConfig(activeId, {
      baseUrl: activeMeta.defaultBaseUrl,
      model: activeMeta.defaultModel,
    });
    setTestResult(null);
    setDiagReport(null);
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    const requestedModel = activeModel;
    const result = await testAIConnection(activeCfg, activeId);
    onUpdateProviderConfig(activeId, {
      lastVerified: {
        ok: result.ok,
        testedAt: Date.now(),
        model: requestedModel,
        resolvedModel: result.resolvedModel,
        latencyMs: result.latencyMs,
        error: result.ok ? undefined : result.message,
      },
    });
    setTestResult(result);
    setTesting(false);
  };

  const handleRunNetworkDiag = async () => {
    setDiagnosing(true);
    setDiagReport(null);
    try {
      const report = await diagnoseProviderNetwork(activeId, activeCfg, proxyCfg);
      setDiagReport(report);
    } finally {
      setDiagnosing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        onImportBackup(String(reader.result ?? ''));
        setBackupNotice({ ok: true, text: 'JSON 备份导入成功，数据已同步恢复' });
      } catch (err) {
        setBackupNotice({
          ok: false,
          text: err instanceof Error ? err.message : '导入失败',
        });
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const appVersion =
    typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.2.12';

  const aiTabDot =
    activeCfg.lastVerified && activeCfg.lastVerified.model === activeModel
      ? activeCfg.lastVerified.ok
        ? 'emerald'
        : 'rose'
      : undefined;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Merged Single-Row Header: Segmented Pager */}
      <header className="shrink-0 numa-px pt-safe pb-2">
        <SegmentedPager
          size="sm"
          ariaLabel="设置功能分页切换"
          value={activeSubTab}
          onChange={onChangeSubTab}
          items={[
            { id: 'general', label: '常规', icon: SlidersHorizontal },
            { id: 'ai', label: 'AI 模型', icon: Sparkles, dot: aiTabDot },
            { id: 'network', label: '网络', icon: Wifi },
            { id: 'data', label: '数据', icon: Database },
          ]}
        />
      </header>

      {/* Paginated Viewport */}
      <PagedViewport
        activeIndex={SETTINGS_PAGES.indexOf(activeSubTab)}
        pageCount={SETTINGS_PAGES.length}
        pageKey={activeSubTab}
        onChangeIndex={(idx) => onChangeSubTab(SETTINGS_PAGES[idx])}
        contentClassName="numa-vp-content"
        pages={[
          {
            key: 'general',
            render: () => (
              <>
                <section className="numa-surface rounded-2xl divide-y divide-[#EAEAEA] dark:divide-white/[0.06]">
                  <div className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
                        界面外观
                      </div>
                      <div className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                        {settings.theme === 'system'
                          ? `跟随系统自动切换（当前${resolvedTheme === 'dark' ? '纯黑' : '浅色'}）`
                          : '支持跟随系统、浅色或 OLED 纯黑'}
                      </div>
                    </div>
                    <div className="w-[148px] shrink-0" data-no-swipe="true">
                      <SegmentedPager
                        size="sm"
                        ariaLabel="界面外观切换"
                        value={settings.theme}
                        onChange={(theme) => onUpdateSettings({ theme })}
                        items={[
                          { id: 'system', label: '自动' },
                          { id: 'light', label: '浅色' },
                          { id: 'dark', label: '纯黑' },
                        ]}
                      />
                    </div>
                  </div>

                  <div className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
                        自动判定切题
                      </div>
                      <div className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                        输入匹配答案后毫秒级闪绿进入下一题
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.autoJudge}
                      aria-label="切换自动判定模式"
                      onClick={() =>
                        onUpdateSettings({ autoJudge: !settings.autoJudge })
                      }
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors duration-200 shrink-0 ${
                        settings.autoJudge
                          ? 'bg-[#2563EB]'
                          : 'bg-[#D4D4D8] dark:bg-[#3F3F46]'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-out ${
                          settings.autoJudge ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
                        按键音效
                      </div>
                      <div className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                        增强机械按键音、界面微触音与答对/答错提示音
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      data-numa-feedback="custom"
                      aria-checked={settings.soundFeedback}
                      aria-label="切换按键轻音反馈"
                      onClick={() => {
                        const nextEnabled = !settings.soundFeedback;
                        onUpdateSettings({ soundFeedback: nextEnabled });
                        if (nextEnabled) {
                          playFeedbackTone('tap', true);
                          triggerHaptic('light');
                        } else {
                          triggerHaptic('selection');
                        }
                      }}
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors duration-200 shrink-0 ${
                        settings.soundFeedback
                          ? 'bg-[#2563EB]'
                          : 'bg-[#D4D4D8] dark:bg-[#3F3F46]'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-out ${
                          settings.soundFeedback ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

              <div className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
                    自由练默认题量
                  </div>
                  <div className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                    单组阶梯专项出题数量
                  </div>
                </div>
                <div className="w-[132px] shrink-0" data-no-swipe="true">
                  <SegmentedPager
                    size="sm"
                    ariaLabel="自由练默认题量"
                    value={String(settings.defaultQuestionCount)}
                    onChange={(v) =>
                      onUpdateSettings({ defaultQuestionCount: Number(v) })
                    }
                    items={[
                      { id: '10', label: '10' },
                      { id: '15', label: '15' },
                      { id: '20', label: '20' },
                    ]}
                  />
                </div>
              </div>
            </section>

            <section className="numa-surface rounded-2xl p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  本地出题引擎 · 零云端依赖
                </div>
                <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                  全部答题轨迹与 API Key 均仅存本地设备
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-[#F4F5F8] dark:bg-white/[0.06] text-[11px] font-num text-[#52525B] dark:text-[#A1A1AA] shrink-0">
                v{appVersion}
              </span>
            </section>
              </>
            ),
          },
          {
            key: 'ai',
            render: () => (
              <section className="shrink-0 numa-surface rounded-2xl numa-card-pad-sm space-y-2.5">
                {/* Inline Provider Selector Row */}
                <div className="space-y-1.5">
                  <div className="grid grid-cols-[56px_1fr] items-center gap-2">
                    <span className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                      服务商
                    </span>
                    <button
                      type="button"
                      onClick={() => setProviderListOpen((v) => !v)}
                      aria-expanded={providerListOpen}
                      className="w-full h-9 px-3 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#F4F5F8] dark:bg-[#131317] flex items-center justify-between gap-2 text-left hover:border-[#D4D4D8] dark:hover:border-white/[0.14] transition-colors"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            activeCfg.apiKey.trim()
                              ? 'bg-emerald-500'
                              : 'bg-[#D4D4D8] dark:bg-[#3F3F46]'
                          }`}
                        />
                        <span className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                          {activeMeta.name}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-black/[0.05] dark:bg-white/[0.08] text-[9.5px] font-medium text-[#52525B] dark:text-[#A1A1AA] shrink-0">
                          {useGeminiNative ? '原生' : 'OpenAI'}
                        </span>
                      </div>
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-[#71717A] shrink-0 transition-transform duration-200 ease-out ${
                          providerListOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>

                  <div className="numa-collapse" data-open={providerListOpen}>
                    <div className="numa-collapse-inner">
                      <div
                        className="grid grid-cols-2 gap-1.5 pt-1"
                        role="radiogroup"
                        aria-label="选择 AI 模型厂商预设"
                      >
                        {PROVIDER_PRESETS.map((preset) => {
                          const isSelected = preset.id === activeId;
                          const configured =
                            aiConfig.providers[preset.id].apiKey.trim().length > 0;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              onClick={() => handleSelectProvider(preset.id)}
                              className={`px-2.5 py-1.5 rounded-xl border text-left transition-colors ${
                                isSelected
                                  ? 'border-[#18181B] dark:border-[#FAFAFA] bg-[#F4F5F8] dark:bg-white/[0.06]'
                                  : 'border-[#EAEAEA] dark:border-white/[0.08] bg-transparent hover:bg-[#FAFAFA] dark:hover:bg-white/[0.03]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                                  {preset.shortName}
                                </span>
                                {configured && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                                )}
                              </div>
                              <div className="text-[10.5px] text-[#71717A] dark:text-[#A1A1AA] truncate font-num">
                                {aiConfig.providers[preset.id].model ||
                                  preset.defaultModel ||
                                  '自定义'}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Inline API Key Row */}
                <div className="grid grid-cols-[56px_1fr] items-center gap-2">
                  <label
                    htmlFor="numa-api-key"
                    className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] whitespace-nowrap"
                  >
                    API Key
                  </label>
                  <div className="relative flex items-center min-w-0">
                    <input
                      id="numa-api-key"
                      type={showKey ? 'text' : 'password'}
                      value={activeCfg.apiKey}
                      onChange={(e) => {
                        setTestResult(null);
                        onUpdateProviderConfig(activeId, { apiKey: e.target.value });
                      }}
                      placeholder={
                        activeId === 'gemini'
                          ? 'Google AI Studio Key'
                          : '输入 API Key（仅存本地）'
                      }
                      autoComplete="off"
                      className="w-full h-9 pl-3 pr-9 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#F4F5F8] dark:bg-[#131317] text-xs font-num text-[#09090B] dark:text-[#FAFAFA] focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      aria-label={showKey ? '隐藏 API Key' : '明文显示 API Key'}
                      className="absolute right-0.5 w-8 h-8 flex items-center justify-center text-[#71717A] hover:text-[#09090B] dark:hover:text-[#FAFAFA]"
                    >
                      {showKey ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Inline Model Row + Refresh / Info Icons */}
                <div className="space-y-1.5">
                  <div className="grid grid-cols-[56px_1fr] items-center gap-2">
                    <label
                      htmlFor="numa-model-name"
                      className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] whitespace-nowrap"
                    >
                      模型名
                    </label>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <div className="relative flex items-center flex-1 min-w-0">
                        <input
                          id="numa-model-name"
                          type="text"
                          value={activeCfg.model}
                          onChange={(e) => {
                            setTestResult(null);
                            onUpdateProviderConfig(activeId, { model: e.target.value });
                          }}
                          placeholder={activeMeta.modelPlaceholder}
                          className={`w-full h-9 pl-3 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#F4F5F8] dark:bg-[#131317] text-xs font-num text-[#09090B] dark:text-[#FAFAFA] focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                            fetchedModels.length > 0 ? 'pr-8' : 'pr-2.5'
                          }`}
                        />
                        {fetchedModels.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setModelPickerOpen((v) => !v)}
                            aria-expanded={modelPickerOpen}
                            aria-label="展开已抓取模型列表"
                            className="absolute right-0.5 w-7 h-7 flex items-center justify-center rounded-lg text-[#71717A] hover:text-[#09090B] dark:hover:text-[#FAFAFA]"
                          >
                            <ChevronDown
                              className={`w-3.5 h-3.5 transition-transform duration-200 ease-out ${
                                modelPickerOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={fetchingModels}
                        onClick={handleManualFetchModels}
                        title={
                          fetchedModels.length > 0
                            ? `刷新模型列表 (${fetchedModels.length})`
                            : '抓取可用模型列表'
                        }
                        aria-label="抓取模型"
                        className="w-8 h-9 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#F4F5F8] dark:bg-[#131317] flex items-center justify-center text-[#2563EB] dark:text-[#60A5FA] shrink-0 disabled:opacity-50 numa-press"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${fetchingModels ? 'animate-spin' : ''}`}
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => setModelHintOpen((v) => !v)}
                        aria-expanded={modelHintOpen}
                        aria-label="查看模型与协议说明"
                        className={`w-8 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors numa-press ${
                          modelHintOpen
                            ? 'border-[#2563EB]/50 bg-[#EFF6FF] dark:bg-[#1E3A8A]/25 text-[#2563EB] dark:text-[#60A5FA]'
                            : 'border-[#EAEAEA] dark:border-white/[0.08] bg-[#F4F5F8] dark:bg-[#131317] text-[#71717A] dark:text-[#A1A1AA]'
                        }`}
                      >
                        <Info className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div
                    className="numa-collapse"
                    data-open={modelPickerOpen && fetchedModels.length > 0}
                  >
                    <div className="numa-collapse-inner">
                      <div className="rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#F4F5F8] dark:bg-[#131317] overflow-hidden">
                        {fetchedModels.length > 6 && (
                          <div className="p-2 border-b border-[#EAEAEA] dark:border-white/[0.06] flex items-center gap-2">
                            <Search className="w-3.5 h-3.5 text-[#A1A1AA] shrink-0" />
                            <input
                              type="text"
                              value={modelSearch}
                              onChange={(e) => setModelSearch(e.target.value)}
                              placeholder="筛选已抓取模型..."
                              className="w-full bg-transparent text-xs text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#A1A1AA] focus:outline-none"
                            />
                          </div>
                        )}

                        <div className="max-h-40 overflow-y-auto numa-scroll divide-y divide-[#EAEAEA] dark:divide-white/[0.06]">
                          {filteredModels.length === 0 ? (
                            <div className="py-3 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
                              未匹配到模型，可在上方输入框手动指定
                            </div>
                          ) : (
                            filteredModels.map((m) => {
                              const isCurrent = m.id === activeCfg.model.trim();
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => {
                                    onUpdateProviderConfig(activeId, { model: m.id });
                                    setModelPickerOpen(false);
                                    setTestResult(null);
                                  }}
                                  className={`w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left transition-colors ${
                                    isCurrent
                                      ? 'bg-white dark:bg-[#1C1C22]'
                                      : 'hover:bg-white/70 dark:hover:bg-[#1C1C22]/60'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-xs font-medium font-num text-[#09090B] dark:text-[#FAFAFA] truncate">
                                        {m.id}
                                      </span>
                                      {m.supportsThinking && (
                                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#3B82F6]/15 dark:text-[#60A5FA] text-[10px] font-medium shrink-0">
                                          <Sparkles className="w-2.5 h-2.5" />
                                          思考
                                        </span>
                                      )}
                                    </div>
                                    {m.displayName && m.displayName !== m.id && (
                                      <div className="text-[10.5px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                                        {m.displayName}
                                      </div>
                                    )}
                                  </div>
                                  {isCurrent && (
                                    <Check className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                                  )}
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {modelNotInFetchedList && (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#EAEAEA] dark:border-white/[0.07] text-[11px]">
                      <span className="text-[#71717A] dark:text-[#A1A1AA] truncate">
                        不在已抓取列表中
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateProviderConfig(activeId, {
                            model: fetchedModels[0].id,
                          });
                          setTestResult(null);
                        }}
                        className="font-num font-medium text-[#2563EB] dark:text-[#60A5FA] shrink-0 hover:underline"
                      >
                        改用 {fetchedModels[0].id}
                      </button>
                    </div>
                  )}

                  {fetchResult && (
                    <p
                      className={`text-[11px] leading-snug ${
                        fetchResult.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fetchResult.message}
                    </p>
                  )}

                  {modelHintOpen && (
                    <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] px-2.5 py-2 text-[11px] text-[#52525B] dark:text-[#A1A1AA] leading-relaxed numa-pop-in">
                      {activeMeta.hint}（密钥仅存本地设备，支持 Google AI Studio 原生直连与 OpenAI 兼容协议。）
                    </div>
                  )}
                </div>

                {/* Collapsible Advanced Settings (Thinking Depth + Base URL) */}
                <div className="pt-1.5 border-t border-[#EAEAEA] dark:border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => setAdvancedOpen((v) => !v)}
                    aria-expanded={advancedOpen}
                    className="w-full py-1 flex items-center justify-between gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] transition-colors"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="shrink-0">高级设置</span>
                      <span className="px-1.5 py-0.5 rounded bg-[#F4F5F8] dark:bg-white/[0.06] text-[10px] font-num truncate max-w-[140px]">
                        {thinkingInfo.badge}
                      </span>
                      {isCustomBaseUrl && activeId !== 'custom' && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F4F4F5] dark:bg-white/[0.06] text-[10px] shrink-0">
                          已改地址
                        </span>
                      )}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ease-out ${
                        advancedOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  <div className="numa-collapse" data-open={advancedOpen}>
                    <div className="numa-collapse-inner">
                      <div className="pt-2 pb-1 space-y-2.5">
                        {/* Thinking Depth moved here (daily entry is on Diagnosis chip bar) */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA]">
                              思考深度 (Thinking)
                            </span>
                            <span className="text-[10.5px] font-num text-[#71717A] dark:text-[#A1A1AA] truncate max-w-[160px]">
                              {thinkingInfo.badge}
                            </span>
                          </div>

                          <div data-no-swipe="true">
                            <SegmentedPager
                              size="sm"
                              ariaLabel="模型思考深度"
                              value={effectiveThinkingMode}
                              onChange={(val) => {
                                setTestResult(null);
                                onUpdateProviderConfig(activeId, { thinkingMode: val });
                              }}
                              items={thinkingOptions.map((opt) => ({
                                id: opt.value,
                                label: thinkingOptions.length >= 6 ? opt.shortLabel : opt.label,
                              }))}
                            />
                          </div>

                          <p className="text-[10.5px] text-[#71717A] dark:text-[#A1A1AA] leading-snug">
                            {thinkingInfo.hint}
                          </p>
                        </div>

                        <div className="space-y-1.5 pt-2 border-t border-[#EAEAEA] dark:border-white/[0.06]">
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor="numa-base-url"
                              className="text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA]"
                            >
                              Base URL
                            </label>
                            {activeId !== 'custom' && (
                              <button
                                type="button"
                                onClick={handleResetPreset}
                                className="text-[11px] text-[#71717A] hover:text-[#09090B] dark:hover:text-[#FAFAFA] flex items-center gap-1 whitespace-nowrap"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>恢复默认</span>
                              </button>
                            )}
                          </div>
                          <input
                            id="numa-base-url"
                            type="url"
                            value={activeCfg.baseUrl}
                            onChange={(e) => {
                              setTestResult(null);
                              onUpdateProviderConfig(activeId, {
                                baseUrl: e.target.value,
                              });
                            }}
                            placeholder={
                              activeMeta.defaultBaseUrl || 'https://api.example.com/v1'
                            }
                            className="w-full h-9 px-3 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#F4F5F8] dark:bg-[#131317] text-xs font-num text-[#09090B] dark:text-[#FAFAFA] focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          <p className="text-[10.5px] text-[#71717A] dark:text-[#A1A1AA]">
                            协议：
                            {useGeminiNative
                              ? 'Google AI Studio 原生 (generateContent)'
                              : 'OpenAI Chat Completions'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Connection Test Button & Result */}
                <button
                  type="button"
                  disabled={testing}
                  onClick={handleTestConnection}
                  className="numa-btn-primary numa-btn-h-sm w-full rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {testing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>正在测试连通性...</span>
                    </>
                  ) : (
                    <>
                      <PlugZap className="w-3.5 h-3.5" />
                      <span>测试连接</span>
                    </>
                  )}
                </button>

                {testResult ? (
                  <div
                    role="status"
                    className={`rounded-xl border px-3 py-2 text-[11px] flex items-start gap-2 numa-pop-in ${
                      testResult.ok
                        ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                        : 'border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {testResult.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    )}
                    <span className="leading-snug break-words">
                      {testResult.message}
                    </span>
                  </div>
                ) : (
                  activeCfg.lastVerified &&
                  activeCfg.lastVerified.model === activeModel && (
                    <div
                      className={`rounded-xl border px-3 py-2 text-[11px] flex items-start gap-2 ${
                        activeCfg.lastVerified.ok
                          ? 'border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300'
                          : 'border-rose-500/30 bg-rose-50/60 dark:bg-rose-950/20 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {activeCfg.lastVerified.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      )}
                      <span className="leading-snug break-words font-num">
                        {activeCfg.lastVerified.ok
                          ? `已实测 · ${
                              activeCfg.lastVerified.resolvedModel ??
                              activeCfg.lastVerified.model
                            }${
                              typeof activeCfg.lastVerified.latencyMs === 'number'
                                ? ` · ${activeCfg.lastVerified.latencyMs}ms`
                                : ''
                            }`
                          : `上次失败：${activeCfg.lastVerified.error ?? '请检查配置与网络'}`}
                      </span>
                    </div>
                  )
                )}

                <button
                  type="button"
                  onClick={() => onChangeSubTab('network')}
                  className="w-full pt-0.5 flex items-center justify-between text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] hover:opacity-80 transition-opacity"
                >
                  <span className="text-[#71717A] dark:text-[#A1A1AA]">
                    Karing / VPN 代理设置
                  </span>
                  <span className="inline-flex items-center gap-0.5">
                    <span>前往网络</span>
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </button>
              </section>
            ),
          },
          {
            key: 'network',
            render: () => (
              <section className="numa-surface rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                <Wifi className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
                <span>网络通道与 VPN / Karing 适配</span>
              </span>
              <span className="px-2 py-0.5 rounded bg-[#F4F5F8] dark:bg-white/[0.06] text-[11px] font-num text-[#52525B] dark:text-[#A1A1AA] shrink-0">
                {proxyCfg.mode === 'auto'
                  ? '自动探测'
                  : proxyCfg.mode === 'custom'
                    ? `${proxyCfg.protocol.toUpperCase()} :${proxyCfg.port}`
                    : '仅直连'}
              </span>
            </div>

            <div data-no-swipe="true">
              <SegmentedPager
                size="sm"
                ariaLabel="网络通道模式"
                value={proxyCfg.mode}
                onChange={(mode) => updateProxy({ mode: mode as NetworkProxyMode })}
                items={[
                  { id: 'auto', label: '自动探测' },
                  { id: 'custom', label: '手动代理' },
                  { id: 'direct', label: '仅直连' },
                ]}
              />
            </div>

            <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] leading-relaxed">
              {proxyCfg.mode === 'auto'
                ? 'Android APK 内置纯 TCP 通道（规避 QUIC 漏流），自动探测 Karing (3066/3067) / Clash (7890) / v2rayNG (10809) 与 TUN 直连。'
                : proxyCfg.mode === 'custom'
                  ? '固定经由指定本机代理端口发起纯 TCP 请求（适合 Karing 未开启 TUN 时直接走混合端口）。'
                  : '仅通过纯 TCP 直连（不尝试任何本机代理端口，适合已确认 Karing TUN 全局接管的环境）。'}
            </p>

            {proxyCfg.mode === 'custom' && (
              <div className="space-y-2.5 rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] p-3">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: 'Karing 全局 3066', port: 3066 },
                    { label: 'Karing 规则 3067', port: 3067 },
                    { label: 'Clash 7890', port: 7890 },
                    { label: 'v2rayNG 10809', port: 10809 },
                  ].map((preset) => {
                    const isActivePreset =
                      proxyCfg.host === '127.0.0.1' &&
                      proxyCfg.port === preset.port &&
                      proxyCfg.protocol === 'http';
                    return (
                      <button
                        key={preset.port}
                        type="button"
                        onClick={() =>
                          updateProxy({
                            host: '127.0.0.1',
                            port: preset.port,
                            protocol: 'http',
                          })
                        }
                        className={`px-2 h-7 rounded-lg text-[11px] font-num border transition-colors ${
                          isActivePreset
                            ? 'bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] border-transparent'
                            : 'bg-white dark:bg-[#131317] text-[#52525B] dark:text-[#A1A1AA] border-[#EAEAEA] dark:border-white/[0.08]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                      代理协议
                    </span>
                    <div className="w-[136px] shrink-0" data-no-swipe="true">
                      <SegmentedPager
                        size="sm"
                        ariaLabel="代理协议"
                        value={proxyCfg.protocol}
                        onChange={(protocol) =>
                          updateProxy({
                            protocol: protocol === 'socks' ? 'socks' : 'http',
                          })
                        }
                        items={[
                          { id: 'http', label: 'HTTP' },
                          { id: 'socks', label: 'SOCKS5' },
                        ]}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-[1fr_84px] gap-2">
                    <input
                      type="text"
                      aria-label="代理主机地址"
                      value={proxyCfg.host}
                      onChange={(e) => updateProxy({ host: e.target.value })}
                      placeholder="127.0.0.1"
                      className="h-9 px-2.5 rounded-lg border border-[#EAEAEA] dark:border-white/[0.08] bg-white dark:bg-[#131317] text-xs font-num text-[#09090B] dark:text-[#FAFAFA]"
                    />
                    <input
                      type="number"
                      aria-label="代理端口"
                      min={1}
                      max={65535}
                      value={proxyCfg.port}
                      onChange={(e) => {
                        const p = parseInt(e.target.value, 10);
                        if (Number.isFinite(p)) {
                          updateProxy({ port: Math.max(1, Math.min(65535, p)) });
                        }
                      }}
                      className="h-9 px-2 rounded-lg border border-[#EAEAEA] dark:border-white/[0.08] bg-white dark:bg-[#131317] text-xs font-num text-[#09090B] dark:text-[#FAFAFA]"
                    />
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={diagnosing}
              onClick={() => void handleRunNetworkDiag()}
              className="numa-btn-primary w-full h-11 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {diagnosing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>正在逐项排查直连与 Karing / Clash 端口...</span>
                </>
              ) : (
                <>
                  <Activity className="w-3.5 h-3.5" />
                  <span>一键网络诊断 (排查 Karing / Gemini)</span>
                </>
              )}
            </button>

            {diagReport && (
              <div className="rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#F4F5F8] dark:bg-white/[0.04] p-3.5 space-y-2.5 text-xs numa-pop-in">
                {diagReport.geoBlocked && (
                  <div className="flex items-start gap-2 text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-500/30 rounded-lg p-2.5 text-[11px] leading-relaxed">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      已连接至 Google 服务器，但当前代理节点 IP 触发地区限制（常见于香港/部分亚洲节点），请在 Karing 切换美国、日本或新加坡节点。
                    </span>
                  </div>
                )}

                <p className="font-medium text-[#09090B] dark:text-[#FAFAFA] leading-relaxed">
                  {diagReport.summary}
                </p>

                <div className="space-y-1.5">
                  {diagReport.steps.map((step, sIdx) => (
                    <div
                      key={sIdx}
                      className="flex items-start justify-between gap-2 text-[11px] py-1 border-t border-[#EAEAEA] dark:border-white/[0.06] first:border-t-0"
                    >
                      <div className="flex items-start gap-1.5 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full mt-1 shrink-0 ${
                            step.ok
                              ? 'bg-emerald-500'
                              : step.geoBlocked
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                            {step.channel}
                          </div>
                          <div className="text-[#71717A] dark:text-[#A1A1AA] break-words">
                            {step.detail}
                          </div>
                        </div>
                      </div>
                      <span className="font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] shrink-0">
                        {step.elapsedMs}ms
                      </span>
                    </div>
                  ))}
                </div>

                {diagReport.recommendedProxy && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!diagReport.recommendedProxy) return;
                      updateProxy({
                        mode: 'custom',
                        host: diagReport.recommendedProxy.host,
                        port: diagReport.recommendedProxy.port,
                        protocol: diagReport.recommendedProxy.protocol,
                      });
                    }}
                    className="w-full h-9 rounded-lg bg-[#2563EB] text-white text-xs font-medium numa-press"
                  >
                    一键应用推荐代理 ({diagReport.recommendedProxy.host}:
                    {diagReport.recommendedProxy.port})
                  </button>
                )}
              </div>
            )}
          </section>
            ),
          },
          {
            key: 'data',
            render: () => (
              <>
                <section className="numa-surface rounded-2xl p-4 space-y-4">
                  <div>
                    <h2 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                      本地数据管理
                    </h2>
                    <p className="mt-1 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      当前本地保存了 {sessionCount} 组训练记录，支持导出 JSON 迁移至其他设备。
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                      导出文件包含 API Key（默认脱敏）
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={includeKeysInBackup}
                      aria-label="导出备份包含 API Key"
                      onClick={() => setIncludeKeysInBackup((v) => !v)}
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors duration-200 shrink-0 ${
                        includeKeysInBackup
                          ? 'bg-[#2563EB]'
                          : 'bg-[#D4D4D8] dark:bg-[#3F3F46]'
                      }`}
                    >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-out ${
                      includeKeysInBackup ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onExportBackup(includeKeysInBackup);
                    setBackupNotice({ ok: true, text: '已生成并下载 JSON 备份文件' });
                  }}
                  className="h-11 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#F4F5F8] dark:bg-white/[0.03] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] flex items-center justify-center gap-1.5 hover:bg-[#EAEAEA]/60 dark:hover:bg-white/[0.06] numa-press"
                >
                  <Download className="w-4 h-4" />
                  <span>导出 JSON</span>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-11 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#F4F5F8] dark:bg-white/[0.03] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] flex items-center justify-center gap-1.5 hover:bg-[#EAEAEA]/60 dark:hover:bg-white/[0.06] numa-press"
                >
                  <Upload className="w-4 h-4" />
                  <span>导入 JSON</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleFileChange}
                  className="hidden"
                  aria-label="选择 JSON 备份文件导入"
                />
              </div>

              {backupNotice && (
                <div
                  role="status"
                  className={`rounded-xl border p-3 text-xs flex items-center gap-2 numa-pop-in ${
                    backupNotice.ok
                      ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                      : 'border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {backupNotice.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{backupNotice.text}</span>
                </div>
              )}

              <div className="pt-3 border-t border-[#EAEAEA] dark:border-white/[0.06] space-y-2">
                {!confirmReset ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmFactoryReset(false);
                      setConfirmReset(true);
                    }}
                    className="w-full h-10 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>清空本地训练与诊断记录</span>
                  </button>
                ) : (
                  <div className="space-y-2 numa-pop-in">
                    <p className="text-xs text-rose-600 dark:text-rose-400 text-center">
                      确认清空所有本地训练历史与计划？（API Key 将保留）
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="h-10 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] numa-press"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onResetAllData();
                          setConfirmReset(false);
                          setBackupNotice({
                            ok: true,
                            text: '已清空训练记录并重置为初始状态（API Key 已保留）',
                          });
                        }}
                        className="h-10 rounded-xl bg-rose-600 text-white text-xs font-medium numa-press"
                      >
                        确认清空
                      </button>
                    </div>
                  </div>
                )}

                {!confirmFactoryReset ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmReset(false);
                      setConfirmFactoryReset(true);
                    }}
                    className="w-full h-10 rounded-xl border border-rose-500/25 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>恢复出厂设置（重置全部数据与配置）</span>
                  </button>
                ) : (
                  <div className="space-y-2 p-3 rounded-xl border border-rose-500/40 bg-rose-50/70 dark:bg-rose-950/30 numa-pop-in">
                    <p className="text-xs text-rose-700 dark:text-rose-300 text-center leading-relaxed">
                      将彻底清空训练记录、诊断档案、本地备份镜像、全部 API Key 及偏好设置，确定恢复出厂设置？
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmFactoryReset(false)}
                        className="h-10 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-white dark:bg-[#0B0B0D] text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] numa-press"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onFactoryReset();
                          setConfirmFactoryReset(false);
                          setTestResult(null);
                          setFetchResult(null);
                          setBackupNotice({
                            ok: true,
                            text: '已恢复出厂设置，全部本地数据与 API 配置均已清除',
                          });
                        }}
                        className="h-10 rounded-xl bg-rose-600 text-white text-xs font-medium numa-press"
                      >
                        确认恢复出厂
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            <footer className="pt-1 text-center text-[11px] font-num tabular-nums text-[#A1A1AA] dark:text-[#71717A]">
              Numa v{appVersion} · 本地毫秒出题引擎
            </footer>
              </>
            ),
          },
        ]}
      />
    </div>
  );
}

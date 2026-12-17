import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Loader2,
  PlugZap,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AIConfig,
  AppSettings,
  ProviderConfig,
  ProviderPresetId,
} from '../types/numa';
import {
  getProviderMeta,
  PROVIDER_PRESETS,
  testAIConnection,
  type ConnectionTestResult,
} from '../engine/aiService';

interface SettingsViewProps {
  settings: AppSettings;
  aiConfig: AIConfig;
  sessionCount: number;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSelectProvider: (id: ProviderPresetId) => void;
  onUpdateProviderConfig: (
    id: ProviderPresetId,
    patch: Partial<ProviderConfig>
  ) => void;
  onExportBackup: (includeKeys: boolean) => void;
  onImportBackup: (jsonText: string) => void;
  onResetAllData: () => void;
}

export function SettingsView({
  settings,
  aiConfig,
  sessionCount,
  onUpdateSettings,
  onSelectProvider,
  onUpdateProviderConfig,
  onExportBackup,
  onImportBackup,
  onResetAllData,
}: SettingsViewProps) {
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(
    null
  );
  const [includeKeysInBackup, setIncludeKeysInBackup] = useState(false);
  const [backupNotice, setBackupNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeId = aiConfig.activeProvider;
  const activeMeta = getProviderMeta(activeId);
  const activeCfg = aiConfig.providers[activeId];

  const handleSelectProvider = (id: ProviderPresetId) => {
    onSelectProvider(id);
    setTestResult(null);
  };

  const handleResetPreset = () => {
    onUpdateProviderConfig(activeId, {
      baseUrl: activeMeta.defaultBaseUrl,
      model: activeMeta.defaultModel,
    });
    setTestResult(null);
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    const result = await testAIConnection(activeCfg);
    setTestResult(result);
    setTesting(false);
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

  return (
    <div className="px-5 pt-safe pb-28 space-y-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
          设置
        </h1>
        <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
          外观主题、多模型 BYOK 接口与本地备份
        </p>
      </header>

      {/* Appearance & Drill Preferences */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] divide-y divide-[#EAEAEA] dark:divide-[#27272A]">
        <div className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
              界面外观
            </div>
            <div className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
              浅色或纯黑深色模式
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#F4F4F5] dark:bg-[#18181B] shrink-0">
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: 'light' })}
              className={`px-3 h-8 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                settings.theme === 'light'
                  ? 'bg-white dark:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA]'
                  : 'text-[#71717A] dark:text-[#A1A1AA]'
              }`}
            >
              浅色
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: 'dark' })}
              className={`px-3 h-8 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                settings.theme === 'dark'
                  ? 'bg-white dark:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA]'
                  : 'text-[#71717A] dark:text-[#A1A1AA]'
              }`}
            >
              纯黑
            </button>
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
            className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
              settings.autoJudge
                ? 'bg-[#2563EB]'
                : 'bg-[#D4D4D8] dark:bg-[#3F3F46]'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white transition-transform ${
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
              清脆按键音与答对/答错微提示音（默认开启）
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.soundFeedback}
            aria-label="切换按键轻音反馈"
            onClick={() =>
              onUpdateSettings({ soundFeedback: !settings.soundFeedback })
            }
            className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
              settings.soundFeedback
                ? 'bg-[#2563EB]'
                : 'bg-[#D4D4D8] dark:bg-[#3F3F46]'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                settings.soundFeedback ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </section>

      {/* Multi-Model BYOK Hub */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
            多模型 AI 接口配置 (BYOK)
          </h2>
          <p className="mt-1 text-xs text-[#71717A] dark:text-[#A1A1AA] leading-relaxed">
            统一采用 OpenAI Chat Completions 协议，所有 API Key 仅存储在本地浏览器 localStorage，不经过任何第三方中转。
          </p>
        </div>

        {/* 8 Provider Presets Grid */}
        <div
          className="grid grid-cols-2 gap-2"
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
                className={`px-3 py-2.5 rounded-xl border text-left transition-colors ${
                  isSelected
                    ? 'border-[#18181B] dark:border-[#FAFAFA] bg-[#FAFAFA] dark:bg-[#141417]'
                    : 'border-[#EAEAEA] dark:border-[#27272A] bg-transparent hover:bg-[#FAFAFA] dark:hover:bg-[#141417]'
                }`}
              >
                <div className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                  {preset.shortName}
                </div>
                <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] truncate mt-0.5">
                  {configured ? '已填 Key' : preset.defaultModel || '自定义填项'}
                </div>
              </button>
            );
          })}
        </div>

        {/* Active Provider Inputs */}
        <div className="pt-2 space-y-3.5 border-t border-[#EAEAEA] dark:border-[#27272A]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
              {activeMeta.name}
            </span>
            {activeId !== 'custom' && (
              <button
                type="button"
                onClick={handleResetPreset}
                className="text-[11px] text-[#71717A] hover:text-[#09090B] dark:hover:text-[#FAFAFA] flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>恢复默认模板</span>
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="numa-base-url"
              className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
            >
              Base URL
            </label>
            <input
              id="numa-base-url"
              type="url"
              value={activeCfg.baseUrl}
              onChange={(e) =>
                onUpdateProviderConfig(activeId, { baseUrl: e.target.value })
              }
              placeholder="https://api.example.com/v1"
              className="w-full h-10 px-3 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141417] text-xs font-num text-[#09090B] dark:text-[#FAFAFA] focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="numa-api-key"
              className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
            >
              API Key
            </label>
            <div className="relative flex items-center">
              <input
                id="numa-api-key"
                type={showKey ? 'text' : 'password'}
                value={activeCfg.apiKey}
                onChange={(e) =>
                  onUpdateProviderConfig(activeId, { apiKey: e.target.value })
                }
                placeholder="输入你的 API Key（仅存本地）"
                autoComplete="off"
                className="w-full h-10 pl-3 pr-11 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141417] text-xs font-num text-[#09090B] dark:text-[#FAFAFA] focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? '隐藏 API Key' : '明文显示 API Key'}
                className="absolute right-1 w-9 h-9 flex items-center justify-center text-[#71717A] hover:text-[#09090B] dark:hover:text-[#FAFAFA]"
              >
                {showKey ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="numa-model-name"
              className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
            >
              模型名称
            </label>
            <input
              id="numa-model-name"
              type="text"
              value={activeCfg.model}
              onChange={(e) =>
                onUpdateProviderConfig(activeId, { model: e.target.value })
              }
              placeholder={activeMeta.modelPlaceholder}
              className="w-full h-10 px-3 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141417] text-xs font-num text-[#09090B] dark:text-[#FAFAFA] focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
              {activeMeta.hint}
            </p>
          </div>

          <button
            type="button"
            disabled={testing}
            onClick={handleTestConnection}
            className="w-full h-11 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2 transition-transform active:scale-[0.98] disabled:opacity-50"
          >
            {testing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>正在发送极简连通测试...</span>
              </>
            ) : (
              <>
                <PlugZap className="w-4 h-4" />
                <span>测试连接</span>
              </>
            )}
          </button>

          {testResult && (
            <div
              role="status"
              className={`rounded-xl border p-3.5 text-xs flex items-start gap-2.5 ${
                testResult.ok
                  ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed break-words">
                {testResult.message}
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Local Data Backup & Reset */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
            本地数据备份
          </h2>
          <p className="mt-1 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            当前本地保存了 {sessionCount} 组训练记录，支持导出 JSON 迁移至手机或电脑。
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
            className={`w-10 h-5.5 rounded-full p-0.5 transition-colors shrink-0 ${
              includeKeysInBackup
                ? 'bg-[#2563EB]'
                : 'bg-[#D4D4D8] dark:bg-[#3F3F46]'
            }`}
          >
            <span
              className={`block w-4.5 h-4.5 rounded-full bg-white transition-transform ${
                includeKeysInBackup ? 'translate-x-4.5' : 'translate-x-0'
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
            className="h-11 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] flex items-center justify-center gap-1.5 hover:bg-[#FAFAFA] dark:hover:bg-[#141417] transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>导出 JSON</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-11 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] flex items-center justify-center gap-1.5 hover:bg-[#FAFAFA] dark:hover:bg-[#141417] transition-colors"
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
            className={`rounded-xl border p-3 text-xs flex items-center gap-2 ${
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

        <div className="pt-3 border-t border-[#EAEAEA] dark:border-[#27272A]">
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="w-full h-10 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center justify-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>清空本地训练与诊断记录</span>
            </button>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-rose-600 dark:text-rose-400 text-center">
                确认清空所有本地训练历史与计划？（API Key 将保留）
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="h-10 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResetAllData();
                    setConfirmReset(false);
                    setBackupNotice({ ok: true, text: '已清空训练记录并重置为初始状态' });
                  }}
                  className="h-10 rounded-xl bg-rose-600 text-white text-xs font-medium"
                >
                  确认清空
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

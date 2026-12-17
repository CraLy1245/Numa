import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  GraduationCap,
  Loader2,
  MessageSquare,
  Play,
  Send,
  Settings2,
  Sparkles,
} from 'lucide-react';
import type {
  AIConfig,
  AITechniqueLesson,
  SessionRecord,
  TagId,
} from '../types/numa';
import {
  computeTagStats,
  flattenAttempts,
} from '../engine/analytics';
import { getTechniqueGuide } from '../engine/techniques';
import { getProviderMeta } from '../engine/aiService';
import { LEVEL_CATALOG, TAG_CATALOG } from '../engine/tagCatalog';

interface CoachPanelProps {
  selectedTag: TagId;
  onSelectTag: (tag: TagId) => void;
  sessions: SessionRecord[];
  lessons: AITechniqueLesson[];
  aiConfig: AIConfig;
  loading: boolean;
  replying: boolean;
  error: string | null;
  onGenerateLesson: (tag: TagId, customQuestion?: string) => void;
  onSendFollowUp: (lessonId: string, question: string) => Promise<void>;
  onStartTagDrill: (tag: TagId, count: number) => void;
  onOpenSettings: () => void;
}

export function CoachPanel({
  selectedTag,
  onSelectTag,
  sessions,
  lessons,
  aiConfig,
  loading,
  replying,
  error,
  onGenerateLesson,
  onSendFollowUp,
  onStartTagDrill,
  onOpenSettings,
}: CoachPanelProps) {
  const [customQuestion, setCustomQuestion] = useState('');
  const [followUpInput, setFollowUpInput] = useState('');
  const [revealedDrills, setRevealedDrills] = useState<Record<number, boolean>>({});
  const [manualLessonId, setManualLessonId] = useState<string | null>(null);

  const activePreset = getProviderMeta(aiConfig.activeProvider);
  const activeCfg = aiConfig.providers[aiConfig.activeProvider];
  const hasApiKey = activeCfg.apiKey.trim().length > 0;

  const tagStats = useMemo(
    () => computeTagStats(flattenAttempts(sessions)),
    [sessions]
  );
  const weakestChips = useMemo(() => tagStats.slice(0, 4), [tagStats]);

  const staticGuide = getTechniqueGuide(selectedTag);
  const selectedTagInfo = TAG_CATALOG[selectedTag];

  const matchingLessons = useMemo(
    () => lessons.filter((l) => l.tag === selectedTag),
    [lessons, selectedTag]
  );

  const activeLesson = useMemo(() => {
    if (manualLessonId) {
      const explicit = lessons.find((l) => l.id === manualLessonId);
      if (explicit) return explicit;
    }
    if (matchingLessons.length > 0) return matchingLessons[0];
    return lessons[0] ?? null;
  }, [lessons, manualLessonId, matchingLessons]);

  useEffect(() => {
    setRevealedDrills({});
  }, [activeLesson?.id]);

  const handleSelectTag = (nextTag: TagId) => {
    setManualLessonId(null);
    onSelectTag(nextTag);
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeLesson || replying) return;
    const text = followUpInput.trim();
    if (!text) return;
    setFollowUpInput('');
    await onSendFollowUp(activeLesson.id, text);
  };

  return (
    <div className="space-y-5 numa-view-in">
      {/* Card 1: Topic Picker (Weakest Chips + 23-Tag Grouped Select) */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
              选择想攻克的题型
            </h2>
            <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
              优先推荐你历史准确率低或反复退格的薄弱专项
            </p>
          </div>
          <span className="text-[11px] font-num px-2 py-0.5 rounded-md bg-[#F4F4F5] dark:bg-[#141417] text-[#52525B] dark:text-[#A1A1AA]">
            {selectedTagInfo.level}
          </span>
        </div>

        {weakestChips.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {weakestChips.map((item) => {
              const active = item.tag === selectedTag;
              const accPct = Math.round(item.accuracy * 100);
              return (
                <button
                  key={item.tag}
                  type="button"
                  onClick={() => handleSelectTag(item.tag)}
                  className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-xl text-xs font-medium border transition-colors numa-press ${
                    active
                      ? 'bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] border-transparent'
                      : 'bg-[#FAFAFA] dark:bg-[#141417] text-[#52525B] dark:text-[#A1A1AA] border-[#EAEAEA] dark:border-[#27272A] hover:text-[#09090B] dark:hover:text-[#FAFAFA]'
                  }`}
                >
                  <span>{TAG_CATALOG[item.tag]?.shortLabel ?? item.label}</span>
                  <span
                    className={`font-num tabular-nums text-[11px] ${
                      active
                        ? 'opacity-80'
                        : accPct < 75
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-[#71717A] dark:text-[#A1A1AA]'
                    }`}
                  >
                    {accPct}%
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="relative">
          <label htmlFor="numa-coach-tag-select" className="sr-only">
            全部 23 项心算题型
          </label>
          <select
            id="numa-coach-tag-select"
            value={selectedTag}
            onChange={(e) => handleSelectTag(e.target.value as TagId)}
            className="w-full h-11 pl-3.5 pr-9 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141417] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {LEVEL_CATALOG.map((lvl) => (
              <optgroup key={lvl.id} label={`${lvl.id} · ${lvl.title}`}>
                {lvl.tags.map((tId) => (
                  <option key={tId} value={tId}>
                    {TAG_CATALOG[tId].label}（例：{TAG_CATALOG[tId].example}）
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <ChevronDown className="w-4 h-4 text-[#71717A] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </section>

      {/* Card 2: Offline Static Mental Math Guide */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-5 space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA]">
              <BookOpen className="w-3.5 h-3.5" />
              <span>离线速算锦囊 · {selectedTagInfo.label}</span>
            </div>
            <h3 className="mt-1 text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
              {staticGuide.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onStartTagDrill(selectedTag, 10)}
            className="inline-flex items-center gap-1.5 px-3 h-8 rounded-xl bg-[#F4F4F5] dark:bg-[#141417] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#EAEAEA] dark:hover:bg-[#1F1F24] shrink-0 numa-press"
          >
            <Play className="w-3 h-3 fill-current" />
            <span>专项练 10 题</span>
          </button>
        </div>

        <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#141417] border border-[#EAEAEA] dark:border-[#27272A] p-3 space-y-1.5">
          <div className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
            口诀：{staticGuide.mnemonic}
          </div>
          <div className="text-xs font-num text-[#2563EB] dark:text-[#60A5FA]">
            {staticGuide.formula}
          </div>
        </div>

        <ol className="space-y-2">
          {staticGuide.steps.map((step, i) => (
            <li
              key={i}
              className="text-xs leading-relaxed text-[#3F3F46] dark:text-[#D4D4D8] flex gap-2"
            >
              <span className="font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] shrink-0">
                0{i + 1}.
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>

        <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-500/25 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
          常见避坑：{staticGuide.pitfall}
        </div>
      </section>

      {/* Card 3: AI Personalized Technique Lesson & Multi-turn Q&A */}
      <section className="rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#0B0B0D] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <GraduationCap className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
            <h3 className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
              AI 结合输入轨迹一对一精讲
            </h3>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1 px-2 h-7 rounded-lg bg-[#F4F4F5] dark:bg-[#141417] text-[11px] text-[#52525B] dark:text-[#A1A1AA] shrink-0"
          >
            <Settings2 className="w-3 h-3" />
            <span className="truncate max-w-[96px] font-num">
              {activePreset.shortName}
            </span>
          </button>
        </div>

        <div className="space-y-2.5">
          <input
            type="text"
            value={customQuestion}
            onChange={(e) => setCustomQuestion(e.target.value)}
            placeholder="可选困惑（如：为什么这道借位题我总按退格重填？）"
            className="w-full h-10 px-3 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141417] text-xs text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#A1A1AA] focus:outline-none focus:ring-2 focus:ring-blue-500"
          />

          <button
            type="button"
            disabled={loading || !hasApiKey}
            onClick={() => onGenerateLesson(selectedTag, customQuestion)}
            className="w-full h-11 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-40 numa-press"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>正在结合做题轨迹生成专属微课...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>
                  {hasApiKey
                    ? '让 AI 结合我的输入路径讲透技巧'
                    : '请先配置 AI API Key 后开启精讲'}
                </span>
              </>
            )}
          </button>

          {!hasApiKey && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="text-xs text-[#2563EB] dark:text-[#60A5FA] underline"
            >
              前往「设置」填写 API Key
            </button>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed break-words">{error}</span>
          </div>
        )}

        {/* Saved Lessons Switcher */}
        {lessons.length > 0 && (
          <div className="pt-2 border-t border-[#EAEAEA] dark:border-[#27272A] space-y-2">
            <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
              已保存的 AI 精讲笔记 ({lessons.length})
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {lessons.map((lesson) => {
                const selected = activeLesson?.id === lesson.id;
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => {
                      setManualLessonId(lesson.id);
                      if (lesson.tag !== 'general') {
                        onSelectTag(lesson.tag);
                      }
                    }}
                    className={`px-2.5 h-7 rounded-lg text-[11px] font-medium shrink-0 border transition-colors ${
                      selected
                        ? 'bg-[#2563EB] text-white border-transparent'
                        : 'bg-[#FAFAFA] dark:bg-[#141417] text-[#52525B] dark:text-[#A1A1AA] border-[#EAEAEA] dark:border-[#27272A]'
                    }`}
                  >
                    {lesson.title}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Active Lesson Content & Multi-Turn Follow-Up */}
        {activeLesson && (
          <div className="pt-3 border-t border-[#EAEAEA] dark:border-[#27272A] space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                {activeLesson.title}
              </h4>
              <p className="text-[11px] font-num text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                {activeLesson.resolvedModel ?? activeLesson.model}
                {typeof activeLesson.latencyMs === 'number'
                  ? ` · ${activeLesson.latencyMs}ms`
                  : ''}
                {' · '}
                {new Date(activeLesson.createdAt).toLocaleDateString('zh-CN')}
              </p>
            </div>

            <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#141417] border border-[#EAEAEA] dark:border-[#27272A] p-3.5 space-y-1.5">
              <div className="text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA]">
                核心速算方法
              </div>
              <p className="text-xs leading-relaxed text-[#09090B] dark:text-[#FAFAFA]">
                {activeLesson.core_method}
              </p>
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                结合按键路径的错因/卡顿分析
              </div>
              <p className="text-xs leading-relaxed text-[#3F3F46] dark:text-[#D4D4D8]">
                {activeLesson.why_it_happens}
              </p>
            </div>

            {activeLesson.walkthrough.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                  分步拆解例题
                </div>
                <div className="space-y-2">
                  {activeLesson.walkthrough.map((ex, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-[#EAEAEA] dark:border-[#27272A] p-3 space-y-1.5"
                    >
                      <div className="text-sm font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                        {ex.expression} ={' '}
                        <span className="text-emerald-600 dark:text-emerald-400">
                          {ex.answer}
                        </span>
                      </div>
                      <ol className="space-y-1">
                        {ex.steps.map((s, sIdx) => (
                          <li
                            key={sIdx}
                            className="text-xs text-[#52525B] dark:text-[#A1A1AA] flex gap-2"
                          >
                            <span className="font-num shrink-0">{sIdx + 1}.</span>
                            <span>{s}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeLesson.micro_drills.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                  随堂自测微练习（点击揭示技巧步骤）
                </div>
                <div className="space-y-2">
                  {activeLesson.micro_drills.map((drill, idx) => {
                    const revealed = Boolean(revealedDrills[idx]);
                    return (
                      <div
                        key={idx}
                        className="rounded-xl border border-[#EAEAEA] dark:border-[#27272A] p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                            {drill.expression} = {revealed ? drill.answer : '?'}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedDrills((prev) => ({
                                ...prev,
                                [idx]: !prev[idx],
                              }))
                            }
                            className="px-2.5 h-7 rounded-lg bg-[#F4F4F5] dark:bg-[#141417] text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA]"
                          >
                            {revealed ? '收起提示' : '查看思路与答案'}
                          </button>
                        </div>
                        {revealed && (
                          <div className="pt-1.5 border-t border-[#EAEAEA] dark:border-[#27272A] space-y-1">
                            {drill.steps.map((s, sIdx) => (
                              <p
                                key={sIdx}
                                className="text-xs text-[#52525B] dark:text-[#A1A1AA]"
                              >
                                · {s}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Multi-Turn Follow-up Q&A */}
            <div className="pt-3 border-t border-[#EAEAEA] dark:border-[#27272A] space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
                <MessageSquare className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                <span>继续向 AI 教练追问</span>
              </div>

              {(activeLesson.chat ?? []).length > 0 && (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {(activeLesson.chat ?? []).map((msg, mIdx) => (
                    <div
                      key={msg.id ?? mIdx}
                      className={`rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                        msg.role === 'user'
                          ? 'bg-[#18181B] dark:bg-[#27272A] text-white ml-6'
                          : 'bg-[#FAFAFA] dark:bg-[#141417] border border-[#EAEAEA] dark:border-[#27272A] text-[#09090B] dark:text-[#FAFAFA] mr-4'
                      }`}
                    >
                      {msg.content}
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={(e) => void handleSend(e)} className="flex gap-2">
                <input
                  type="text"
                  value={followUpInput}
                  onChange={(e) => setFollowUpInput(e.target.value)}
                  disabled={replying || !hasApiKey}
                  placeholder="追问具体数字怎么拆、按键顺序怎么优化..."
                  className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-[#EAEAEA] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141417] text-xs text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#A1A1AA] focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={replying || !hasApiKey || !followUpInput.trim()}
                  className="px-3.5 h-10 rounded-xl bg-[#2563EB] text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0 disabled:opacity-40 numa-press"
                >
                  {replying ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{replying ? '思考中' : '发送'}</span>
                </button>
              </form>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

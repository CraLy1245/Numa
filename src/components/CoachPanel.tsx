import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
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
import { SegmentedPager } from './SegmentedPager';
import { useSpotlight } from './useSpotlight';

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

type CoachSubTab = 'guide' | 'lesson' | 'chat';
const COACH_SUB_ORDER: CoachSubTab[] = ['guide', 'lesson', 'chat'];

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
  const [coachSubTab, setCoachSubTab] = useState<CoachSubTab>('guide');
  const prevSubRef = useRef<CoachSubTab>('guide');
  const [lessonInnerTab, setLessonInnerTab] = useState<'method' | 'drills'>('method');
  const [customQuestion, setCustomQuestion] = useState('');
  const [followUpInput, setFollowUpInput] = useState('');
  const [revealedDrills, setRevealedDrills] = useState<Record<number, boolean>>({});
  const [manualLessonId, setManualLessonId] = useState<string | null>(null);
  const guideSpot = useSpotlight();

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
    setLessonInnerTab('method');
  }, [activeLesson?.id]);

  const subAnimClass = (() => {
    const cur = COACH_SUB_ORDER.indexOf(coachSubTab);
    const prev = COACH_SUB_ORDER.indexOf(prevSubRef.current);
    if (cur === prev) return 'numa-view-in';
    return cur > prev ? 'numa-page-forward' : 'numa-page-backward';
  })();

  useEffect(() => {
    prevSubRef.current = coachSubTab;
  }, [coachSubTab]);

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

  const chatCount = activeLesson?.chat?.length ?? 0;

  return (
    <div className="space-y-3">
      {/* Compact Topic Picker */}
      <section className="numa-surface rounded-2xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
              选择攻克题型
            </h2>
            <span className="text-[10px] font-num px-1.5 py-0.5 rounded bg-[#F4F4F6] dark:bg-white/[0.06] text-[#52525B] dark:text-[#A1A1AA] shrink-0">
              {selectedTagInfo.level}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onStartTagDrill(selectedTag, 10)}
            className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg bg-[#2563EB]/10 dark:bg-[#3B82F6]/15 text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] shrink-0 numa-press"
          >
            <Play className="w-2.5 h-2.5 fill-current" />
            <span>练 10 题</span>
          </button>
        </div>

        {weakestChips.length > 0 && (
          <div
            className="flex gap-1.5 overflow-x-auto numa-scroll pb-0.5"
            data-no-swipe="true"
          >
            {weakestChips.map((item) => {
              const active = item.tag === selectedTag;
              const accPct = Math.round(item.accuracy * 100);
              return (
                <button
                  key={item.tag}
                  type="button"
                  onClick={() => handleSelectTag(item.tag)}
                  className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-lg text-[11px] font-medium border shrink-0 transition-colors numa-press ${
                    active
                      ? 'bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] border-transparent'
                      : 'bg-[#FAFAFA] dark:bg-white/[0.03] text-[#52525B] dark:text-[#A1A1AA] border-[#EAEAEA] dark:border-white/[0.08]'
                  }`}
                >
                  <span>{TAG_CATALOG[item.tag]?.shortLabel ?? item.label}</span>
                  <span
                    className={`font-num tabular-nums text-[10px] ${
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
            className="w-full h-10 pl-3 pr-8 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#FAFAFA] dark:bg-[#131317] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500"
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
          <ChevronDown className="w-4 h-4 text-[#71717A] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </section>

      {/* Inner Segmented Switcher */}
      <SegmentedPager
        size="sm"
        ariaLabel="技巧课堂功能切换"
        value={coachSubTab}
        onChange={setCoachSubTab}
        items={[
          { id: 'guide', label: '离线锦囊', icon: BookOpen },
          {
            id: 'lesson',
            label: 'AI 精讲',
            icon: Sparkles,
            dot: loading ? 'blue' : undefined,
          },
          {
            id: 'chat',
            label: '教练追问',
            icon: MessageSquare,
            badge: chatCount > 0 ? chatCount : undefined,
          },
        ]}
      />

      {/* Sub-page Body */}
      <div key={coachSubTab} className={subAnimClass}>
        {coachSubTab === 'guide' && (
          <section
            {...guideSpot}
            className="numa-surface-hero numa-spotlight rounded-2xl p-4 space-y-3"
          >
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
            </div>

            <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] p-3 space-y-1">
              <div className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
                口诀：{staticGuide.mnemonic}
              </div>
              <div className="text-xs font-num text-[#2563EB] dark:text-[#60A5FA]">
                {staticGuide.formula}
              </div>
            </div>

            <ol className="space-y-1.5">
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

            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => onStartTagDrill(selectedTag, 10)}
                className="numa-btn-primary flex-1 h-10 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium flex items-center justify-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>立即专项练 10 题</span>
              </button>
              <button
                type="button"
                onClick={() => setCoachSubTab('lesson')}
                className="px-3 h-10 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] inline-flex items-center gap-1 shrink-0 numa-press"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI 精讲</span>
              </button>
            </div>
          </section>
        )}

        {coachSubTab === 'lesson' && (
          <section className="numa-surface rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <GraduationCap className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                <h3 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                  AI 结合输入轨迹一对一精讲
                </h3>
              </div>
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1 px-2 h-7 rounded-lg bg-[#F4F4F5] dark:bg-white/[0.06] text-[11px] text-[#52525B] dark:text-[#A1A1AA] shrink-0 numa-press"
              >
                <Settings2 className="w-3 h-3" />
                <span className="truncate max-w-[84px] font-num">
                  {activePreset.shortName}
                </span>
              </button>
            </div>

            <div className="space-y-2">
              <input
                type="text"
                value={customQuestion}
                onChange={(e) => setCustomQuestion(e.target.value)}
                placeholder="可选困惑（如：为什么这道借位题我总按退格重填？）"
                className="w-full h-10 px-3 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#FAFAFA] dark:bg-[#131317] text-xs text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#A1A1AA] focus:outline-none focus:ring-2 focus:ring-blue-500"
              />

              <button
                type="button"
                disabled={loading || !hasApiKey}
                onClick={() => onGenerateLesson(selectedTag, customQuestion)}
                className="numa-btn-primary w-full h-10 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium flex items-center justify-center gap-2 disabled:opacity-40"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>正在结合做题轨迹生成专属微课...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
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
                className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2 numa-pop-in"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="leading-relaxed break-words">{error}</span>
              </div>
            )}

            {lessons.length > 0 && (
              <div className="pt-2 border-t border-[#EAEAEA] dark:border-white/[0.06] space-y-2">
                <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  已保存的 AI 精讲笔记 ({lessons.length})
                </div>
                <div
                  className="flex gap-1.5 overflow-x-auto numa-scroll pb-1"
                  data-no-swipe="true"
                >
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
                            : 'bg-[#FAFAFA] dark:bg-white/[0.03] text-[#52525B] dark:text-[#A1A1AA] border-[#EAEAEA] dark:border-white/[0.08]'
                        }`}
                      >
                        {lesson.title}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeLesson && (
              <div className="pt-2.5 border-t border-[#EAEAEA] dark:border-white/[0.06] space-y-3">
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

                {activeLesson.micro_drills.length > 0 && (
                  <SegmentedPager
                    size="sm"
                    ariaLabel="微课内容切换"
                    value={lessonInnerTab}
                    onChange={setLessonInnerTab}
                    items={[
                      { id: 'method', label: '方法与例题' },
                      {
                        id: 'drills',
                        label: '随堂自测',
                        badge: activeLesson.micro_drills.length,
                      },
                    ]}
                  />
                )}

                {lessonInnerTab === 'method' || activeLesson.micro_drills.length === 0 ? (
                  <div className="space-y-3 numa-view-in">
                    <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] p-3 space-y-1">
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
                              className="rounded-xl border border-[#EAEAEA] dark:border-white/[0.07] p-3 space-y-1.5"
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
                  </div>
                ) : (
                  <div className="space-y-2 numa-view-in">
                    <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                      点击下方按钮揭示技巧步骤与标准答案
                    </div>
                    {activeLesson.micro_drills.map((drill, idx) => {
                      const revealed = Boolean(revealedDrills[idx]);
                      return (
                        <div
                          key={idx}
                          className="rounded-xl border border-[#EAEAEA] dark:border-white/[0.07] p-3 space-y-2"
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
                              className="px-2.5 h-7 rounded-lg bg-[#F4F4F5] dark:bg-white/[0.06] text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] numa-press"
                            >
                              {revealed ? '收起提示' : '查看思路与答案'}
                            </button>
                          </div>
                          {revealed && (
                            <div className="pt-1.5 border-t border-[#EAEAEA] dark:border-white/[0.06] space-y-1 numa-pop-in">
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
                )}

                <button
                  type="button"
                  onClick={() => setCoachSubTab('chat')}
                  className="w-full h-9 rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center gap-1.5 numa-press"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>有疑问？前往教练追问</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </section>
        )}

        {coachSubTab === 'chat' && (
          <section className="numa-surface rounded-2xl p-4 space-y-3">
            {activeLesson ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                      <MessageSquare className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                      <span className="truncate">{activeLesson.title}</span>
                    </div>
                    <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
                      围绕当前微课继续追问拆解细节与按键节奏
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="px-2 h-7 rounded-lg bg-[#F4F4F5] dark:bg-white/[0.06] text-[11px] font-num text-[#52525B] dark:text-[#A1A1AA] shrink-0"
                  >
                    {activePreset.shortName}
                  </button>
                </div>

                {lessons.length > 1 && (
                  <div
                    className="flex gap-1.5 overflow-x-auto numa-scroll pb-0.5"
                    data-no-swipe="true"
                  >
                    {lessons.map((lesson) => {
                      const selected = activeLesson.id === lesson.id;
                      return (
                        <button
                          key={lesson.id}
                          type="button"
                          onClick={() => setManualLessonId(lesson.id)}
                          className={`px-2.5 h-7 rounded-lg text-[11px] font-medium shrink-0 border transition-colors ${
                            selected
                              ? 'bg-[#2563EB] text-white border-transparent'
                              : 'bg-[#FAFAFA] dark:bg-white/[0.03] text-[#52525B] dark:text-[#A1A1AA] border-[#EAEAEA] dark:border-white/[0.08]'
                          }`}
                        >
                          {lesson.title}
                        </button>
                      );
                    })}
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 p-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2 numa-pop-in"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="leading-relaxed break-words">{error}</span>
                  </div>
                )}

                {(activeLesson.chat ?? []).length > 0 ? (
                  <div className="space-y-2 max-h-60 overflow-y-auto numa-scroll pr-1">
                    {(activeLesson.chat ?? []).map((msg, mIdx) => (
                      <div
                        key={msg.id ?? mIdx}
                        className={`rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                          msg.role === 'user'
                            ? 'bg-[#18181B] dark:bg-[#27272A] text-white ml-6'
                            : 'bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#EAEAEA] dark:border-white/[0.07] text-[#09090B] dark:text-[#FAFAFA] mr-4'
                        }`}
                      >
                        {msg.content}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.03] border border-[#E4E4E7]/80 dark:border-white/[0.06] p-3 space-y-2">
                    <div className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                      快捷追问示例：
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        '换个更快的拆数思路？',
                        '为什么我在这类题老按退格？',
                      ].map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => setFollowUpInput(prompt)}
                          className="px-2.5 h-7 rounded-lg bg-white dark:bg-[#1C1C22] border border-[#E4E4E7] dark:border-white/[0.08] text-[11px] text-[#3F3F46] dark:text-[#D4D4D8] numa-press"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <form onSubmit={(e) => void handleSend(e)} className="flex gap-2">
                  <input
                    type="text"
                    value={followUpInput}
                    onChange={(e) => setFollowUpInput(e.target.value)}
                    disabled={replying || !hasApiKey}
                    placeholder="追问具体数字怎么拆、按键顺序怎么优化..."
                    className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#FAFAFA] dark:bg-[#131317] text-xs text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#A1A1AA] focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={replying || !hasApiKey || !followUpInput.trim()}
                    className="numa-btn-primary px-3.5 h-10 rounded-xl bg-[#2563EB] text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0 disabled:opacity-40"
                  >
                    {replying ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>{replying ? '思考中' : '发送'}</span>
                  </button>
                </form>
              </>
            ) : (
              <div className="py-6 text-center space-y-3">
                <div className="w-10 h-10 rounded-xl bg-[#F4F4F6] dark:bg-white/[0.06] flex items-center justify-center mx-auto text-[#52525B] dark:text-[#A1A1AA]">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                    请先生成一节 AI 精讲微课
                  </h3>
                  <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                    生成专属微课后即可在这里针对具体算式和按键路径多轮追问。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCoachSubTab('lesson')}
                  className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium numa-press"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>前往 AI 精讲生成微课</span>
                </button>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

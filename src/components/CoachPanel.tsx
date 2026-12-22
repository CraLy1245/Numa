import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  GraduationCap,
  Loader2,
  MessageSquare,
  Play,
  Send,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AIConfig,
  AITechniqueLesson,
  CoachTagRecommendation,
  LevelId,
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

interface CoachPanelProps {
  selectedTag: TagId;
  onSelectTag: (tag: TagId) => void;
  recommendations: CoachTagRecommendation[];
  recommendationSource: 'ai_coach' | 'ai_diagnosis' | 'algorithm';
  recommendationSummary?: string;
  recommending: boolean;
  onRefreshRecommendations: () => void;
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

const PRIORITY_SHORT: Record<
  CoachTagRecommendation['priority'],
  { label: string; className: string }
> = {
  high: {
    label: '首要',
    className:
      'bg-rose-500/12 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300 border-rose-500/25',
  },
  medium: {
    label: '重点',
    className:
      'bg-amber-500/12 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300 border-amber-500/25',
  },
  consolidate: {
    label: '巩固',
    className:
      'bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#3B82F6]/20 dark:text-[#93C5FD] border-[#2563EB]/25',
  },
};

export function CoachPanel({
  selectedTag,
  onSelectTag,
  recommendations,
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
  const [lessonInnerTab, setLessonInnerTab] = useState<'method' | 'drills'>('method');
  const [customQuestion, setCustomQuestion] = useState('');
  const [followUpInput, setFollowUpInput] = useState('');
  const [revealedDrills, setRevealedDrills] = useState<Record<number, boolean>>({});
  const [manualLessonId, setManualLessonId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerLevel, setPickerLevel] = useState<LevelId>(
    () => TAG_CATALOG[selectedTag].level
  );
  const [lessonsExpanded, setLessonsExpanded] = useState(false);
  // Collapse pitfall by default on short viewports (<= 720px)
  const [pitfallOpen, setPitfallOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight > 720 : true
  );

  const activePreset = getProviderMeta(aiConfig.activeProvider);
  const activeCfg = aiConfig.providers[aiConfig.activeProvider];
  const hasApiKey = activeCfg.apiKey.trim().length > 0;

  const tagStats = useMemo(
    () => computeTagStats(flattenAttempts(sessions)),
    [sessions]
  );

  const tagStatMap = useMemo(() => {
    const map = new Map<TagId, (typeof tagStats)[number]>();
    for (const stat of tagStats) {
      map.set(stat.tag, stat);
    }
    return map;
  }, [tagStats]);

  const recMap = useMemo(() => {
    const map = new Map<TagId, CoachTagRecommendation>();
    for (const rec of recommendations) {
      map.set(rec.tag, rec);
    }
    return map;
  }, [recommendations]);

  const staticGuide = getTechniqueGuide(selectedTag);
  const selectedTagInfo = TAG_CATALOG[selectedTag];
  const selectedRec = recMap.get(selectedTag);
  const activeLevelInfo = useMemo(
    () => LEVEL_CATALOG.find((lvl) => lvl.id === pickerLevel) ?? LEVEL_CATALOG[0],
    [pickerLevel]
  );

  useEffect(() => {
    setPickerLevel(TAG_CATALOG[selectedTag].level);
  }, [selectedTag]);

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
  const visibleLessons = lessonsExpanded ? lessons : lessons.slice(0, 3);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-[var(--numa-gap-stack)]">
      {/* Compact Single-Row Recommendation Chips + All Drawer Trigger (~44px) */}
      <div className="shrink-0 flex items-center gap-1.5" data-no-swipe="true">
        <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          {recommendations.slice(0, 3).map((rec) => {
            const active = rec.tag === selectedTag;
            const badge = PRIORITY_SHORT[rec.priority];
            const tagMeta = TAG_CATALOG[rec.tag];
            const stat = tagStatMap.get(rec.tag);
            const accPct = stat ? Math.round(stat.accuracy * 100) : null;

            return (
              <button
                key={rec.tag}
                type="button"
                onClick={() => handleSelectTag(rec.tag)}
                aria-pressed={active}
                className={`h-9 px-2.5 rounded-xl border inline-flex items-center gap-1.5 text-[11px] shrink-0 whitespace-nowrap transition-colors numa-press ${
                  active
                    ? 'border-[#2563EB] bg-[#EFF6FF] dark:border-[#60A5FA]/60 dark:bg-[#1E3A8A]/28 text-[#09090B] dark:text-[#FAFAFA]'
                    : 'border-[#E4E4E7] dark:border-white/[0.08] bg-white dark:bg-[#141418] text-[#3F3F46] dark:text-[#D4D4D8] hover:bg-[#F4F4F5] dark:hover:bg-white/[0.05]'
                }`}
              >
                <span
                  className={`text-[9.5px] font-medium px-1 py-[1px] rounded border leading-none ${badge.className}`}
                >
                  {badge.label}
                </span>
                <span className="font-num text-[10px] text-[#71717A] dark:text-[#A1A1AA]">
                  {tagMeta.level}
                </span>
                <span className="font-medium">
                  {tagMeta.shortLabel ?? tagMeta.label}
                </span>
                {accPct !== null && (
                  <span className="font-num tabular-nums text-[10px] text-[#71717A] dark:text-[#A1A1AA]">
                    {accPct}%
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          aria-label="展开全部题型"
          className="h-9 px-2.5 rounded-xl border border-[#E4E4E7] dark:border-white/[0.08] bg-white dark:bg-[#141418] inline-flex items-center gap-1 text-[11px] font-medium text-[#3F3F46] dark:text-[#D4D4D8] shrink-0 whitespace-nowrap numa-press"
        >
          <span>全部</span>
          <ChevronDown className="w-3.5 h-3.5 text-[#71717A]" />
        </button>
      </div>

      {/* Inner Segmented Switcher */}
      <div className="shrink-0">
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
      </div>

      {/* Inline error banner for guide tab */}
      {error && coachSubTab === 'guide' && (
        <div
          role="alert"
          className="shrink-0 rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 p-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-start justify-between gap-2 numa-pop-in"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed break-words">{error}</span>
          </div>
          {!hasApiKey && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="px-2 h-6 rounded-md bg-rose-600 text-white text-[11px] font-medium shrink-0 numa-press"
            >
              去配置
            </button>
          )}
        </div>
      )}

      {/* Sub-page Body: flex-1 min-h-0 keeps inner content scrollable while outer page stays 1.00 */}
      <div key={coachSubTab} className="flex-1 min-h-0 flex flex-col numa-view-in">
        {coachSubTab === 'guide' && (
          <section className="flex-1 min-h-0 flex flex-col numa-surface-hero rounded-2xl numa-card-pad-sm space-y-2.5">
            {/* Scrollable Guide Body */}
            <div className="flex-1 min-h-0 overflow-y-auto numa-scroll pr-0.5 space-y-2.5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] min-w-0">
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {selectedTagInfo.level} · {selectedTagInfo.label}
                    </span>
                  </div>
                  {selectedRec && (
                    <span
                      className={`text-[10px] font-medium px-1.5 py-0.5 rounded border shrink-0 ${
                        PRIORITY_SHORT[selectedRec.priority].className
                      }`}
                    >
                      {PRIORITY_SHORT[selectedRec.priority].label}攻克
                    </span>
                  )}
                </div>
                <h3 className="mt-0.5 text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  {staticGuide.name}
                </h3>
                {selectedRec && (
                  <p className="mt-1 text-[11px] leading-snug text-[#71717A] dark:text-[#A1A1AA]">
                    {selectedRec.reason}
                  </p>
                )}
              </div>

              <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] px-3 py-2 space-y-0.5">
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

              {/* Collapsible Pitfall (collapsed by default on short screens) */}
              <div className="rounded-xl bg-amber-50/75 dark:bg-amber-950/25 border border-amber-500/25 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setPitfallOpen((v) => !v)}
                  aria-expanded={pitfallOpen}
                  className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] font-medium text-amber-800 dark:text-amber-200"
                >
                  <span>常见避坑</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      pitfallOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                <div className="numa-collapse" data-open={pitfallOpen}>
                  <div className="numa-collapse-inner">
                    <div className="px-3 pb-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                      {staticGuide.pitfall}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Pinned Action Bar */}
            <div className="shrink-0 flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => onStartTagDrill(selectedTag, 10)}
                className="numa-btn-primary numa-btn-h-sm flex-1 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium flex items-center justify-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>立即专项练 10 题</span>
              </button>
              <button
                type="button"
                onClick={() => setCoachSubTab('lesson')}
                className="px-3 numa-btn-h-sm rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] inline-flex items-center gap-1 shrink-0 numa-press"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI 精讲</span>
              </button>
            </div>
          </section>
        )}

        {coachSubTab === 'lesson' && (
          <section className="flex-1 min-h-0 flex flex-col numa-surface rounded-2xl numa-card-pad-sm space-y-2.5">
            {/* Compact Top Controls */}
            <div className="shrink-0 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <GraduationCap className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                  <h3 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                    AI 轨迹精讲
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

              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={customQuestion}
                  onChange={(e) => setCustomQuestion(e.target.value)}
                  placeholder="可选困惑（如：为何借位总退格？）"
                  className="flex-1 min-w-0 h-9 px-3 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#FAFAFA] dark:bg-[#131317] text-xs text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#A1A1AA] focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  disabled={loading || !hasApiKey}
                  onClick={() => onGenerateLesson(selectedTag, customQuestion)}
                  className="numa-btn-primary px-3 h-9 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium inline-flex items-center justify-center gap-1 shrink-0 disabled:opacity-40"
                >
                  {loading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>{loading ? '生成中' : hasApiKey ? '生成精讲' : '需Key'}</span>
                </button>
              </div>

              {!hasApiKey && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="text-[11px] text-[#2563EB] dark:text-[#60A5FA] underline"
                >
                  前往「设置」填写 API Key
                </button>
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
            </div>

            {/* Scrollable Lesson Content */}
            <div className="flex-1 min-h-0 overflow-y-auto numa-scroll pr-0.5 space-y-2.5">
              {lessons.length > 0 && (
                <div className="pt-2 border-t border-[#EAEAEA] dark:border-white/[0.06] space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    <span>已保存笔记 ({lessons.length})</span>
                    {lessons.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setLessonsExpanded((prev) => !prev)}
                        className="text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA]"
                      >
                        {lessonsExpanded ? '收起' : `全部 (${lessons.length})`}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {visibleLessons.map((lesson) => {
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
                          className={`px-2.5 h-7 max-w-full truncate rounded-lg text-[11px] font-medium border transition-colors ${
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

              {activeLesson ? (
                <div className="pt-2 border-t border-[#EAEAEA] dark:border-white/[0.06] space-y-2.5">
                  <div>
                    <h4 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                      {activeLesson.title}
                    </h4>
                    <p className="text-[10.5px] font-num text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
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
                    <div className="space-y-2.5 numa-view-in">
                      <div className="rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] border border-[#E4E4E7]/80 dark:border-white/[0.06] p-2.5 space-y-1">
                        <div className="text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA]">
                          核心速算方法
                        </div>
                        <p className="text-xs leading-relaxed text-[#09090B] dark:text-[#FAFAFA]">
                          {activeLesson.core_method}
                        </p>
                      </div>

                      <div className="space-y-1">
                        <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                          错因 / 卡顿分析
                        </div>
                        <p className="text-xs leading-relaxed text-[#3F3F46] dark:text-[#D4D4D8]">
                          {activeLesson.why_it_happens}
                        </p>
                      </div>

                      {activeLesson.walkthrough.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                            分步拆解例题
                          </div>
                          {activeLesson.walkthrough.map((ex, idx) => (
                            <div
                              key={idx}
                              className="rounded-xl border border-[#EAEAEA] dark:border-white/[0.07] p-2.5 space-y-1"
                            >
                              <div className="text-sm font-semibold font-num tabular-nums text-[#09090B] dark:text-[#FAFAFA]">
                                {ex.expression} ={' '}
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  {ex.answer}
                                </span>
                              </div>
                              <ol className="space-y-0.5">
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
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2 numa-view-in">
                      {activeLesson.micro_drills.map((drill, idx) => {
                        const revealed = Boolean(revealedDrills[idx]);
                        return (
                          <div
                            key={idx}
                            className="rounded-xl border border-[#EAEAEA] dark:border-white/[0.07] p-2.5 space-y-1.5"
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
                                {revealed ? '收起' : '看思路'}
                              </button>
                            </div>
                            {revealed && (
                              <div className="pt-1 border-t border-[#EAEAEA] dark:border-white/[0.06] space-y-0.5 numa-pop-in">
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
                    <span>前往教练追问</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  结合你的答题轨迹，点击「生成精讲」创建专属微课。
                </div>
              )}
            </div>
          </section>
        )}

        {coachSubTab === 'chat' && (
          <section className="flex-1 min-h-0 flex flex-col numa-surface rounded-2xl numa-card-pad-sm space-y-2.5">
            {activeLesson ? (
              <>
                <div className="shrink-0 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA] min-w-0">
                      <MessageSquare className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                      <span className="truncate">{activeLesson.title}</span>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="px-2 h-6 rounded-lg bg-[#F4F4F5] dark:bg-white/[0.06] text-[10.5px] font-num text-[#52525B] dark:text-[#A1A1AA] shrink-0"
                    >
                      {activePreset.shortName}
                    </button>
                  </div>

                  {lessons.length > 1 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                      {visibleLessons.map((lesson) => {
                        const selected = activeLesson.id === lesson.id;
                        return (
                          <button
                            key={lesson.id}
                            type="button"
                            onClick={() => setManualLessonId(lesson.id)}
                            className={`px-2.5 h-7 shrink-0 whitespace-nowrap rounded-lg text-[11px] font-medium border transition-colors ${
                              selected
                                ? 'bg-[#2563EB] text-white border-transparent'
                                : 'bg-[#FAFAFA] dark:bg-white/[0.03] text-[#52525B] dark:text-[#A1A1AA] border-[#EAEAEA] dark:border-white/[0.08]'
                            }`}
                          >
                            {lesson.title}
                          </button>
                        );
                      })}
                      {lessons.length > 3 && (
                        <button
                          type="button"
                          onClick={() => setLessonsExpanded((prev) => !prev)}
                          className="text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] shrink-0 px-1"
                        >
                          {lessonsExpanded ? '收起' : `更多(${lessons.length})`}
                        </button>
                      )}
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 p-2 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2 numa-pop-in"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="leading-relaxed break-words">{error}</span>
                    </div>
                  )}
                </div>

                {/* Scrollable chat body */}
                <div className="flex-1 min-h-0 overflow-y-auto numa-scroll pr-0.5">
                  {(activeLesson.chat ?? []).length > 0 ? (
                    <div className="space-y-2">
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
                        快捷追问：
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
                </div>

                {/* Pinned Input Bar */}
                <form onSubmit={(e) => void handleSend(e)} className="shrink-0 flex gap-2">
                  <input
                    type="text"
                    value={followUpInput}
                    onChange={(e) => setFollowUpInput(e.target.value)}
                    disabled={replying || !hasApiKey}
                    placeholder="追问拆数细节与按键节奏..."
                    className="flex-1 min-w-0 h-9 px-3 rounded-xl border border-[#EAEAEA] dark:border-white/[0.08] bg-[#FAFAFA] dark:bg-[#131317] text-xs text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#A1A1AA] focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={replying || !hasApiKey || !followUpInput.trim()}
                    className="numa-btn-primary px-3 h-9 rounded-xl bg-[#2563EB] text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0 disabled:opacity-40"
                  >
                    {replying ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>{replying ? '思考' : '发送'}</span>
                  </button>
                </form>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center py-6 text-center space-y-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#F4F4F6] dark:bg-white/[0.06] flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA]">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                    请先生成一节 AI 精讲微课
                  </h3>
                  <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                    生成微课后即可针对具体算式和按键路径多轮追问。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCoachSubTab('lesson')}
                  className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B] text-xs font-medium numa-press"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>前往 AI 精讲</span>
                </button>
              </div>
            )}
          </section>
        )}
      </div>

      {/* All-23-Tags Bottom Drawer */}
      {pickerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px] numa-view-in"
          onClick={() => setPickerOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="选择全部题型"
            className="w-full max-w-md max-h-[75dvh] flex flex-col rounded-t-3xl bg-white dark:bg-[#111115] border-t border-x border-[#E4E4E7] dark:border-white/[0.1] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                全部题型（{selectedTagInfo.level} · {selectedTagInfo.shortLabel ?? selectedTagInfo.label}）
              </div>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                aria-label="关闭题型选择"
                className="w-7 h-7 rounded-lg bg-[#F4F5F8] dark:bg-white/[0.06] flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] numa-press"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="shrink-0 grid grid-cols-6 gap-1">
              {LEVEL_CATALOG.map((lvl) => {
                const isLvlActive = lvl.id === pickerLevel;
                const hasSelectedInside = lvl.tags.includes(selectedTag);
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => setPickerLevel(lvl.id)}
                    className={`h-8 rounded-lg text-[11px] font-num font-semibold flex items-center justify-center gap-1 transition-colors ${
                      isLvlActive
                        ? 'bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B]'
                        : 'bg-[#F4F5F8] dark:bg-white/[0.05] text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    <span>{lvl.id}</span>
                    {hasSelectedInside && !isLvlActive && (
                      <span className="w-1 h-1 rounded-full bg-[#2563EB] dark:bg-[#60A5FA]" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="shrink-0 text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
              {activeLevelInfo.id} · {activeLevelInfo.title}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto numa-scroll space-y-1.5 pr-0.5">
              {activeLevelInfo.tags.map((tId) => {
                const info = TAG_CATALOG[tId];
                const stat = tagStatMap.get(tId);
                const rec = recMap.get(tId);
                const selected = tId === selectedTag;
                return (
                  <button
                    key={tId}
                    type="button"
                    onClick={() => {
                      handleSelectTag(tId);
                      setPickerOpen(false);
                    }}
                    className={`w-full rounded-xl px-3 py-2 border text-left transition-colors ${
                      selected
                        ? 'border-[#2563EB] bg-[#EFF6FF] dark:border-[#60A5FA]/50 dark:bg-[#1E3A8A]/25'
                        : 'border-[#EAEAEA] dark:border-white/[0.07] bg-[#FAFAFA] dark:bg-white/[0.03] hover:bg-[#F4F4F5] dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                          {info.label}
                        </span>
                        {rec && (
                          <span
                            className={`text-[9.5px] font-medium px-1.5 py-[1px] rounded border shrink-0 ${
                              PRIORITY_SHORT[rec.priority].className
                            }`}
                          >
                            {PRIORITY_SHORT[rec.priority].label}
                          </span>
                        )}
                      </div>
                      {selected && (
                        <Check className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 text-[10.5px] font-num text-[#71717A] dark:text-[#A1A1AA]">
                      <span className="truncate">例：{info.example}</span>
                      <span className="shrink-0 tabular-nums">
                        {stat
                          ? `${Math.round(stat.accuracy * 100)}% · ${(stat.avgMs / 1000).toFixed(1)}s`
                          : '未练习'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

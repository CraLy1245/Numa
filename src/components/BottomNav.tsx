import { useRef, type PointerEvent } from 'react';
import { BarChart3, CalendarCheck, Compass, Settings, Zap } from 'lucide-react';
import type { TabId } from '../types/numa';
import { triggerImmediateControlFeedback } from '../engine/touchFeedback';

interface BottomNavProps {
  activeTab: TabId;
  onChange: (tab: TabId) => void;
  planDot?: 'loading' | 'ready' | 'error' | null;
  pendingAnalysisCount?: number;
  checkedInToday?: boolean;
  statsReviewCount?: number;
}

const TABS: { id: TabId; label: string; icon: typeof Zap }[] = [
  { id: 'train', label: '训练', icon: Zap },
  { id: 'checkin', label: '打卡', icon: CalendarCheck },
  { id: 'plan', label: '计划', icon: Compass },
  { id: 'stats', label: '统计', icon: BarChart3 },
  { id: 'settings', label: '设置', icon: Settings },
];

export function BottomNav({
  activeTab,
  onChange,
  planDot = null,
  pendingAnalysisCount = 0,
  checkedInToday = false,
  statsReviewCount = 0,
}: BottomNavProps) {
  const lastPointerAtRef = useRef<Record<string, number>>({});
  const activeIndex = Math.max(
    0,
    TABS.findIndex((t) => t.id === activeTab)
  );

  const handlePointerDown = (e: PointerEvent<HTMLButtonElement>, tabId: TabId) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    lastPointerAtRef.current[tabId] = performance.now();
    if (tabId !== activeTab) {
      triggerImmediateControlFeedback('ui');
      onChange(tabId);
    }
  };

  const handleClick = (tabId: TabId) => {
    if (performance.now() - (lastPointerAtRef.current[tabId] ?? 0) < 500) return;
    if (tabId !== activeTab) {
      triggerImmediateControlFeedback('ui');
      onChange(tabId);
    }
  };

  return (
    <nav
      aria-label="主导航"
      className="shrink-0 relative z-30 w-full numa-nav-dock pb-safe touch-none"
    >
      <div
        className="relative grid grid-cols-5 mx-1.5"
        style={{ height: 'var(--numa-nav-h, 58px)' }}
      >
        {/* Sliding capsule & top cobalt accent bar */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 flex flex-col items-center justify-center will-change-transform"
          style={{
            width: '20%',
            transform: `translate3d(${activeIndex * 100}%, 0, 0)`,
            transition: 'transform 220ms var(--ease-dock-spring)',
          }}
        >
          <span className="numa-nav-beam absolute top-0" />
          <div className="w-[82%] h-[calc(100%-10px)] rounded-xl bg-[#09090B]/[0.055] dark:bg-white/[0.085] border border-black/[0.04] dark:border-white/[0.07] shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-transform duration-150" />
        </div>

        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-numa-feedback="custom"
              onPointerDown={(e) => handlePointerDown(e, tab.id)}
              onClick={() => handleClick(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className="relative z-10 flex flex-col items-center justify-center min-h-[48px] group focus-visible:outline-none"
            >
              <span
                className={`flex flex-col items-center justify-center gap-1 transition-[color,transform] duration-150 ease-out group-data-[pressed=true]:scale-[0.90] group-data-[pressed=true]:duration-0 group-active:scale-[0.90] ${
                  isActive
                    ? 'text-[#09090B] dark:text-[#FAFAFA]'
                    : 'text-[#8E8E98] dark:text-[#71717A] group-hover:text-[#3F3F46] dark:group-hover:text-[#A1A1AA]'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon
                    className={`w-[18px] h-[18px] transition-[color,transform] duration-180 [transition-timing-function:var(--ease-dock)] ${
                      isActive
                        ? 'text-[#2563EB] dark:text-[#60A5FA] -translate-y-[1.5px] scale-[1.08]'
                        : 'translate-y-0 scale-100'
                    }`}
                    strokeWidth={isActive ? 2.2 : 1.75}
                  />

                  {tab.id === 'checkin' && checkedInToday && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -right-1.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#07070A]"
                    />
                  )}

                  {tab.id === 'plan' &&
                    (planDot ? (
                      <span
                        aria-hidden="true"
                        className={`absolute -top-0.5 -right-1.5 w-2 h-2 rounded-full ring-2 ring-white dark:ring-[#07070A] ${
                          planDot === 'loading'
                            ? 'bg-[#2563EB] dark:bg-[#60A5FA]'
                            : planDot === 'error'
                              ? 'bg-rose-500'
                              : 'bg-emerald-500'
                        }`}
                      />
                    ) : pendingAnalysisCount > 0 ? (
                      <span
                        aria-hidden="true"
                        className="absolute -top-1 -right-2.5 px-1 min-w-[14px] h-[14px] rounded-full bg-[#2563EB] dark:bg-[#3B82F6] text-white text-[9px] font-num font-semibold leading-none inline-flex items-center justify-center ring-2 ring-white dark:ring-[#07070A]"
                      >
                        {pendingAnalysisCount > 99 ? '99+' : pendingAnalysisCount}
                      </span>
                    ) : null)}

                  {tab.id === 'stats' && statsReviewCount > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-1 -right-2.5 px-1 min-w-[14px] h-[14px] rounded-full bg-rose-500 text-white text-[9px] font-num font-semibold leading-none inline-flex items-center justify-center ring-2 ring-white dark:ring-[#07070A]"
                    >
                      {statsReviewCount > 99 ? '99+' : statsReviewCount}
                    </span>
                  )}
                </span>

                <span className="text-[11px] font-medium leading-none whitespace-nowrap">
                  {tab.label}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

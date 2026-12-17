import { BarChart3, CalendarCheck, Settings, Zap } from 'lucide-react';
import type { TabId } from '../types/numa';

interface BottomNavProps {
  activeTab: TabId;
  onChange: (tab: TabId) => void;
}

const TABS: { id: TabId; label: string; icon: typeof Zap }[] = [
  { id: 'train', label: '训练', icon: Zap },
  { id: 'plan', label: '计划', icon: CalendarCheck },
  { id: 'stats', label: '统计', icon: BarChart3 },
  { id: 'settings', label: '设置', icon: Settings },
];

export function BottomNav({ activeTab, onChange }: BottomNavProps) {
  return (
    <nav
      aria-label="主导航"
      className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md z-40 bg-[#FAFAFA]/92 dark:bg-[#000000]/92 backdrop-blur-md border-t border-[#EAEAEA] dark:border-[#27272A] pb-safe"
    >
      <div className="grid grid-cols-4 h-15 px-2">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className="flex items-center justify-center min-h-[48px] group focus-visible:outline-none"
            >
              <span
                className={`flex flex-col items-center justify-center gap-1 px-4 py-1.5 rounded-xl transition-[background-color,color,transform] duration-200 ease-out group-active:scale-[0.95] ${
                  isActive
                    ? 'bg-[#EAEAEA]/70 dark:bg-[#1C1C20] text-[#09090B] dark:text-[#FAFAFA]'
                    : 'text-[#A1A1AA] dark:text-[#71717A] group-hover:text-[#52525B] dark:group-hover:text-[#A1A1AA]'
                }`}
              >
                <Icon
                  className="w-[19px] h-[19px]"
                  strokeWidth={isActive ? 2.2 : 1.75}
                />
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

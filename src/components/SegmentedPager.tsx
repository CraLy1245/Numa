import { useRef, type KeyboardEvent } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface SegmentedPagerItem<T extends string> {
  id: T;
  label: string;
  icon?: LucideIcon;
  badge?: number | string;
  dot?: 'emerald' | 'blue' | 'rose';
}

interface SegmentedPagerProps<T extends string> {
  items: SegmentedPagerItem<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  size?: 'md' | 'sm';
  className?: string;
}

export function SegmentedPager<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  className = '',
}: SegmentedPagerProps<T>) {
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeIdx = Math.max(
    0,
    items.findIndex((item) => item.id === value)
  );
  const count = Math.max(1, items.length);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const delta = e.key === 'ArrowRight' ? 1 : -1;
    const nextIdx = (idx + delta + items.length) % items.length;
    onChange(items[nextIdx].id);
    btnRefs.current[nextIdx]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`relative grid p-1 select-none bg-[#EAEAEF]/90 dark:bg-[#131317] border border-[#E4E4E7]/80 dark:border-white/[0.06] ${
        size === 'sm' ? 'rounded-[11px]' : 'rounded-xl'
      } ${className}`}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      {/* Hardware-accelerated sliding optical pill */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute top-1 bottom-1 left-1 bg-white dark:bg-[#23232A] shadow-[0_1px_3px_rgba(9,9,11,0.09),inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.09)] ${
          size === 'sm' ? 'rounded-[8px]' : 'rounded-[9px]'
        }`}
        style={{
          width: `calc((100% - 8px) / ${count})`,
          transform: `translate3d(${activeIdx * 100}%, 0, 0)`,
          transition: 'transform 280ms var(--ease-out-expo)',
        }}
      >
        <span
          className="absolute inset-x-3 top-0 h-[1px] bg-gradient-to-r from-transparent via-[#2563EB]/45 dark:via-[#60A5FA]/55 to-transparent"
          aria-hidden="true"
        />
      </div>

      {items.map((item, idx) => {
        const Icon = item.icon;
        const isActive = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`relative z-10 flex items-center justify-center gap-1 min-w-0 px-1.5 font-medium transition-colors duration-150 focus-visible:outline-none ${
              size === 'sm' ? 'h-7 text-[11px]' : 'h-8 text-xs'
            } ${
              isActive
                ? 'text-[#09090B] dark:text-[#FAFAFA]'
                : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#27272A] dark:hover:text-[#E4E4E7]'
            }`}
          >
            {Icon && (
              <Icon
                className={`shrink-0 transition-colors duration-150 ${
                  size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5'
                } ${
                  isActive
                    ? 'text-[#2563EB] dark:text-[#60A5FA]'
                    : 'text-current opacity-80'
                }`}
              />
            )}
            <span className="truncate">{item.label}</span>
            {item.badge !== undefined && item.badge !== 0 && (
              <span
                className={`px-1.5 py-[1px] rounded-full text-[10px] font-num tabular-nums leading-tight shrink-0 ${
                  isActive
                    ? 'bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#3B82F6]/20 dark:text-[#93C5FD]'
                    : 'bg-black/[0.06] dark:bg-white/[0.08] text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                {item.badge}
              </span>
            )}
            {item.dot && (
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  item.dot === 'emerald'
                    ? 'bg-emerald-500'
                    : item.dot === 'rose'
                      ? 'bg-rose-500'
                      : 'bg-[#2563EB] dark:bg-[#60A5FA] animate-pulse'
                }`}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

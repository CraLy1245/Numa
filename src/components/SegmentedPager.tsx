import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import { triggerImmediateControlFeedback } from '../engine/touchFeedback';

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
  const lastPointerAtRef = useRef<Record<string, number>>({});
  const activeIdx = Math.max(
    0,
    items.findIndex((item) => item.id === value)
  );
  const count = Math.max(1, items.length);
  const isDense = count >= 4;
  const isUltraDense = count >= 6;

  const handlePointerDown = (e: PointerEvent<HTMLButtonElement>, id: T) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    lastPointerAtRef.current[id] = performance.now();
    if (id !== value) {
      triggerImmediateControlFeedback('ui');
      onChange(id);
    }
  };

  const handleClick = (id: T) => {
    if (performance.now() - (lastPointerAtRef.current[id] ?? 0) < 500) return;
    if (id !== value) {
      triggerImmediateControlFeedback('ui');
      onChange(id);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const delta = e.key === 'ArrowRight' ? 1 : -1;
    const nextIdx = (idx + delta + items.length) % items.length;
    triggerImmediateControlFeedback('ui');
    onChange(items[nextIdx].id);
    btnRefs.current[nextIdx]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`relative grid p-1 select-none touch-none bg-[#EAEAEF]/90 dark:bg-[#131317] border border-[#E4E4E7]/80 dark:border-white/[0.06] ${
        size === 'sm' ? 'rounded-[11px]' : 'rounded-xl'
      } ${className}`}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      {/* Hardware-accelerated sliding pill */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute top-1 bottom-1 left-1 bg-white dark:bg-[#23232A] shadow-[0_1px_3px_rgba(9,9,11,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] dark:shadow-[0_2px_6px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.08)] ${
          size === 'sm' ? 'rounded-[8px]' : 'rounded-[9px]'
        }`}
        style={{
          width: `calc((100% - 8px) / ${count})`,
          transform: `translate3d(${activeIdx * 100}%, 0, 0)`,
          transition: 'transform 180ms var(--ease-spring)',
        }}
      />

      {items.map((item, idx) => {
        const Icon = item.icon;
        const isActive = item.id === value;
        const badgeText =
          typeof item.badge === 'number' && item.badge > 99
            ? '99+'
            : item.badge;
        return (
          <button
            key={item.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            data-numa-feedback="custom"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            onPointerDown={(e) => handlePointerDown(e, item.id)}
            onClick={() => handleClick(item.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`relative z-10 flex items-center justify-center min-w-0 font-medium transition-colors duration-120 focus-visible:outline-none ${
              isUltraDense
                ? 'gap-0.5 px-0.5'
                : isDense
                  ? 'gap-0.5 px-1'
                  : 'gap-1 px-1.5'
            } ${
              size === 'sm'
                ? 'h-7 text-[11px]'
                : isDense
                  ? 'h-8 text-[11.5px]'
                  : 'h-8 text-xs'
            } ${
              isActive
                ? 'text-[#09090B] dark:text-[#FAFAFA]'
                : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#27272A] dark:hover:text-[#E4E4E7]'
            }`}
          >
            {Icon && (
              <Icon
                className={`shrink-0 transition-colors duration-120 ${
                  size === 'sm' || isDense ? 'w-3 h-3' : 'w-3.5 h-3.5'
                } ${
                  isActive
                    ? 'text-[#2563EB] dark:text-[#60A5FA]'
                    : 'text-current opacity-80'
                }`}
              />
            )}
            <span className="whitespace-nowrap leading-none">{item.label}</span>
            {badgeText !== undefined && badgeText !== 0 && (
              <span
                className={`rounded-full font-num tabular-nums leading-none shrink-0 inline-flex items-center justify-center ${
                  isDense
                    ? 'px-1 min-w-[15px] h-[14px] text-[9.5px]'
                    : 'px-1.5 py-[1px] text-[10px]'
                } ${
                  isActive
                    ? 'bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#3B82F6]/20 dark:text-[#93C5FD]'
                    : 'bg-black/[0.06] dark:bg-white/[0.08] text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                {badgeText}
              </span>
            )}
            {item.dot && (
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  item.dot === 'emerald'
                    ? 'bg-emerald-500'
                    : item.dot === 'rose'
                      ? 'bg-rose-500'
                      : 'bg-[#2563EB] dark:bg-[#60A5FA]'
                }`}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

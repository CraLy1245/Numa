import { useEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { triggerImmediateControlFeedback } from '../engine/touchFeedback';

export interface AutoPageSizeOptions {
  reservedHeight?: number;
  min?: number;
  max?: number;
  fallback?: number;
}

/**
 * Computes how many list rows fit inside a measured container without causing vertical scroll.
 * Always attach containerRef to a bounded flex-1 wrapper whose height does NOT depend on row count.
 */
export function useAutoPageSize(
  containerRef: RefObject<HTMLElement | null>,
  rowHeight: number,
  options: AutoPageSizeOptions = {}
): number {
  const {
    reservedHeight = 0,
    min = 2,
    max = 10,
    fallback = 4,
  } = options;
  const [pageSize, setPageSize] = useState(fallback);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const recalc = (height: number) => {
      if (height <= 0) return;
      const available = Math.max(0, height - reservedHeight);
      const next = Math.max(
        min,
        Math.min(max, Math.floor(available / Math.max(1, rowHeight)))
      );
      setPageSize((prev) => (prev === next ? prev : next));
    };

    recalc(el.clientHeight);

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        recalc(entry.contentRect.height);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [containerRef, rowHeight, reservedHeight, min, max]);

  return pageSize;
}

export function usePagination<T>(
  items: T[],
  pageSize: number,
  resetKey?: string
) {
  const [page, setPage] = useState(0);
  const prevPageRef = useRef(0);

  useEffect(() => {
    setPage(0);
  }, [resetKey]);

  const totalPages = Math.max(1, Math.ceil(items.length / Math.max(1, pageSize)));
  const safePage = Math.min(page, totalPages - 1);

  useEffect(() => {
    if (safePage !== page) {
      setPage(safePage);
    }
  }, [page, safePage]);

  const direction =
    safePage === prevPageRef.current
      ? 'initial'
      : safePage > prevPageRef.current
        ? 'forward'
        : 'backward';

  useEffect(() => {
    prevPageRef.current = safePage;
  }, [safePage]);

  const pageItems = useMemo(
    () => items.slice(safePage * pageSize, (safePage + 1) * pageSize),
    [items, safePage, pageSize]
  );

  return {
    page: safePage,
    totalPages,
    pageItems,
    direction,
    setPage: (next: number) =>
      setPage(Math.max(0, Math.min(totalPages - 1, next))),
    prev: () => setPage((p) => Math.max(0, p - 1)),
    next: () => setPage((p) => Math.min(totalPages - 1, p + 1)),
  };
}

interface ListPagerProps {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  compact?: boolean;
  className?: string;
}

export function ListPager({
  page,
  totalPages,
  onChange,
  compact = false,
  className = '',
}: ListPagerProps) {
  const lastPointerAtRef = useRef<Record<string, number>>({});

  if (totalPages <= 1) return null;

  const handlePointerDown = (
    e: PointerEvent<HTMLButtonElement>,
    key: string,
    targetPage: number,
    disabled: boolean
  ) => {
    if (disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    lastPointerAtRef.current[key] = performance.now();
    if (targetPage !== page) {
      triggerImmediateControlFeedback('ui');
      onChange(targetPage);
    }
  };

  const handleClick = (key: string, targetPage: number, disabled: boolean) => {
    if (disabled) return;
    if (performance.now() - (lastPointerAtRef.current[key] ?? 0) < 500) return;
    if (targetPage !== page) {
      triggerImmediateControlFeedback('ui');
      onChange(targetPage);
    }
  };

  const prevDisabled = page <= 0;
  const nextDisabled = page >= totalPages - 1;
  const prevTarget = Math.max(0, page - 1);
  const nextTarget = Math.min(totalPages - 1, page + 1);

  return (
    <div
      className={`shrink-0 flex items-center justify-between gap-2 touch-none ${
        compact ? 'pt-1.5' : 'pt-2'
      } ${className}`}
      role="navigation"
      aria-label="列表分页"
    >
      <button
        type="button"
        disabled={prevDisabled}
        data-numa-feedback="custom"
        onPointerDown={(e) => handlePointerDown(e, 'prev', prevTarget, prevDisabled)}
        onClick={() => handleClick('prev', prevTarget, prevDisabled)}
        className={`inline-flex items-center gap-0.5 rounded-lg border border-[#E4E4E7] dark:border-white/[0.08] bg-white/80 dark:bg-[#141418] text-[11px] font-medium text-[#3F3F46] dark:text-[#D4D4D8] disabled:opacity-35 numa-press ${
          compact ? 'px-2 h-6' : 'px-2.5 h-7'
        }`}
      >
        <ChevronLeft className="w-3.5 h-3.5" />
        <span>上一页</span>
      </button>

      <div className="flex items-center gap-2">
        {totalPages <= 6 && (
          <div className="flex items-center gap-1" aria-hidden="true">
            {Array.from({ length: totalPages }).map((_, idx) => (
              <button
                key={idx}
                type="button"
                tabIndex={-1}
                data-numa-feedback="custom"
                onPointerDown={(e) => handlePointerDown(e, `dot-${idx}`, idx, false)}
                onClick={() => handleClick(`dot-${idx}`, idx, false)}
                className={`h-1.5 rounded-full transition-all duration-150 ${
                  idx === page
                    ? 'w-4 bg-[#2563EB] dark:bg-[#60A5FA]'
                    : 'w-1.5 bg-[#D4D4D8] dark:bg-[#3F3F46]'
                }`}
              />
            ))}
          </div>
        )}
        <span className="text-[11px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
          {page + 1} / {totalPages}
        </span>
      </div>

      <button
        type="button"
        disabled={nextDisabled}
        data-numa-feedback="custom"
        onPointerDown={(e) => handlePointerDown(e, 'next', nextTarget, nextDisabled)}
        onClick={() => handleClick('next', nextTarget, nextDisabled)}
        className={`inline-flex items-center gap-0.5 rounded-lg border border-[#E4E4E7] dark:border-white/[0.08] bg-white/80 dark:bg-[#141418] text-[11px] font-medium text-[#3F3F46] dark:text-[#D4D4D8] disabled:opacity-35 numa-press ${
          compact ? 'px-2 h-6' : 'px-2.5 h-7'
        }`}
      >
        <span>下一页</span>
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

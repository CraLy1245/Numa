import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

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
  className?: string;
}

export function ListPager({
  page,
  totalPages,
  onChange,
  className = '',
}: ListPagerProps) {
  if (totalPages <= 1) return null;

  return (
    <div
      className={`flex items-center justify-between gap-2 pt-2.5 ${className}`}
      role="navigation"
      aria-label="列表分页"
    >
      <button
        type="button"
        disabled={page <= 0}
        onClick={() => onChange(Math.max(0, page - 1))}
        className="inline-flex items-center gap-0.5 px-2.5 h-8 rounded-lg border border-[#E4E4E7] dark:border-white/[0.08] bg-white/80 dark:bg-[#141418] text-[11px] font-medium text-[#3F3F46] dark:text-[#D4D4D8] disabled:opacity-35 numa-press"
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
                onClick={() => onChange(idx)}
                className={`h-1.5 rounded-full transition-all duration-200 ${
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
        disabled={page >= totalPages - 1}
        onClick={() => onChange(Math.min(totalPages - 1, page + 1))}
        className="inline-flex items-center gap-0.5 px-2.5 h-8 rounded-lg border border-[#E4E4E7] dark:border-white/[0.08] bg-white/80 dark:bg-[#141418] text-[11px] font-medium text-[#3F3F46] dark:text-[#D4D4D8] disabled:opacity-35 numa-press"
      >
        <span>下一页</span>
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

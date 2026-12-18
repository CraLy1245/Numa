import { useEffect, useRef, type ReactNode, type TouchEvent } from 'react';

interface PagedViewportProps {
  activeIndex: number;
  pageCount: number;
  pageKey: string;
  onChangeIndex?: (nextIndex: number) => void;
  swipeEnabled?: boolean;
  className?: string;
  contentClassName?: string;
  children: ReactNode;
}

export function PagedViewport({
  activeIndex,
  pageCount,
  pageKey,
  onChangeIndex,
  swipeEnabled = true,
  className = '',
  contentClassName = 'px-5 pb-4',
  children,
}: PagedViewportProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const prevIndexRef = useRef(activeIndex);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const direction =
    activeIndex === prevIndexRef.current
      ? 'initial'
      : activeIndex > prevIndexRef.current
        ? 'forward'
        : 'backward';

  useEffect(() => {
    prevIndexRef.current = activeIndex;
  }, [activeIndex]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [pageKey]);

  const animClass =
    direction === 'forward'
      ? 'numa-page-forward'
      : direction === 'backward'
        ? 'numa-page-backward'
        : 'numa-view-in';

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (!swipeEnabled || !onChangeIndex || pageCount <= 1) {
      touchStartRef.current = null;
      return;
    }
    if (e.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        'input, textarea, select, button[role="switch"], [data-no-swipe="true"], .recharts-wrapper'
      )
    ) {
      touchStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || !onChangeIndex || e.changedTouches.length === 0) return;

    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;

    if (Math.abs(dx) >= 52 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0 && activeIndex < pageCount - 1) {
        onChangeIndex(activeIndex + 1);
      } else if (dx > 0 && activeIndex > 0) {
        onChangeIndex(activeIndex - 1);
      }
    }
  };

  return (
    <div
      ref={scrollRef}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain numa-scroll ${className}`}
    >
      <div key={pageKey} className={`${animClass} ${contentClassName}`}>
        {children}
      </div>
    </div>
  );
}

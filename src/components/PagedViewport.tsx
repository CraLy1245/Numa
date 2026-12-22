import { useEffect, useRef, type ReactNode, type TouchEvent } from 'react';

export interface PagedViewportPage {
  key: string;
  render: () => ReactNode;
}

interface PagedViewportProps {
  activeIndex: number;
  pageCount: number;
  pageKey: string;
  onChangeIndex?: (nextIndex: number) => void;
  swipeEnabled?: boolean;
  className?: string;
  contentClassName?: string;
  pages?: PagedViewportPage[];
  children?: ReactNode;
}

export function PagedViewport({
  activeIndex,
  pageCount,
  pageKey,
  onChangeIndex,
  swipeEnabled = false,
  className = '',
  contentClassName = 'px-5 pb-4',
  pages,
  children,
}: PagedViewportProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!pages && scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [pageKey, pages]);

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

    if (Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      if (dx < 0 && activeIndex < pageCount - 1) {
        onChangeIndex(activeIndex + 1);
      } else if (dx > 0 && activeIndex > 0) {
        onChangeIndex(activeIndex - 1);
      }
    }
  };

  if (pages && pages.length > 0) {
    return (
      <div
        onTouchStart={swipeEnabled ? handleTouchStart : undefined}
        onTouchEnd={swipeEnabled ? handleTouchEnd : undefined}
        className={`relative flex-1 min-h-0 overflow-hidden ${className}`}
      >
        {pages.map((p, idx) => {
          const isActive = idx === activeIndex || p.key === pageKey;
          const layerState = isActive
            ? 'active'
            : idx < activeIndex
              ? 'before'
              : 'after';
          return (
            <div
              key={p.key}
              data-state={layerState}
              data-page-key={p.key}
              aria-hidden={!isActive}
              className={`numa-page-layer flex flex-col overflow-y-auto overflow-x-hidden overscroll-contain numa-scroll ${contentClassName}`}
            >
              {p.render()}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      onTouchStart={swipeEnabled ? handleTouchStart : undefined}
      onTouchEnd={swipeEnabled ? handleTouchEnd : undefined}
      className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain numa-scroll flex flex-col ${className}`}
    >
      <div key={pageKey} className={`numa-view-in flex-1 min-h-0 flex flex-col ${contentClassName}`}>
        {children}
      </div>
    </div>
  );
}

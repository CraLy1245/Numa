import type { PointerEvent } from 'react';

export function useSpotlight() {
  const updateSpot = (e: PointerEvent<HTMLElement>, opacity: string) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    el.style.setProperty('--spot-x', `${x.toFixed(1)}px`);
    el.style.setProperty('--spot-y', `${y.toFixed(1)}px`);
    el.style.setProperty('--spot-opacity', opacity);
  };

  return {
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'touch') return;
      updateSpot(e, '1');
    },
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      updateSpot(e, '1');
    },
    onPointerLeave: (e: PointerEvent<HTMLElement>) => {
      e.currentTarget.style.setProperty('--spot-opacity', '0');
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'touch') {
        e.currentTarget.style.setProperty('--spot-opacity', '0');
      }
    },
    onPointerCancel: (e: PointerEvent<HTMLElement>) => {
      e.currentTarget.style.setProperty('--spot-opacity', '0');
    },
  };
}

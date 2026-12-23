import { playFeedbackTone, warmUpAudio } from './sound';
import { triggerHaptic } from './haptics';

const INTERACTIVE_SELECTOR =
  'button:not(:disabled), [role="button"]:not([aria-disabled="true"]), a[href]';
const SCROLL_CANCEL_DISTANCE_PX = 10;
const MIN_PRESS_FLASH_MS = 55;
const CLICK_DEDUPE_MS = 25;

let soundFeedbackEnabled = true;
let lastGlobalClickFeedbackAt = 0;

export function setGlobalSoundFeedback(enabled: boolean): void {
  soundFeedbackEnabled = enabled;
}

export function triggerImmediateControlFeedback(
  kind: 'ui' | 'tap' | 'util' = 'ui'
): void {
  playFeedbackTone(kind, soundFeedbackEnabled);
  triggerHaptic(kind === 'ui' ? 'selection' : 'light');
}

interface ActivePointerEntry {
  el: HTMLElement;
  x: number;
  y: number;
  downAt: number;
}

function findInteractiveElement(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest(INTERACTIVE_SELECTOR);
  return el instanceof HTMLElement ? el : null;
}

/**
 * Installs a global zero-latency pointer press controller:
 * - Immediately sets data-pressed="true" on pointerdown (bypasses Android WebView :active delay)
 * - Supports concurrent multi-finger typing on NumericKeypad via pointerId tracking
 * - Cancels press highlight on scroll drift > 10px
 * - Ensures fast taps still show a minimum 55ms crisp visual flash
 * - Plays subtle 'ui' click tick + 'selection' haptic unless marked data-numa-feedback="custom"|"none"
 */
export function installGlobalTouchFeedback(): () => void {
  if (typeof document === 'undefined') {
    return () => {};
  }

  const activePointers = new Map<number, ActivePointerEntry>();
  const releaseTimers = new Map<HTMLElement, number>();

  const clearReleaseTimer = (el: HTMLElement) => {
    const timer = releaseTimers.get(el);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      releaseTimers.delete(el);
    }
  };

  const hasOtherActivePointer = (el: HTMLElement): boolean => {
    for (const entry of activePointers.values()) {
      if (entry.el === el) return true;
    }
    return false;
  };

  const releaseElement = (el: HTMLElement, immediate: boolean, downAt: number) => {
    clearReleaseTimer(el);
    if (hasOtherActivePointer(el)) return;

    if (immediate) {
      el.removeAttribute('data-pressed');
      return;
    }

    const elapsed = performance.now() - downAt;
    const remaining = Math.max(0, MIN_PRESS_FLASH_MS - elapsed);
    if (remaining <= 0) {
      el.removeAttribute('data-pressed');
      return;
    }

    const timer = window.setTimeout(() => {
      releaseTimers.delete(el);
      if (!hasOtherActivePointer(el)) {
        el.removeAttribute('data-pressed');
      }
    }, remaining);
    releaseTimers.set(el, timer);
  };

  const handlePointerDown = (e: PointerEvent) => {
    warmUpAudio();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = findInteractiveElement(e.target);
    if (!el) return;

    clearReleaseTimer(el);
    el.setAttribute('data-pressed', 'true');
    activePointers.set(e.pointerId, {
      el,
      x: e.clientX,
      y: e.clientY,
      downAt: performance.now(),
    });
  };

  const handlePointerMove = (e: PointerEvent) => {
    const entry = activePointers.get(e.pointerId);
    if (!entry) return;
    if (Math.hypot(e.clientX - entry.x, e.clientY - entry.y) > SCROLL_CANCEL_DISTANCE_PX) {
      activePointers.delete(e.pointerId);
      releaseElement(entry.el, true, entry.downAt);
    }
  };

  const handlePointerUp = (e: PointerEvent) => {
    const entry = activePointers.get(e.pointerId);
    if (!entry) return;
    activePointers.delete(e.pointerId);
    releaseElement(entry.el, false, entry.downAt);
  };

  const handlePointerCancel = (e: PointerEvent) => {
    const entry = activePointers.get(e.pointerId);
    if (!entry) return;
    activePointers.delete(e.pointerId);
    releaseElement(entry.el, true, entry.downAt);
  };

  const handleClick = (e: MouseEvent) => {
    const el = findInteractiveElement(e.target);
    if (!el) return;

    const feedbackNode = el.closest('[data-numa-feedback]');
    const mode = feedbackNode?.getAttribute('data-numa-feedback');
    if (mode === 'custom' || mode === 'none') return;

    const now = performance.now();
    if (now - lastGlobalClickFeedbackAt < CLICK_DEDUPE_MS) return;
    lastGlobalClickFeedbackAt = now;

    playFeedbackTone('ui', soundFeedbackEnabled);
    triggerHaptic('selection');
  };

  const handleVisibilityChange = () => {
    if (!document.hidden && soundFeedbackEnabled) {
      warmUpAudio();
    }
  };

  document.addEventListener('pointerdown', handlePointerDown, { capture: true });
  document.addEventListener('pointermove', handlePointerMove, { passive: true });
  document.addEventListener('pointerup', handlePointerUp, { passive: true });
  document.addEventListener('pointercancel', handlePointerCancel, { passive: true });
  document.addEventListener('click', handleClick, { capture: true });
  document.addEventListener('visibilitychange', handleVisibilityChange);

  return () => {
    document.removeEventListener('pointerdown', handlePointerDown, { capture: true });
    document.removeEventListener('pointermove', handlePointerMove);
    document.removeEventListener('pointerup', handlePointerUp);
    document.removeEventListener('pointercancel', handlePointerCancel);
    document.removeEventListener('click', handleClick, { capture: true });
    document.removeEventListener('visibilitychange', handleVisibilityChange);

    for (const timer of releaseTimers.values()) {
      window.clearTimeout(timer);
    }
    releaseTimers.clear();

    for (const entry of activePointers.values()) {
      entry.el.removeAttribute('data-pressed');
    }
    activePointers.clear();
  };
}

export type HapticType = 'selection' | 'light' | 'medium' | 'success' | 'error';

interface NumaHapticsPlugin {
  trigger?: (options: { type: HapticType }) => Promise<void> | void;
}

interface CapacitorHapticsPlugin {
  impact?: (options: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void> | void;
  notification?: (options: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }) => Promise<void> | void;
}

interface WindowWithCapacitor extends Window {
  Capacitor?: {
    Plugins?: {
      NumaHaptics?: NumaHapticsPlugin;
      Haptics?: CapacitorHapticsPlugin;
    };
  };
}

/**
 * Lightweight native-compatible haptics bridge.
 * Prefers NumaHaptics (native View.performHapticFeedback for <2ms linear-motor response),
 * then Capacitor Haptics plugin, and falls back gracefully to navigator.vibrate.
 */
export function triggerHaptic(type: HapticType): void {
  if (typeof window === 'undefined') return;

  try {
    const plugins = (window as WindowWithCapacitor).Capacitor?.Plugins;

    const numaHaptics = plugins?.NumaHaptics;
    if (numaHaptics?.trigger) {
      const result = numaHaptics.trigger({ type });
      if (result && typeof (result as Promise<void>).catch === 'function') {
        (result as Promise<void>).catch(() => {});
      }
      return;
    }

    const capHaptics = plugins?.Haptics;
    if (capHaptics) {
      if ((type === 'selection' || type === 'light') && capHaptics.impact) {
        const result = capHaptics.impact({ style: 'LIGHT' });
        if (result && typeof (result as Promise<void>).catch === 'function') {
          (result as Promise<void>).catch(() => {});
        }
        return;
      }
      if (type === 'medium' && capHaptics.impact) {
        const result = capHaptics.impact({ style: 'MEDIUM' });
        if (result && typeof (result as Promise<void>).catch === 'function') {
          (result as Promise<void>).catch(() => {});
        }
        return;
      }
      if (type === 'success' && capHaptics.notification) {
        const result = capHaptics.notification({ type: 'SUCCESS' });
        if (result && typeof (result as Promise<void>).catch === 'function') {
          (result as Promise<void>).catch(() => {});
        }
        return;
      }
      if (type === 'error' && capHaptics.notification) {
        const result = capHaptics.notification({ type: 'ERROR' });
        if (result && typeof (result as Promise<void>).catch === 'function') {
          (result as Promise<void>).catch(() => {});
        }
        return;
      }
    }

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (type === 'selection') {
        navigator.vibrate(6);
      } else if (type === 'light') {
        navigator.vibrate(10);
      } else if (type === 'medium') {
        navigator.vibrate(16);
      } else if (type === 'success') {
        navigator.vibrate([12, 28, 18]);
      } else {
        navigator.vibrate([28, 34, 28]);
      }
    }
  } catch {
    // Safely ignore if browser blocks vibration prior to user gesture
  }
}

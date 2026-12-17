export type HapticType = 'light' | 'success' | 'error';

interface CapacitorHapticsPlugin {
  impact?: (options: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void> | void;
  notification?: (options: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }) => Promise<void> | void;
}

interface WindowWithCapacitor extends Window {
  Capacitor?: {
    Plugins?: {
      Haptics?: CapacitorHapticsPlugin;
    };
  };
}

/**
 * Lightweight native-compatible haptics bridge.
 * Prefers Capacitor Haptics plugin when running inside an Android/iOS APK,
 * and falls back gracefully to navigator.vibrate on mobile browsers.
 */
export function triggerHaptic(type: HapticType): void {
  if (typeof window === 'undefined') return;

  try {
    const capHaptics = (window as WindowWithCapacitor).Capacitor?.Plugins?.Haptics;
    if (capHaptics) {
      if (type === 'light' && capHaptics.impact) {
        void capHaptics.impact({ style: 'LIGHT' });
        return;
      }
      if (type === 'success' && capHaptics.notification) {
        void capHaptics.notification({ type: 'SUCCESS' });
        return;
      }
      if (type === 'error' && capHaptics.notification) {
        void capHaptics.notification({ type: 'ERROR' });
        return;
      }
    }

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (type === 'light') {
        navigator.vibrate(8);
      } else if (type === 'success') {
        navigator.vibrate([10, 32, 16]);
      } else {
        navigator.vibrate([26, 36, 26]);
      }
    }
  } catch {
    // Safely ignore if browser blocks vibration prior to user gesture
  }
}

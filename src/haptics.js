// Tactical haptic feedback abstraction
// - Android / Web Vibration API: navigator.vibrate() wrapped in try/catch
// - iOS Safari: gracefully no-ops (compensated by visual recoil, muzzle flash & hitstop)
// - Native Capacitor hook: automatically routes to Capacitor Haptics plugin when packaged

const VIBRATE_PATTERNS = {
  fire: [24],
  airgun: [12],
  hit: [18],
  kill: [22, 26, 38],
  charge: [35, 30, 35],
  damage: [65, 35, 85],
  protected: [45, 30, 45],
  click: [8]
};

export function triggerHaptic(type = 'click') {
  try {
    // Future Capacitor native Haptics integration point
    const capHaptics = typeof window !== 'undefined' && window.Capacitor?.Plugins?.Haptics;
    if (capHaptics) {
      if (type === 'damage' || type === 'protected') {
        capHaptics.notification?.({ type: 'ERROR' })?.catch?.(() => {});
      } else if (type === 'kill' || type === 'fire') {
        capHaptics.impact?.({ style: 'HEAVY' })?.catch?.(() => {});
      } else if (type === 'hit' || type === 'charge') {
        capHaptics.impact?.({ style: 'MEDIUM' })?.catch?.(() => {});
      } else {
        capHaptics.impact?.({ style: 'LIGHT' })?.catch?.(() => {});
      }
      return true;
    }

    // Android / Web Vibration API fallback
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      const pattern = VIBRATE_PATTERNS[type] || VIBRATE_PATTERNS.click;
      return Boolean(navigator.vibrate(pattern));
    }
  } catch {
    // Silently ignore on restricted or unsupported environments (e.g. iOS Safari)
  }
  return false;
}

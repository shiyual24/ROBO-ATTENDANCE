import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

export type LocationResult =
  | { ok: true; latitude: number; longitude: number }
  | { ok: false; reason: 'permission_denied' | 'unavailable' };

/**
 * Single-shot location retrieval shared across Web and Android (Capacitor).
 * Never uses continuous tracking or background location services.
 */
export async function getSingleShotLocation(): Promise<LocationResult> {
  if (Capacitor.isNativePlatform()) {
    try {
      const currentPerm = await Geolocation.checkPermissions();
      let granted =
        currentPerm.location === 'granted' ||
        currentPerm.coarseLocation === 'granted';

      if (!granted) {
        const requested = await Geolocation.requestPermissions({
          permissions: ['location'],
        });
        granted =
          requested.location === 'granted' ||
          requested.coarseLocation === 'granted';
      }

      if (!granted) {
        return { ok: false, reason: 'permission_denied' };
      }

      const position = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      });

      return {
        ok: true,
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('denied') || msg.includes('permission')) {
        return { ok: false, reason: 'permission_denied' };
      }
      return { ok: false, reason: 'unavailable' };
    }
  }

  // Web browser fallback (single-shot getCurrentPosition only)
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return { ok: false, reason: 'unavailable' };
  }

  return new Promise<LocationResult>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          ok: true,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          resolve({ ok: false, reason: 'permission_denied' });
        } else {
          resolve({ ok: false, reason: 'unavailable' });
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );
  });
}

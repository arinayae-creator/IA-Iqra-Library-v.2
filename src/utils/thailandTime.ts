import { useEffect, useState } from 'react';

export const THAILAND_TIMEZONE = 'Asia/Bangkok';

let worldOffsetMs = 0;
let lastSyncAtMs = 0;
let isSyncedWithWorldTime = false;
let syncSource: 'world-time' | 'server-ntp' | 'local' = 'local';
let syncInFlight: Promise<void> | null = null;
let defaultsInitialized = false;

const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach(fn => {
    try {
      fn();
    } catch {}
  });
}

export function getThailandNowMs(): number {
  return Date.now() + worldOffsetMs;
}

export function getThailandNow(): Date {
  return new Date(getThailandNowMs());
}

export function getThailandSyncInfo() {
  return {
    synced: isSyncedWithWorldTime,
    source: syncSource,
    offsetMs: worldOffsetMs,
    timezone: THAILAND_TIMEZONE
  };
}

export async function syncThailandWorldTime(force = false): Promise<void> {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (!force && lastSyncAtMs > 0 && now - lastSyncAtMs < 5 * 60 * 1000) {
    return;
  }
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    try {
      const t0 = performance.now();
      const res = await fetch('/api/system/world-time', {
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      const t1 = performance.now();
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && typeof data.epochMs === 'number' && Number.isFinite(data.epochMs)) {
        const estimatedLatencyMs = Math.round((t1 - t0) / 2);
        const authoritativeNowMs = data.epochMs + estimatedLatencyMs;
        worldOffsetMs = authoritativeNowMs - Date.now();
        lastSyncAtMs = Date.now();
        isSyncedWithWorldTime = true;
        syncSource = data.source === 'world-time' ? 'world-time' : 'server-ntp';
        notifyListeners();
      }
    } catch {
      // Keep current offset / browser UTC clock silently if offline
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
}

/**
 * Configures global Date locale formatting methods to default to Asia/Bangkok (UTC+7)
 * whenever a caller does not explicitly pass a `timeZone` option, and starts
 * periodic background synchronization with Thailand world time.
 */
export function initThailandTimeDefaults(): void {
  if (defaultsInitialized) return;
  defaultsInitialized = true;

  const origToLocaleString = Date.prototype.toLocaleString;
  const origToLocaleDateString = Date.prototype.toLocaleDateString;
  const origToLocaleTimeString = Date.prototype.toLocaleTimeString;

  Date.prototype.toLocaleString = function (
    locales?: Intl.LocalesArgument,
    options?: Intl.DateTimeFormatOptions
  ): string {
    try {
      if (!options || !options.timeZone) {
        return origToLocaleString.call(this, locales, {
          ...(options || {}),
          timeZone: THAILAND_TIMEZONE
        });
      }
    } catch {}
    return origToLocaleString.call(this, locales, options);
  };

  Date.prototype.toLocaleDateString = function (
    locales?: Intl.LocalesArgument,
    options?: Intl.DateTimeFormatOptions
  ): string {
    try {
      if (!options || !options.timeZone) {
        return origToLocaleDateString.call(this, locales, {
          ...(options || {}),
          timeZone: THAILAND_TIMEZONE
        });
      }
    } catch {}
    return origToLocaleDateString.call(this, locales, options);
  };

  Date.prototype.toLocaleTimeString = function (
    locales?: Intl.LocalesArgument,
    options?: Intl.DateTimeFormatOptions
  ): string {
    try {
      if (!options || !options.timeZone) {
        return origToLocaleTimeString.call(this, locales, {
          ...(options || {}),
          timeZone: THAILAND_TIMEZONE
        });
      }
    } catch {}
    return origToLocaleTimeString.call(this, locales, options);
  };

  if (typeof window !== 'undefined') {
    void syncThailandWorldTime(true);
    window.setInterval(() => {
      void syncThailandWorldTime(true);
    }, 10 * 60 * 1000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void syncThailandWorldTime(false);
      }
    });
  }
}

export function formatThailandClock(date: Date): string {
  return date.toLocaleTimeString('en-GB', {
    timeZone: THAILAND_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
}

export function formatThailandShortDate(date: Date, lang: 'th' | 'en' = 'th'): string {
  if (lang === 'en') {
    return date.toLocaleDateString('en-GB', {
      timeZone: THAILAND_TIMEZONE,
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  }
  return date.toLocaleDateString('th-TH', {
    timeZone: THAILAND_TIMEZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

export function formatThailandFullDate(date: Date, lang: 'th' | 'en' = 'th'): string {
  if (lang === 'en') {
    return date.toLocaleDateString('en-GB', {
      timeZone: THAILAND_TIMEZONE,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  }
  return date.toLocaleDateString('th-TH', {
    timeZone: THAILAND_TIMEZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

export function getThailandDateISO(date: Date = getThailandNow()): string {
  return date.toLocaleDateString('en-CA', {
    timeZone: THAILAND_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
}

export function useThailandClock(): {
  now: Date;
  synced: boolean;
  source: 'world-time' | 'server-ntp' | 'local';
} {
  const [tick, setTick] = useState<number>(() => getThailandNowMs());
  const [meta, setMeta] = useState(() => ({
    synced: isSyncedWithWorldTime,
    source: syncSource
  }));

  useEffect(() => {
    let timerId: number | null = null;
    let active = true;

    const scheduleNextSecond = () => {
      if (!active) return;
      const nowMs = getThailandNowMs();
      setTick(nowMs);
      const msUntilNextSecond = Math.max(50, 1000 - (nowMs % 1000) + 12);
      timerId = window.setTimeout(scheduleNextSecond, msUntilNextSecond);
    };

    const handleSyncUpdate = () => {
      if (!active) return;
      setMeta({ synced: isSyncedWithWorldTime, source: syncSource });
      setTick(getThailandNowMs());
    };

    listeners.add(handleSyncUpdate);
    void syncThailandWorldTime(false);
    scheduleNextSecond();

    return () => {
      active = false;
      listeners.delete(handleSyncUpdate);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, []);

  return {
    now: new Date(tick),
    synced: meta.synced,
    source: meta.source
  };
}

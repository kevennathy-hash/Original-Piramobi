export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PersistentCacheRecord<T> {
  value: T;
  savedAtMs: number;
  lastUsedAtMs: number;
}

export interface PersistentCacheOptions {
  storageKey: string;
  maxEntries: number;
  ttlMs: number;
  storage?: StorageLike | null;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Restricted iframe / private mode: safely disable disk persistence
  }
  return null;
}

function readBucket<T>(
  storage: StorageLike | null,
  storageKey: string,
  nowMs: number,
  ttlMs: number
): Record<string, PersistentCacheRecord<T>> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, PersistentCacheRecord<T>> = {};
    for (const [key, item] of Object.entries(parsed)) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Partial<PersistentCacheRecord<T>>;
      if (
        typeof rec.savedAtMs !== 'number' ||
        !Number.isFinite(rec.savedAtMs) ||
        rec.value === undefined
      ) {
        continue;
      }
      if (nowMs - rec.savedAtMs > ttlMs) {
        continue;
      }
      clean[key] = {
        value: rec.value,
        savedAtMs: rec.savedAtMs,
        lastUsedAtMs:
          typeof rec.lastUsedAtMs === 'number' && Number.isFinite(rec.lastUsedAtMs)
            ? rec.lastUsedAtMs
            : rec.savedAtMs,
      };
    }
    return clean;
  } catch {
    return {};
  }
}

function writeBucket<T>(
  storage: StorageLike | null,
  storageKey: string,
  bucket: Record<string, PersistentCacheRecord<T>>,
  maxEntries: number
): void {
  if (!storage) return;
  const entries = Object.entries(bucket)
    .sort((a, b) => b[1].lastUsedAtMs - a[1].lastUsedAtMs)
    .slice(0, Math.max(1, maxEntries));
  const compact = Object.fromEntries(entries);
  try {
    storage.setItem(storageKey, JSON.stringify(compact));
  } catch {
    // QuotaExceededError: try keeping only the newest half so it never crashes app flows
    try {
      const half = Object.fromEntries(entries.slice(0, Math.max(1, Math.floor(maxEntries / 2))));
      storage.setItem(storageKey, JSON.stringify(half));
    } catch {
      // Ignore unrecoverable storage quota errors silently
    }
  }
}

/**
 * Downsamples a polyline to at most `maxPoints` while strictly keeping start and end vertices.
 * Keeps cached routes light in localStorage while preserving visual road geometry.
 */
export function simplifyRouteCoordinates(
  coords: [number, number][],
  maxPoints = 320
): [number, number][] {
  if (!Array.isArray(coords) || coords.length <= maxPoints || maxPoints < 3) {
    return coords;
  }
  const result: [number, number][] = [coords[0]];
  const step = (coords.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i++) {
    const idx = Math.round(i * step);
    result.push(coords[Math.min(coords.length - 2, Math.max(1, idx))]);
  }
  result.push(coords[coords.length - 1]);
  return result;
}

export function createPersistentCache<T>(options: PersistentCacheOptions) {
  const getStorage = () =>
    options.storage !== undefined ? options.storage : getDefaultStorage();

  return {
    get(key: string, nowMs = Date.now()): T | null {
      const storage = getStorage();
      if (!storage) return null;
      const bucket = readBucket<T>(storage, options.storageKey, nowMs, options.ttlMs);
      const found = bucket[key];
      if (!found) return null;
      found.lastUsedAtMs = nowMs;
      writeBucket(storage, options.storageKey, bucket, options.maxEntries);
      return found.value;
    },

    set(key: string, value: T, nowMs = Date.now()): void {
      const storage = getStorage();
      if (!storage) return;
      const bucket = readBucket<T>(storage, options.storageKey, nowMs, options.ttlMs);
      bucket[key] = {
        value,
        savedAtMs: nowMs,
        lastUsedAtMs: nowMs,
      };
      writeBucket(storage, options.storageKey, bucket, options.maxEntries);
    },

    clear(): void {
      const storage = getStorage();
      if (!storage) return;
      try {
        storage.removeItem(options.storageKey);
      } catch {
        // Ignore storage errors silently
      }
    },
  };
}

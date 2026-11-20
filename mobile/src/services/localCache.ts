import AsyncStorage from '@react-native-async-storage/async-storage';

const CACHE_PREFIX = '@piramobi_cache:';

interface CacheEnvelope<T> {
  value: T;
  expiresAt: number;
}

// L1 fast in-memory mirror to avoid repeated JSON.parse / AsyncStorage bridge calls
const memoryCache = new Map<string, CacheEnvelope<unknown>>();

export const CACHE_TTL = {
  USER_PROFILE: 15 * 60 * 1000, // 15 min
  TARIFF_SETTINGS: 6 * 60 * 60 * 1000, // 6 hours
  RIDES_SNAPSHOT: 10 * 60 * 1000, // 10 min
  ROAD_ROUTE: 24 * 60 * 60 * 1000, // 24 hours
  GEOCODE: 7 * 24 * 60 * 60 * 1000, // 7 days
} as const;

export async function getCached<T>(key: string): Promise<T | null> {
  const fullKey = `${CACHE_PREFIX}${key}`;
  const now = Date.now();

  const mem = memoryCache.get(fullKey);
  if (mem) {
    if (mem.expiresAt > now) {
      return mem.value as T;
    }
    memoryCache.delete(fullKey);
  }

  try {
    const raw = await AsyncStorage.getItem(fullKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (!parsed || typeof parsed.expiresAt !== 'number' || parsed.expiresAt <= now) {
      AsyncStorage.removeItem(fullKey).catch(() => {});
      return null;
    }
    memoryCache.set(fullKey, parsed as CacheEnvelope<unknown>);
    return parsed.value;
  } catch {
    return null;
  }
}

export async function setCached<T>(key: string, value: T, ttlMs: number): Promise<void> {
  const fullKey = `${CACHE_PREFIX}${key}`;
  const envelope: CacheEnvelope<T> = {
    value,
    expiresAt: Date.now() + ttlMs,
  };
  memoryCache.set(fullKey, envelope as CacheEnvelope<unknown>);
  try {
    await AsyncStorage.setItem(fullKey, JSON.stringify(envelope));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function removeCached(key: string): Promise<void> {
  const fullKey = `${CACHE_PREFIX}${key}`;
  memoryCache.delete(fullKey);
  try {
    await AsyncStorage.removeItem(fullKey);
  } catch {
    // Ignore
  }
}

export async function clearAppCache(): Promise<void> {
  memoryCache.clear();
  try {
    const keys = await AsyncStorage.getAllKeys();
    const ownKeys = keys.filter((k) => k.startsWith(CACHE_PREFIX));
    if (ownKeys.length > 0) {
      await AsyncStorage.multiRemove(ownKeys);
    }
  } catch {
    // Ignore
  }
}

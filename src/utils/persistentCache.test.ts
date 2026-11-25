import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPersistentCache,
  simplifyRouteCoordinates,
  type StorageLike,
} from './persistentCache';

function createMemoryStorage(options?: { throwOnSetCount?: number }): StorageLike & {
  store: Map<string, string>;
} {
  const store = new Map<string, string>();
  let setCalls = 0;
  return {
    store,
    getItem(key) {
      return store.get(key) ?? null;
    },
    setItem(key, value) {
      setCalls += 1;
      if (options?.throwOnSetCount && setCalls === options.throwOnSetCount) {
        throw new Error('QuotaExceededError');
      }
      store.set(key, value);
    },
    removeItem(key) {
      store.delete(key);
    },
  };
}

test('createPersistentCache persists entries across cache instances and expires after TTL', () => {
  const storage = createMemoryStorage();
  const ttlMs = 1000 * 60 * 60;
  const cache1 = createPersistentCache<{ km: number }>({
    storageKey: 'test_routes',
    maxEntries: 5,
    ttlMs,
    storage,
  });

  cache1.set('a->b', { km: 42 }, 10_000);

  // New instance simulates reopening the app
  const cache2 = createPersistentCache<{ km: number }>({
    storageKey: 'test_routes',
    maxEntries: 5,
    ttlMs,
    storage,
  });

  assert.deepEqual(cache2.get('a->b', 10_000 + 60_000), { km: 42 });
  assert.equal(cache2.get('a->b', 10_000 + ttlMs + 1), null);
});

test('createPersistentCache evicts least-recently-used entries when exceeding maxEntries', () => {
  const storage = createMemoryStorage();
  const cache = createPersistentCache<string>({
    storageKey: 'test_lru',
    maxEntries: 2,
    ttlMs: 100_000,
    storage,
  });

  cache.set('k1', 'v1', 1000);
  cache.set('k2', 'v2', 2000);
  // Touch k1 so k2 becomes least recently used
  assert.equal(cache.get('k1', 3000), 'v1');
  cache.set('k3', 'v3', 4000);

  assert.equal(cache.get('k1', 5000), 'v1');
  assert.equal(cache.get('k3', 5000), 'v3');
  assert.equal(cache.get('k2', 5000), null);
});

test('createPersistentCache never throws when storage is null or corrupted or quota fails', () => {
  const nullCache = createPersistentCache<number>({
    storageKey: 'null_test',
    maxEntries: 3,
    ttlMs: 10_000,
    storage: null,
  });
  nullCache.set('x', 1);
  assert.equal(nullCache.get('x'), null);

  const storage = createMemoryStorage({ throwOnSetCount: 1 });
  storage.store.set('corrupt_test', '{not-valid-json');
  const resilientCache = createPersistentCache<number>({
    storageKey: 'corrupt_test',
    maxEntries: 4,
    ttlMs: 10_000,
    storage,
  });
  assert.equal(resilientCache.get('x'), null);
  resilientCache.set('ok', 99, 1000);
  assert.equal(resilientCache.get('ok', 2000), 99);
});

test('simplifyRouteCoordinates preserves endpoints and bounds large polylines', () => {
  const pts: [number, number][] = Array.from({ length: 1000 }, (_, i) => [
    -3.7 + i * 0.001,
    -44.2 - i * 0.001,
  ]);
  const simplified = simplifyRouteCoordinates(pts, 120);
  assert.equal(simplified.length, 120);
  assert.deepEqual(simplified[0], pts[0]);
  assert.deepEqual(simplified[simplified.length - 1], pts[pts.length - 1]);
});

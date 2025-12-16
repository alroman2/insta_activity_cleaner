import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryTileStore } from '../../src/content/utils/services/Tiles/TileStore';

describe('InMemoryTileStore', () => {
  let store: InMemoryTileStore;

  beforeEach(async () => {
    store = new InMemoryTileStore();
    await store.clear();
  });

  it('touch, size and getAllKeys work', async () => {
    await store.touch('a');
    await store.touch('b');
    await store.touch('c');
    const s = await store.size();
    expect(s).toBe(3);
    const keys = await store.getAllKeys();
    expect(keys.sort()).toEqual(['a', 'b', 'c']);
  });

  it('markSelected and getUnselected work', async () => {
    await store.touch('a');
    await store.touch('b');
    await store.touch('c');
    await store.markSelected('a', true);
    const unselected = await store.getUnselected();
    expect(unselected.sort()).toEqual(['b', 'c']);
    const metaA = await store.getMetaData('a');
    expect(metaA).toBeTruthy();
    expect(metaA?.selected).toBe(true);
  });

  it('remove and clear work', async () => {
    await store.touch('x');
    await store.touch('y');
    await store.remove('x');
    expect(await store.size()).toBe(1);
    await store.clear();
    expect(await store.size()).toBe(0);
  });

  it('pruneOlderThan removes stale entries', async () => {
    // create entries
    await store.touch('old');
    await store.touch('keep');

    // artificially set lastSeen for 'old' to be far in the past
    const m = (store as any).m as Map<string, any>;
    const now = Date.now();
    m.get('old').lastSeen = now - 60_000; // 60s ago
    m.get('keep').lastSeen = now;

    const removed = await store.pruneOlderThan(5_000); // remove older than 5s
    expect(removed).toBeGreaterThanOrEqual(1);
    const keys = await store.getAllKeys();
    expect(keys).toEqual(['keep']);
  });
});

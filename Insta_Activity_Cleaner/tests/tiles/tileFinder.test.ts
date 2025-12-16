import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TileFinder } from '../../src/content/utils/services/Tiles/TileFinder';

class MockStore {
  touched: string[] = [];
  removed: string[] = [];
  keys: string[] = [];

  constructor(initialKeys: string[] = []) { this.keys = initialKeys.slice(); }

  async touch(key: string) { this.touched.push(key); }
  async getAllKeys() { return this.keys.slice(); }
  async remove(key: string) { this.removed.push(key); this.keys = this.keys.filter(k => k !== key); }
  // other methods not used by TileFinder
}

function makeTile(root: ParentNode, imgSrc?: string, href?: string) {
  const tile = document.createElement('div');
  tile.className = 'tile';
  if (imgSrc) {
    const img = document.createElement('img');
    img.src = imgSrc;
    tile.appendChild(img);
  }
  if (href) {
    const a = document.createElement('a');
    a.setAttribute('href', href);
    tile.appendChild(a);
  }
  // clickable role expected by TileFinder
  const btn = document.createElement('button');
  btn.setAttribute('role', 'button');
  btn.setAttribute('aria-label', 'image');
  tile.appendChild(btn);

  const box = document.createElement('div');
  box.setAttribute('data-testid', 'bulk_action_checkbox');
  tile.appendChild(box);

  root.appendChild(tile);
  return tile;
}

describe('TileFinder', () => {
  let root: HTMLElement;

  beforeEach(() => {
    // fresh DOM root for each test
    root = document.createElement('div');
    document.body.appendChild(root);
    // ensure singleton is clean before each test
    TileFinder.disposeInstance();
  });

  afterEach(() => {
    TileFinder.disposeInstance();
    root.remove();
  });

  it('scan maps image keys to elements', () => {
    const t1 = makeTile(root, 'https://cdn.example.com/img1.png');
    const t2 = makeTile(root, 'https://cdn.example.com/img2.png');

  const f = TileFinder.getInstance(root);
    const res = f.scan();
    // keys should be origin+pathname for each image
    const k1 = 'https://cdn.example.com/img1.png';
    const k2 = 'https://cdn.example.com/img2.png';
    expect(res.get(k1)).toBeInstanceOf(HTMLElement);
    expect(res.get(k2)).toBeInstanceOf(HTMLElement);
    expect(res.get(k1)).toBe(t1);
    expect(res.get(k2)).toBe(t2);
  });

  it('resolve returns element for a known key', () => {
    const t = makeTile(root, 'https://cdn.example.com/unique.png');
    const f = TileFinder.getInstance(root);
    const key = 'https://cdn.example.com/unique.png';
    const resolved = f.resolve(key);
    expect(resolved).toBe(t);
  });

  it('bindToStore touches seen keys and removes absent keys on initial sync', async () => {
    const t = makeTile(root, 'https://cdn.example.com/one.png');
    const store = new MockStore(['old-key']);
  const f = TileFinder.getInstance(root);
  f.bindToStore(store as any, { debounceMs: 10 });

    // wait for initial async sync to complete
    await new Promise((r) => setTimeout(r, 50));

    expect(store.touched).toContain('https://cdn.example.com/one.png');
    expect(store.removed).toContain('old-key');
  });

  it('bindToStore reacts to mutations and touches newly seen keys', async () => {
    const store = new MockStore();
  const f = TileFinder.getInstance(root);
  f.bindToStore(store as any, { debounceMs: 10 });

    // add a new tile after binding
    const newTile = makeTile(root, 'https://cdn.example.com/new.png');

    // let mutation observer debounce and run
    await new Promise((r) => setTimeout(r, 80));

    expect(store.touched).toContain('https://cdn.example.com/new.png');
  });
});

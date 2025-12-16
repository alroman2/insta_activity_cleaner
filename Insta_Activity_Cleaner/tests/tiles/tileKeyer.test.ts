import { describe, it, expect, beforeEach } from 'vitest';
import { DefaultTileKeyer } from '../../src/content/utils/services/Tiles/TileKeyer';

// Polyfill atob in Node environment used by Vitest if missing
if (typeof (global as any).atob === 'undefined') {
  (global as any).atob = (s: string) => Buffer.from(s, 'base64').toString('utf-8');
}

describe('DefaultTileKeyer', () => {
  let keyer: DefaultTileKeyer;

  beforeEach(() => {
    keyer = new DefaultTileKeyer();
  });

  it('decodes ig_cache_key base64 and returns ig:decoded', () => {
    const decoded = 'ABC123';
    const base64 = Buffer.from(decoded, 'utf8').toString('base64');
    const igk = `${base64}.3-ccb1-7`;

    const tile = document.createElement('div');
    const img = document.createElement('img');
    img.src = `https://cdn.example.com/image.jpg?ig_cache_key=${encodeURIComponent(igk)}`;
    tile.appendChild(img);

    const k = keyer.key(tile);
    expect(k).toBe(`ig:${decoded}`);
  });

  it('returns origin+pathname for image url without ig_cache_key (strips query/hash)', () => {
    const tile = document.createElement('div');
    const img = document.createElement('img');
    img.src = 'https://cdn.example.com/path/image.png?v=2#frag';
    tile.appendChild(img);

    const k = keyer.key(tile);
    expect(k).toBe('https://cdn.example.com/path/image.png');
  });

  it('prefers currentSrc over src and srcset', () => {
    const tile = document.createElement('div');
    const img = document.createElement('img') as HTMLImageElement;
    img.src = 'https://cdn.example.com/low.png';
    img.srcset = 'https://cdn.example.com/high.png 2x';
    // define currentSrc to simulate browser behavior
    Object.defineProperty(img, 'currentSrc', { value: 'https://cdn.example.com/current.png' });
    tile.appendChild(img);

    const k = keyer.key(tile);
    expect(k).toBe('https://cdn.example.com/current.png');
  });

  it('uses anchor href when present and normalizes to origin+pathname', () => {
    const tile = document.createElement('div');
    const a = document.createElement('a');
    a.setAttribute('href', '/p/ABC123/');
    tile.appendChild(a);

    const k = keyer.key(tile);
    // jsdom resolves relative hrefs against http://localhost
    expect(k).toBe(`${location.origin}/p/ABC123`);
  });

  it('returns existing data-igc-id if present', () => {
    const tile = document.createElement('div');
    tile.setAttribute('data-igc-id', 'my-custom-id');
    const k = keyer.key(tile);
    expect(k).toBe('my-custom-id');
  });

  it('generates and sets data-igc-id when nothing else is available', () => {
    const tile = document.createElement('div');
    const k = keyer.key(tile);
    expect(k).toMatch(/^gen-[0-9a-z]{8}$/);
    expect(tile.getAttribute('data-igc-id')).toBe(k);
  });
});

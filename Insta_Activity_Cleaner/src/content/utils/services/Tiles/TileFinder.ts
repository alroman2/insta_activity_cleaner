// src/content/tile/TileFinder.ts
import { TileKeyer, DefaultTileKeyer } from "./TileKeyer";
import { ITileStore } from "./TileStore";
import { isVisible } from "../../dom";
import { createLogger } from "../../../logger";

const log = createLogger("TileFinder");
type ScanResult = Map<string, HTMLElement>;

export interface IFinder {
  scan(limit?: number): ScanResult;
  bindToStore(store: ITileStore, opts?: { debounceMs?: number }): void;
  resolve(key: string): HTMLElement | null;
}

export class TileFinder implements IFinder {
  // ---------- Singleton plumbing ----------
  private static _instance: TileFinder | null = null;

  /** Get the singleton (first call may pass root/keyer; later calls reuse). */
  static getInstance(
    root: ParentNode = document,
    keyer: TileKeyer = new DefaultTileKeyer()
  ): TileFinder {
    if (!TileFinder._instance) {
      TileFinder._instance = new TileFinder(root, keyer);
      log.debug("created singleton instance");
    } else {
      // Warn if someone tries to reconfigure after creation
      const inst = TileFinder._instance;
      if (inst.root !== root) {
        log.debug("getInstance called with a different root after initialization – ignoring new root");
      }
      if (inst.keyer !== keyer) {
        log.debug("getInstance called with a different keyer after initialization – ignoring new keyer");
      }
    }
    return TileFinder._instance!;
  }

  /** (Optional) Useful for tests or hard reset. */
  static disposeInstance() {
    TileFinder._instance?.stopObserver();
    TileFinder._instance = null;
    log.debug("disposed singleton instance");
  }

  // ---------- Original service ----------
  private readonly MAX_TILE_DEPTH = 6;
  private readonly BOX_QUERY = '[data-testid="bulk_action_checkbox"]';
  private readonly TILE_QUERY = '[role="button"][aria-label*="image" i]';

  private observer?: MutationObserver;
  private stores = new Set<ITileStore>();
  private debounceMs = 150;
  private debouncedSync?: () => void;

  // make ctor private so callers must use getInstance()
  private constructor(private root: ParentNode, private keyer: TileKeyer) {}

  // ---------- IFinder API ----------
  scan(limit = Infinity): ScanResult {
    const scanRes: ScanResult = new Map();

    const visibleBoxes = Array.from(
      this.root.querySelectorAll<HTMLElement>(this.BOX_QUERY)
    ).filter(isVisible);

    for (const box of visibleBoxes) {
 
      const tile = this.findTileContainerFrom(box);

      const isTileValid = tile && isVisible(tile);
   
      if (!isTileValid) continue;

      const key = this.keyer.key(tile!);
      const isKeyValid = key && !scanRes.has(key);
      if (!isKeyValid) continue;

      scanRes.set(key, tile!);
      log.debug("Found checkbox and mapped to tile", { box, tile });
      if (scanRes.size >= limit) break;
    }
    log.debug("scan overview", { found: scanRes.size, limit });
    log.debug("scan details", { result: scanRes });
    return scanRes;
  }

  /** Bind a store; starts a single shared observer on first bind. Safe to call multiple times. */
  bindToStore(store: ITileStore, { debounceMs = 150 }: { debounceMs?: number } = {}) {
    // track subscribers
    const firstSubscriber = this.stores.size === 0;
    this.stores.add(store);

    // Establish (or update) debounce window once; subsequent changes are ignored with a warning
    if (!this.debouncedSync) {
      this.debounceMs = debounceMs;
      this.debouncedSync = this.makeDebouncedSync();
    } else if (debounceMs !== this.debounceMs) {
      log.debug(`bindToStore called with different debounceMs (${debounceMs}) after initialization; keeping ${this.debounceMs}`);
    }

    // initial sync for this store
    this.syncStore(store).catch(err => log.debug("initial sync error", err));

    // ensure observer is running once
    if (firstSubscriber) this.startObserver();
  }

  resolve(key: string): HTMLElement | null {
    const res = this.scan(Infinity);
    return res.get(key) ?? null;
  }

  // ---------- Internals ----------
  private makeDebouncedSync() {
    let t: number | undefined;
    const run = () => this.syncAllStores().catch(err => log.debug("sync error", err));
    return () => {
      if (t) clearTimeout(t);
      t = setTimeout(run, this.debounceMs) as any;
    };
  }

  private startObserver() {
    if (this.observer) return;
    this.observer = new MutationObserver(mutations => {
      // cheap heuristic: only schedule sync if children changed
      for (const m of mutations) {
        if (m.type === "childList" && (m.addedNodes.length || m.removedNodes.length)) {
          this.debouncedSync?.();
          break;
        }
      }
    });
    this.observer.observe(this.root as Node, { childList: true, subtree: true });
    window.addEventListener("pagehide", () => this.stopObserver(), { once: true });
    log.debug("observer started");
  }

  private stopObserver() {
    this.observer?.disconnect();
    this.observer = undefined;
    log.debug("observer stopped");
  }

  private async syncAllStores() {
    if (this.stores.size === 0) return;
    const current = this.scan(Infinity);
    const seenKeys = new Set(current.keys());

    // touch all seen in all stores
    await Promise.all(
      [...this.stores].map(async store => {
        for (const k of seenKeys) await store.touch(k);
      })
    );

    // remove missing keys in each store
    await Promise.all(
      [...this.stores].map(async store => {
        const all = await store.getAllKeys();
        for (const k of all) if (!seenKeys.has(k)) await store.remove(k);
      })
    );
  }

  private async syncStore(store: ITileStore) {
    const current = this.scan(Infinity);
    const seenKeys = new Set(current.keys());
    for (const k of seenKeys) await store.touch(k);
    const all = await store.getAllKeys();
    for (const k of all) if (!seenKeys.has(k)) await store.remove(k);
  }

  /**
   * Climb from the checkbox overlay to the tile container.
   */
  private findTileContainerFrom(box: HTMLElement | null): HTMLElement | null {
    let a: HTMLElement | null = box;
    for (let i = 0; i < this.MAX_TILE_DEPTH && a; i++) {
      const clickable = a.querySelector<HTMLElement>(this.TILE_QUERY);
      if (clickable) return a;
      a = a.parentElement;
    }
    return box;
  }
}

// src/content/tile/TileSelector.ts
import { createLogger } from "@content/logger";
import { isTileSelected } from "@content/utils/dom";
import { ITileStore } from "@content/utils/services/Tiles/TileStore";
import { TileFinder } from "@content/utils/services/Tiles/TileFinder";
import type { TileKeyer } from "@content/utils/services/Tiles/TileKeyer";
import { robustClick } from "@content/utils/services/Interactors/ClickerCore";

const log = createLogger("TileSelector");

type TileSelectorEventMap = {
  failedClick: { total: number; delta: number; key?: string };
  succesfulClick: { total: number; delta: number; key?: string };
};

export type SelectBatchOptions = {
  max?: number;
  verify?: boolean;
  perClickDelayMs?: number;
};

export type SelectBatchResult = {
  considered: number;
  tried: number;
  selected: number;
  failedClick: number;
};

export interface SelectionTask {
  on<K extends keyof TileSelectorEventMap>(
    type: K,
    handler: (detail: TileSelectorEventMap[K]) => void
  ): () => void;
  cancel(reason?: unknown): void;
  done: Promise<SelectBatchResult>;
}

/** Optional constructor config */
export type TileSelectorInit = {
  /** Root to observe (defaults to document). */
  root?: ParentNode;
  /** Custom keyer for the singleton (only used on first getInstance). */
  keyer?: TileKeyer;
  /** Auto-bind this.store to the finder’s observer (default: true). */
  bindStore?: boolean;
  /** Debounce window for the observer (default: 150ms; first bind wins). */
  debounceMs?: number;
};

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException(String(signal.reason ?? "Aborted"), "AbortError");
  }
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) return new Promise((r) => setTimeout(r, ms));
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      cleanup();
      reject(new DOMException(String(signal.reason ?? "Aborted"), "AbortError"));
    };
    const cleanup = () => {
      clearTimeout(t);
      signal.removeEventListener("abort", onAbort);
    };
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function newBatchId() {
  // short, readable id for correlating logs
  return Math.random().toString(16).slice(2, 8);
}

export class TileSelector {
  private running = false;
  private finder = TileFinder.getInstance(); // initialized in ctor
  private results: SelectBatchResult = { considered: 0, tried: 0, selected: 0, failedClick: 0 };
  private emitter: EventTarget = new EventTarget();

  constructor(private store: ITileStore, init: TileSelectorInit = {}) {
    const { root = document, keyer, bindStore = true, debounceMs = 150 } = init;

    log.debug("ctor: init", {
      bindStore,
      debounceMs,
      hasCustomKeyer: Boolean(keyer),
      rootType: (root as any)?.nodeName ?? typeof root,
    });

    // Ensure we’re using the singleton
    this.finder = TileFinder.getInstance(root, keyer);

    // bind our store to the shared observer
    if (bindStore) {
      log.debug("ctor: binding store to finder observer", { debounceMs });
      this.finder.bindToStore(this.store, { debounceMs });
    } else {
      log.debug("ctor: bindStore=false (skipping bindToStore)");
    }
  }

  /** Prevent reentrancy */
  get isRunning() {
    return this.running;
  }

  // one shot batch selection, no abort support.
  async selectBatch(opts: SelectBatchOptions = {}): Promise<SelectBatchResult> {
    const task = this.startBatch(opts);
    return task.done;
  }

  // start an abortable batch selection task
  startBatch(opts: Omit<SelectBatchOptions, "signal"> = {}): SelectionTask {
    const batchId = newBatchId();
    log.debug(`[${batchId}] startBatch: created`, opts);

    // create per-task abort controller and event emitter
    const ac = new AbortController();
    const perTaskEmitter = new EventTarget();

    const on = <K extends keyof TileSelectorEventMap>(
      type: K,
      handler: (detail: TileSelectorEventMap[K]) => void
    ) => {
      const listener = (evt: Event) => handler((evt as CustomEvent<TileSelectorEventMap[K]>).detail);
      perTaskEmitter.addEventListener(type, listener as EventListener);
      return () => perTaskEmitter.removeEventListener(type, listener as EventListener);
    };

    // Fan-out: emit to the per-task stream AND the class-wide stream
    const emitBoth = <K extends keyof TileSelectorEventMap>(type: K, detail: TileSelectorEventMap[K]) => {
      perTaskEmitter.dispatchEvent(new CustomEvent(type, { detail }));
      this.emit(type, detail);
    };

    const done = this._selectBatchInternal({ ...opts, signal: ac.signal }, emitBoth, batchId);

    return {
      on,
      cancel: (reason?: unknown) => {
        log.debug(`[${batchId}] cancel: requested`, { reason: String(reason ?? "cancelled") });
        ac.abort(reason ?? "cancelled");

        // reset cumulative results and store on cancel
        this.results = { considered: 0, tried: 0, selected: 0, failedClick: 0 };
        this.store.clear().catch((e) => {
          log.error(`[${batchId}] store.clear() failed during cancel:`, e);
        });
      },
      done,
    };
  }

  private async _selectBatchInternal(
    opts: SelectBatchOptions & { signal?: AbortSignal },
    emit: <K extends keyof TileSelectorEventMap>(type: K, detail: TileSelectorEventMap[K]) => void,
    batchId: string
  ): Promise<SelectBatchResult> {
    if (this.running) {
      log.debug(`[${batchId}] selectBatch skipped: already running`);
      return { considered: 0, tried: 0, selected: 0, failedClick: 0 };
    }

    this.running = true;

    const { max = 20, verify = true, perClickDelayMs = 60 } = opts;

    log.debug(`[${batchId}] batch: start`, {
      max,
      verify,
      perClickDelayMs,
      cumulativeBefore: { ...this.results },
    });

    try {
      throwIfAborted(opts.signal);

      // scan for tiles and touch them in the store
      const snapshot = this.finder.scan(max * 3);
      log.debug(`[${batchId}] finder.scan`, { requested: max * 3, found: snapshot.size });

      let touched = 0;
      for (const k of snapshot.keys()) {
        throwIfAborted(opts.signal);
        await this.store.touch(k);
        touched++;

        // keep debug useful but not too spammy
        if (touched === 1 || touched % 25 === 0 || touched === snapshot.size) {
          log.debug(`[${batchId}] store.touch progress`, { touched, total: snapshot.size });
        }
      }

      // we only want the unselected tiles
      const keys = await this.store.getUnselected(max);
      log.debug(`[${batchId}] store.getUnselected`, { requested: max, returned: keys.length });

      let tried = 0,
        selected = 0,
        failedClick = 0;

      const bumpFail = (key?: string, reason?: string) => {
        failedClick++;
        const total = this.results.failedClick + failedClick;
        log.debug(`[${batchId}] tile: FAIL`, { key, reason, failedClick, total });
        emit("failedClick", { total, delta: 1, key });
      };

      const bumpSuccess = (key?: string, verification?: { verify: boolean; on: boolean; triesUsed?: number }) => {
        selected++;
        const total = this.results.selected + selected;
        log.debug(`[${batchId}] tile: SUCCESS`, { key, selected, total, verification });
        emit("succesfulClick", { total, delta: 1, key });
      };

      for (const key of keys) {
        throwIfAborted(opts.signal);
        log.debug(`[${batchId}] tile: begin`, { key });

        // try to identify the tile in dom that is clickable
        const el = this.finder.resolve(key);
        if (!el) {
          bumpFail(key, "finder.resolve returned null");
          continue;
        }

        const toggle =
          el.querySelector<HTMLElement>(
            '[data-testid="bulk_action_checkbox"] [role="button"][aria-label*="toggle checkbox" i]'
          ) || el.querySelector<HTMLElement>('[role="button"],[role="checkbox"],button,[tabindex]');

        if (!toggle) {
          bumpFail(key, "no toggle element found");
          continue;
        }

        tried++;
        log.debug(`[${batchId}] tile: click attempt`, {
          key,
          tried,
          perClickDelayMs,
          verify,
        });

        const { ok } = await robustClick(toggle, {
          retries: 0,
          delayMs: perClickDelayMs,
          keyboardFallback: true,
          lockTarget: true,
        });

        throwIfAborted(opts.signal);

        if (!ok) {
          bumpFail(key, "robustClick returned ok=false");
          continue;
        }

        log.debug(`[${batchId}] tile: click ok`, { key });

        // Guard: assume click worked here if not verifying
        if (!verify) {
          await this.store.markSelected(key, true);
          log.debug(`[${batchId}] tile: verify=false, marked selected in store`, { key });
          bumpSuccess(key, { verify: false, on: true });
          continue;
        }

        // verify selection
        let tries = 10;
        let on = false;
        const startTries = tries;

        while (tries-- > 0) {
          throwIfAborted(opts.signal);

          on = isTileSelected(el);
          if (on) break;

          await abortableSleep(80, opts.signal);
        }

        throwIfAborted(opts.signal);

        const triesUsed = startTries - (tries + 1);
        log.debug(`[${batchId}] tile: verify result`, { key, on, triesUsed, maxTries: startTries });

        await this.store.markSelected(key, on);

        on
          ? bumpSuccess(key, { verify: true, on: true, triesUsed })
          : bumpFail(key, `verify failed (on=false after ${startTries} checks)`);
      }

      // update cumulative results
      this.results.considered = snapshot.size;
      this.results.tried += tried;
      this.results.selected += selected;
      this.results.failedClick += failedClick;

      const batch: SelectBatchResult = { considered: snapshot.size, tried, selected, failedClick };

      log.debug(`[${batchId}] batch: done`, {
        batch,
        cumulativeAfter: { ...this.results },
      });

      return batch;
    } catch (e) {
      const isAbort = e instanceof DOMException && e.name === "AbortError";
      if (isAbort) {
        log.debug(`[${batchId}] batch: aborted`, { reason: String((e as any)?.message ?? "") });
      } else {
        log.error(`[${batchId}] batch: error`, e);
      }
      throw e;
    } finally {
      this.running = false;
      log.debug(`[${batchId}] batch: finalized (running=false)`);
    }
  }

  on<K extends keyof TileSelectorEventMap>(
    type: K,
    handler: (detail: TileSelectorEventMap[K]) => void
  ): () => void {
    const listener = (evt: Event) => handler((evt as CustomEvent<TileSelectorEventMap[K]>).detail);
    this.emitter.addEventListener(type, listener as EventListener);
    return () => this.emitter.removeEventListener(type, listener as EventListener);
  }

  private emit<K extends keyof TileSelectorEventMap>(type: K, detail: TileSelectorEventMap[K]) {
    this.emitter.dispatchEvent(new CustomEvent(type, { detail }));
  }
}

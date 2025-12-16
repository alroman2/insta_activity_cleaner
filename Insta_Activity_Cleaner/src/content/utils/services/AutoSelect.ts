// src/content/services/AutoSelect.ts
import { createLogger } from "@content/logger";
import { TileFinder } from "@content/utils/services/Tiles/TileFinder";
import { TileSelector } from "@content/utils/services/Tiles/TileSelector";
import { loadMoreOnce } from "@content/utils/services/Interactors/ScrollService";
import { ClickerService } from "@content/utils/services/Interactors/ClickerService";
import { ButtonLikeFinder } from "@content/utils/services/Interactors/ButtonLikeFinder";
import { ButtonInteractor } from "@content/utils/services/Interactors/ButtonInteractor";

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const log = createLogger("AutoSelect");

const finder = new ButtonLikeFinder(document);
const clicker = new ClickerService();
const button = new ButtonInteractor(finder, clicker);

export type AutoSelectOpts = {
  batchSize?: number;
  perClickDelayMs?: number;
  verify?: boolean;
  maxRounds?: number;        // hard stop
  maxIdleRounds?: number;    // stop if we make no progress N times
  settleMs?: number;         // wait after batch before deciding to scroll
  scrollDelayMs?: number;    // wait after scroll before next scan
};


enum SessionsStatus {
  Idle = "Idle",
  Running = "Running",
  Stopping = "Stopping",
  Stopped = "Stopped",
  Error = "Error"
}

export type CleanerSessionResult = {
  running: SessionsStatus
  batchesRun: number;
  tilesSelected: number;
  tilesConsidered: number;
  tilesTried: number;
  failedClicks: number;
  roundsIdle: number;
  lastBatchSelected: number;
}

export interface ICleanerSession {
  run (selector: TileSelector, opts: AutoSelectOpts  ): Promise<void>;
  stop (): Promise<CleanerSessionResult>;
}

function isAbortError(e: unknown): e is DOMException {
  return e instanceof DOMException && e.name === "AbortError";
}


export class IGCleaner implements ICleanerSession {
  private currentTask: ReturnType<TileSelector["startBatch"]> | null = null;
  private stopRequested = false;
  private isReadyToStop = false;
  

  private results: CleanerSessionResult = {
    running: SessionsStatus.Stopped,
    batchesRun: 0,
    tilesSelected: 0,
    tilesConsidered: 0,
    tilesTried: 0,
    failedClicks: 0,
    roundsIdle: 0,
    lastBatchSelected: 0
  };
  
  public getStopConditionStatus(): boolean {
    return this.isReadyToStop;
  }

  public getSessionStatus(): CleanerSessionResult{
    return this.results;
  }
  async stop(): Promise<CleanerSessionResult> {
    this.results.running = SessionsStatus.Stopping;
    this.stopRequested = true;
    this.isReadyToStop = false;
    try {
      // If cancel() returns a Promise, await it; if it's synchronous, awaiting is harmless.
      await this.currentTask?.cancel("IGCleaner.stop()");
    } catch (err) {
      // optional: log or handle cancellation error
    } finally {
      this.results.running = SessionsStatus.Stopped;
    }
    return { ...this.results };
  }
  
  async run(selector: TileSelector, opts: AutoSelectOpts): Promise<void> {
    const {
      batchSize = 30,
      perClickDelayMs = 30,
      verify = true,
      maxRounds = 50,
      maxIdleRounds = 4,
      settleMs = 300,
      scrollDelayMs = 1200,
    } = opts;

    
    log.debug("Starting IGCleaner.run with options", opts);
    const tileFinder = TileFinder.getInstance(); // singleton
    let rounds = 0;
    let idleRounds = 0;
    let currScanSelected = 0;
    // best-effort initial size (store may not expose getAllKeys)
    let lastStoreSize =
      (await selector["store"].getAllKeys?.()?.catch(() => []))?.length ?? 0;

    this.results.running = SessionsStatus.Running;
    this.stopRequested = false;

    try {
      while (rounds < maxRounds && !this.stopRequested) {
        // --- Start a cancelable batch task ---
        log.debug("Starting batch round", { round: rounds, idleRounds, currScanSelected });
        const task = selector.startBatch({ max: batchSize, verify, perClickDelayMs });
        this.currentTask = task;

        // Cancel on first failed click (adjust to threshold/burst if desired)
        let cancelReason: string | null = null;
        let unlikeRequested = false;
        const offFail = task.on("failedClick", async ({ total, key }) => {
          // start winding down on the first failed click. Adjust the threshold if needed
          if (!cancelReason) cancelReason = `failedClick total=${total} key=${key ?? "-"}`;
          unlikeRequested = true;
          this.isReadyToStop = unlikeRequested;
          task.cancel(cancelReason);
        });

        const onSelection = task.on("succesfulClick", ({ total, key }) => {
          log.debug("Tile selected", { total, key });
          if (total >= 99) {
            if (!cancelReason) cancelReason = `successfulClick total=${total} key=${key ?? "-"}`;
            unlikeRequested = true;
            this.isReadyToStop = unlikeRequested
            //note the cancel request will clear the tasks memory store.
            task.cancel(cancelReason);
          }
          
        });
        // Wait for batch to complete (or be canceled)
        let res: Awaited<ReturnType<typeof selector.selectBatch>>;
        try {
          res = await task.done;
        } catch (e) {
          if (isAbortError(e)) {
            log.debug(`Batch aborted: ${cancelReason ?? "AbortError"}`);
            res = { considered: 0, tried: 0, selected: 0, failedClick: 0 };
          } else {
            offFail();
            throw e;
          }
        } finally {
          offFail();
          // unsubscribe from successful selection notifications for this task
          onSelection();
          this.currentTask = null;
        }

        // --- Bookkeeping ---
        this.results.batchesRun += 1;
        this.results.lastBatchSelected = res.selected;
        this.results.tilesSelected += res.selected;
        this.results.tilesTried += res.tried;
        this.results.tilesConsidered = res.considered; // last scan size is fine
        this.results.failedClicks += res.failedClick;

        // --- Pacing & progress ---
        const progress = res.selected;
        currScanSelected += progress;

        if (progress > 0) {
          idleRounds = 0;
          if (!this.stopRequested) await sleep(settleMs);
        } else {
          idleRounds++;
          
        }

        // --- Load more content if batch wasn't filled ---
        if (progress < batchSize && !this.stopRequested) {
          log.debug("Batch incomplete, attempting to load more content", { progress, batchSize });
          await loadMoreOnce(scrollDelayMs);

          // If the store size didn’t grow after scroll a few times, bail out
          const currentSize = tileFinder.scan(Infinity).size;
          if (currentSize <= lastStoreSize) {
            log.debug("No new tiles found after scroll...", { currentSize, lastStoreSize });
            if (idleRounds >= maxIdleRounds) break;
          } else {
            idleRounds = 0;
          }
          lastStoreSize = currentSize;
        }
        log.debug("Round complete", { round: rounds, idleRounds, currScanSelected });
        this.results.roundsIdle = idleRounds;
        rounds++;
      }
    } finally {
      log.debug("IGCleaner.run exiting", { rounds, idleRounds, stopRequested: this.stopRequested });
      this.results.running = SessionsStatus.Stopped;
      // Cancel any in-flight task when we exit
      this.currentTask?.cancel("run:finally");
      this.currentTask = null;
    }
  }
}


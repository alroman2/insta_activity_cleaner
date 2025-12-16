import { ClickResult } from "@content/ports";
import { createLogger } from "@content/logger";

import { FSM } from "@content/utils/services/Manager/FSM";
import { IState, StateAPI, StateId} from "@content/utils/services/Manager/index";

import { LikeCleaner } from "@content/utils/services/Cleaner/Cleaner";

const log = createLogger("StateManager");

export class App {
    protected manager: StateManager<CleanerCtx>
    private ctx: CleanerCtx;

    constructor(initial: StateId = "Idle", tickMs: number = 1000){
        const cleaner = new LikeCleaner(document);
        const ctx: CleanerCtx = { cleaner, entitlement: null };
        this.ctx = ctx;

        const mgr = new StateManager<CleanerCtx>({
            ctx,
            initial: initial ?? "Error",
            tickMs: tickMs ?? 60
        });

        mgr
            .addState(TileStart as IState<CleanerCtx>)
            .addState(TileSelect as IState<CleanerCtx>)
            .addState(Unlike as IState<CleanerCtx>)
            .addState(Idle as IState<CleanerCtx>)
            .addState(ErrorState as IState<CleanerCtx>)

        this.manager = mgr;
    }

    public start(entitlement?: RunEntitlement): void {
        this.ctx.entitlement = entitlement ?? { mode: "paid", trialExpiresAt: null };
        this.manager.start();
    }

    public stop(): void {
        this.manager.stop();
    }
}

class StateManager<TCtx = unknown> extends  FSM<TCtx> {}

type CleanerCtx = {
    cleaner: InstanceType<typeof LikeCleaner>;
    entitlement: RunEntitlement | null;
};

type RunEntitlement = {
    mode: "paid" | "trial";
    trialExpiresAt?: number | null;
}

const STALL_WINDOW_MS = 30_000; // 30s

const haltIfTrialExpired = (api: StateAPI<CleanerCtx>): boolean => {
  const ent = api.ctx.entitlement;
  if (!ent || ent.mode !== "trial") return false;

  const expiresAt = ent.trialExpiresAt ?? null;
  if (!expiresAt) return false;
  if (Date.now() < expiresAt) return false;

  if (!api.get<boolean>("trial:alerted", false)) {
    api.set("trial:alerted", true);
    try {
      chrome.runtime.sendMessage({ type: "TRIAL_EXPIRED" });
    } catch (e) {
      log.debug(`Failed to notify trial expiration: ${e}`);
    }
  }

  api.stop("trial_expired");
  return true;
};

const Idle: IState<CleanerCtx> = {
  id: "Idle",

  async enter(api) {
    // clear any previous stall timer
    log.debug('Idle.Enter')
    api.set<number | null>("idle:stallSince", null);

    if (haltIfTrialExpired(api)) return;
  },

  async tick(api) {
    if (haltIfTrialExpired(api)) return;

    const { cleaner } = api.ctx;
    try {
        log.debug('Idle.tick: isTileLoading... '+ cleaner.isTileLoading)
      const loading = cleaner.isTileLoading; // spinner-based boolean

      if (!loading) {
        //clear stall timer and proceed
        api.set<number | null>("idle:stallSince", null);
        api.go("TileStart", undefined, "spinner_gone");
        return;
      }

      // spinner is visible: start or continue stall timing
      const now = api.now();
      let stallSince = api.get<number | null>("idle:stallSince", null);
      if (stallSince == null) {
        stallSince = now;
        api.set("idle:stallSince", stallSince);
        return; // start timing; check again next tick
      }

      // has it been continuously visible for ≥ 30s?
      if (now - stallSince >= STALL_WINDOW_MS) {
        api.go("ErrorState", new Error("Spinner visible for 30s; UI/network stuck"), "stall_timeout");
        return;
      }

      // still within the window, keep waiting
      return;
    } catch (e) {
      api.go("ErrorState", e, "idle_tick_exception");
    }
  },

  exit(api, reason) {
    // clean up stall timer when leaving Idle
    log.debug('Idle.exit:'+ reason );
    api.set<number | null>("idle:stallSince", null);
  }
};

const TileStart: IState<CleanerCtx> = {
    id: "TileStart",
    async enter(api) {
        log.debug("TileStart.Enter");
        if (haltIfTrialExpired(api)) return;
      
        const cleaner = api.ctx.cleaner;
        // Call the function to select the select button
        try {
            log.debug(`TileStart.Enter: Attempting to click Select button`);
            const clickRes: ClickResult = await cleaner.doSelectButton();
            log.debug(`TileStart.Enter: Select button click result:`, clickRes);
            if (!clickRes.ok) {
                log.error("TileStart.Enter: Select button click failed, moving to Error state");
                throw new Error("TileStart.Enter: Select button click failed");
            }

            api.go("TileSelect");
        } catch (e) {
            log.error("TileStart.Enter: Error clicking Select button:", e);
            api.go("ErrorState", e);
        }
    },
    tick(api) {
        
    },
    async exit(api, reason) {
        log.debug(`TileStart.Exit Reason: ${reason}`);
    }
};

const TileSelect: IState<CleanerCtx> = {
    id: "TileSelect",
    async enter(api) {
        log.debug("TileSelect.Enter");
        if (haltIfTrialExpired(api)) return;
        const cleaner = api.ctx.cleaner;
        
        // invoke igcleaner here to select tiles, dont await the promise
        const res = cleaner.doTileSelect();
        // we can have igcleaner signal when unlikes are needed via some shared state or event system.
    },
    async tick(api){
        if (haltIfTrialExpired(api)) return;
        const cleaner = api.ctx.cleaner;

        try{
            //PATCH: Sometimes the IG DOM seems to rehydrate and cause the select state to reset.
            //       Let's just quietly check for it on a tick and try again.
            const cancelbtn = await cleaner.didSelectionStatusChangeInDom();
            if(!cancelbtn) throw new Error('Cancel Button is no longer visible in DOM.')
        } catch (e){
            log.warn('TileSelect.Tick: '+ e)
            api.go("ErrorState")
        }
        
        //Let's poll for the status
        log.debug(`TileSelect.Tick: Auto select requested unlike ${cleaner.isTileSelectFinished()}`);
        if (cleaner.isTileSelectFinished()){ api.go("Unlike", null ,"Tile Select condition met");}
        
        
    },
    async exit(api, reason) {
        const cleaner = api.ctx.cleaner;
        const seshResults = await cleaner.stopTileSelect();
        log.debug(`TileSelect.Exit: State Results ${seshResults}`)
        log.debug(`TileSelect.Exit Reason: ${reason}`);
    }
};
  
const Unlike: IState<CleanerCtx> = {
    id: "Unlike",
    async enter(api) {
        log.debug("Unlike.Enter");
        if (haltIfTrialExpired(api)) return;
        const cleaner = api.ctx.cleaner;

        try {
        
            const res = await cleaner.doUnlikeButton();

            if(!res.ok) {
                throw new Error("An unlike button not clicked")
            }

            api.go("Idle");
        } catch (e) {
            log.warn("Unlike button not clicked:", e);
            api.go("ErrorState", e);
        }
    },
    tick(api){
        
    },
    async exit(api, reason) {
        log.debug(`Unlike.Exit Reason: ${reason}`);
    }
};

const ErrorState: IState<CleanerCtx> = {
    id: 'ErrorState',
    async enter(api, payload) {
        const e = payload as Error;
        log.debug(`Error.Enter Reason ${e.message}`)
        // we really fucked it if we are here, try to save it.
        api.stop(e.message)
    },

    async exit(api){
        // do any cleanup of service worker or chrome local/session storage

        // bye bye: this will reload, page and content memory start fsm again from fresh
        location.reload();
    }
};

import { createLogger } from "@content/logger";

import type { ClickResult, ButtonLikeQuery } from "@content/ports";
import { ClickerService } from "@content/utils/services/Interactors/ClickerService";
import { ButtonInteractor } from "@content/utils/services/Interactors/ButtonInteractor";
import { ButtonLikeFinder } from "@content/utils/services/Interactors/ButtonLikeFinder";
import { waitForConfirmUnlikeDialog, isVisible, hasVisibleSpinner } from "@content/utils/dom";

import { InMemoryTileStore } from "@content/utils/services/Tiles/TileStore";
import { TileFinder } from "@content/utils/services/Tiles/TileFinder";
import { TileSelector } from "@content/utils/services/Tiles/TileSelector";

import { CleanerSessionResult, IGCleaner } from "@content/utils/services/AutoSelect";

const log = createLogger("Cleaner");


export interface ICleaner {
    doUnlikeButton: () => Promise<ClickResult>;
    doSelectButton: () => Promise<ClickResult>;
    doTileSelect: () => Promise<void>;
    stopTileSelect: () => Promise<CleanerSessionResult>;
    isTileSelectFinished(): boolean;
    isIdleForLongerThan(): boolean;
    didSelectionStatusChangeInDom(): Promise<Boolean>;
    readonly isTileLoading: boolean;
}

export class LikeCleaner implements ICleaner {
    private finder: ButtonLikeFinder;
    private clicker: ClickerService;
    private button: ButtonInteractor;
    private auto: IGCleaner;
    private selector: TileSelector;
    private store: InMemoryTileStore;
    
    constructor(doc: Document = document){
        this.finder = new ButtonLikeFinder(doc);
        this.clicker = new ClickerService();
        this.button = new ButtonInteractor(this.finder, this.clicker);

        TileFinder.getInstance(document);
        
        this.store = new InMemoryTileStore();
        this.selector = new TileSelector(this.store, { bindStore: true, debounceMs: 150 });
        this.auto = new IGCleaner();
    }

    get isTileLoading(): boolean {
        return hasVisibleSpinner(document);
    }

    isIdleForLongerThan(roundsMax: number = 100): boolean{
        const sessionRes = this.auto.getSessionStatus()
        return roundsMax <= sessionRes.roundsIdle
    }

    async didSelectionStatusChangeInDom(): Promise<Boolean> {
        const res = await this.isCancelButtonAcitve();
        return res;
    }

    async doSelectButton(): Promise<ClickResult> {
        return await this.button.findAndClickByText(
                { text: /select/i, match: "contains", timeoutMs: 10000 },
                { retries: 1, keyboardFallback: false, lockTarget: true, predicateHandler: this.isCancelButtonAcitve}
        );
    
    }

    async doUnlikeButton(): Promise<ClickResult> {

        log.debug("Attempting to find and click the unlike control...");
        
        const clickRes = await this.button.findAndClickByText(
            { text: /Unlike/i, match: "contains", timeoutMs: 10000 },
            { retries: 1, keyboardFallback: false, lockTarget: true}
        );
        
        log.debug("Unlike button click results:", clickRes);
        if (!clickRes.ok) return clickRes;

        const dialog = await waitForConfirmUnlikeDialog(2000);
        
        const confirmRes = await this.button.findAndClickByText(
            { text: /Unlike/i, match: "contains", root: dialog, preferInnerText: true, timeoutMs: 8000 },
            { retries: 0, keyboardFallback: false, lockTarget: true, delayMs: 80 }
        );

        log.debug("Unlike confirm button click results:", confirmRes);
        if (!confirmRes.ok) return confirmRes;
        
        return confirmRes;
    
    }

    async doTileSelect(): Promise<void> {
        return await this.auto.run( this.selector , {
            batchSize: 15,
            perClickDelayMs: 10,
            verify: true,
            maxRounds: 100,
            maxIdleRounds: 100,
            scrollDelayMs: 1200
        });
    }

    async stopTileSelect(): Promise<CleanerSessionResult> {
        return await this.auto.stop();
    }

    isTileSelectFinished(): boolean {
        return this.auto.getStopConditionStatus()
    }

    private async isCancelButtonAcitve (): Promise<Boolean> {
        const btnFinder = new ButtonLikeFinder(document);
        const q: ButtonLikeQuery = { text: /cancel/i, match: "contains" };
        const el = await btnFinder.waitForOneByText(q);
        if (!el) return false;
        return (el?.innerText == "Cancel" && isVisible(el));
    }
} 
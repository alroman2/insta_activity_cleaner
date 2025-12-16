import { IClicker, ClickOption, ClickResult } from "../../../ports";
import { robustClick } from "./ClickerCore";

export class ClickerService implements IClicker {
    private min = 120;
    private max = 300;

    setDelays(minMs: number, maxMs: number): void {
        this.min = minMs;
        this.max = maxMs;
    }

    async click (el: HTMLElement, opts: ClickOption = {}): Promise<ClickResult> {
        const merged: ClickOption = { delayMs: this.min, ...opts };
        return robustClick(el, merged);
    }
}
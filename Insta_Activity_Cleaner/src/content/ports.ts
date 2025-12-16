/** Logging */

export type LogLevel = "none" | "error" | "warn" | "info" | "debug" | "trace";


export type Msg =
  | { type: "APP_START" }
  | { type: "APP_STOP" }
  | { type: "APP_STATUS" };

export type MsgResponse =
  | { ok: true; status?: "running" | "stopped" }
  | { ok: false; error: string };


// types for ButtonLikeFinder and Clicker services
export type TextMatch = "exact" | "contains" | "startsWith" | "endsWith" | RegExp;
export type ButtonLikeQuery = {
    text: string | RegExp;
    match?: TextMatch;          // default "contains"
    root?: ParentNode;          // default document
    preferInnerText?: boolean;  // default false (faster textContent)
    visibleOnly?: boolean;      // default true
};

export type WaitOptions = ButtonLikeQuery & {
    timeoutMs?: number;         // default 8000
};

export type ClickOption = {
    centerBias?: number;          // 0..1 (how close to center to click), default 0.5
    keyboardFallback?: boolean;   // try Space/Enter for role=button/checkbox
    retries?: number;             // how many alternate targets/tries
    delayMs?: number;             // small pause between down/up
    lockTarget?: boolean;        // do not retarget with elementfrompoint; dispatch on the given element
    predicateHandler?: Function;
};

export type ClickResult = { ok: boolean; target: HTMLElement | null };

// Additional interfaces for services
export interface IElementFinder {
    findOneByText(q: ButtonLikeQuery): HTMLElement | null;
    findAllByText(q: ButtonLikeQuery): HTMLElement[];
    waitForOneByText(q: WaitOptions): Promise<HTMLElement>;
}

export interface IClicker {
    click(el: HTMLElement, opts?: ClickOption): Promise<ClickResult>;
    setDelays(minMs: number, maxMs: number): void;
}

// High-level orchestrator for “find + click”
export interface IButtonInteractor {
  findAndClickByText(q: WaitOptions, click?: ClickOption): Promise<ClickResult>;
}

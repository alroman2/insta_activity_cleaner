// src/content/services/ClickService.ts
import { ClickResult, ClickOption } from "@content/ports";
import { isVisible } from "@content/utils/dom";
import { createLogger } from "@content/logger";

const log = createLogger("ClickCore");
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function rectCenter(el: Element, bias = 0.5) {
  const r = (el as HTMLElement).getBoundingClientRect();
  const x = r.left + r.width * bias;
  const y = r.top + r.height * bias;
  return { x, y };
}

function hasSemanticClickRole(el: Element) {
  if (!(el instanceof HTMLElement)) return false;
  if (el.tagName === "BUTTON" || el.tagName === "A") return true;
  const role = el.getAttribute("role");
  if (role === "button" || role === "checkbox" || role === "menuitem") return true;
  return el.hasAttribute("tabindex");
}

function bestInteractiveAncestor(el: HTMLElement | null): HTMLElement | null {
  return el?.closest?.('button,[role="button"],[role="checkbox"],[tabindex],a') as HTMLElement | null;
}

function dispatchPointerSequence(target: HTMLElement, x: number, y: number) {
  const common = { bubbles: true, cancelable: true, composed: true } as const;
  target.dispatchEvent(new PointerEvent("pointerover",  { ...common, clientX: x, clientY: y, pointerType: "mouse", pointerId: 1 }));
  target.dispatchEvent(new PointerEvent("pointerenter", { ...common, clientX: x, clientY: y, pointerType: "mouse", pointerId: 1 }));
  target.dispatchEvent(new PointerEvent("pointerdown",  { ...common, clientX: x, clientY: y, pointerType: "mouse", pointerId: 1, buttons: 1 }));
  target.dispatchEvent(new MouseEvent("mouseover", { ...common, clientX: x, clientY: y, button: 0, buttons: 1 }));
  target.dispatchEvent(new MouseEvent("mousedown",  { ...common, clientX: x, clientY: y, button: 0, buttons: 1 }));
  target.focus?.({ preventScroll: true });
}

function dispatchPointerUpAndClick(target: HTMLElement, x: number, y: number) {
  const common = { bubbles: true, cancelable: true, composed: true } as const;
  target.dispatchEvent(new PointerEvent("pointerup", { ...common, clientX: x, clientY: y, pointerType: "mouse", pointerId: 1 }));
  target.dispatchEvent(new MouseEvent("mouseup",     { ...common, clientX: x, clientY: y, button: 0 }));
  target.dispatchEvent(new MouseEvent("click",       { ...common, clientX: x, clientY: y, button: 0 }));
}

function keyboardActivate(target: HTMLElement) {
  const role = target.getAttribute("role");
  const common = { bubbles: true, cancelable: true, composed: true } as const;
  if (role === "button" || role === "checkbox" || target.tagName === "BUTTON") {
    target.focus?.({ preventScroll: true });
    target.dispatchEvent(new KeyboardEvent("keydown", { ...common, key: " ", code: "Space" }));
    target.dispatchEvent(new KeyboardEvent("keyup",   { ...common, key: " ", code: "Space" }));
    return true;
  }
  return false;
}

/** Robust click with optional retargeting when lockTarget=false. */
export async function robustClick(el: HTMLElement, opts: ClickOption = {}): Promise<ClickResult> {
  const run = async () => {
    log.debug(`Attempting to click: ${el}`)
    if (!el || !isVisible(el)) {
      log.debug("robustClick: target not visible", { el });
      return { ok: false, target: null };
    }

    const {
      centerBias = 0.5,
      keyboardFallback = true,
      retries = 1,
      delayMs = 60,
      // ⬅️ Back to the original ergonomic default
      lockTarget = hasSemanticClickRole(el),
    } = opts as any;

    const t0 = (performance?.now?.() ?? Date.now());

    el.scrollIntoView?.({ block: "center", behavior: "instant" as ScrollBehavior });
    await sleep(30);

    let lastTarget: HTMLElement | null = null;
    let attempts = 0;

    while (attempts++ <= retries) {
      const { x, y } = rectCenter(el, centerBias);
      log.debug(`attempt ${attempts}/${retries + 1}`, { x, y });

      let target: HTMLElement | null;

      if (lockTarget) {
        //  Respect the caller’s choice—no auto-retargeting
        target = el;
      } else {
        // Retarget using hit-testing, then lift to an interactive ancestor
        const top = document.elementFromPoint(x, y) as HTMLElement | null;
        const candidate = top?.matches?.('[data-bloks-name="ig.components.Icon"]')
          ? bestInteractiveAncestor(top)
          : top;
        target = (candidate || bestInteractiveAncestor(el) || el);
      }

      if (!target || !isVisible(target)) {
        log.debug("target not visible, retrying…", target);
        continue;
      }

      dispatchPointerSequence(target, x, y);
      log.debug("dispatched pointerdown/mousedown", target);
      await sleep(delayMs);
      dispatchPointerUpAndClick(target, x, y);
      log.debug("dispatched pointerup/mouseup/click", target);

      // Native click as a safety—helps when PE is none but handlers listen on ancestors
      try { target.click?.(); } catch {}

      lastTarget = target;

      const dt = (performance?.now?.() ?? Date.now()) - t0;
      log.debug(`success in attempted click ${dt.toFixed(1)}ms`, target);

      if (opts.predicateHandler) {
        const predicateResults = await opts.predicateHandler()
        return {ok: predicateResults, target: el}
      }

      //if predicate is not provided for verification, assume click was succesfull as long as dipatch went off.
      return { ok: true, target };
    }

    if (keyboardFallback && keyboardActivate(el)) {
      await sleep(80);
      const dt = (performance?.now?.() ?? Date.now()) - t0;
      log.debug(`keyboard fallback success in ${dt.toFixed(1)}ms`, el);

      if (opts.predicateHandler){
        const predicateResults = await opts.predicateHandler()
        return {ok: predicateResults, target: el}
      }

      return { ok: true, target: el };
    }


    // dispatching click ran out of tries and noo keyboard fallback.Fail.
    const dt = (performance?.now?.() ?? Date.now()) - t0;
    log.debug(`failed after ${dt.toFixed(1)}ms`, el);
    return { ok: false, target: lastTarget };
  };

  return await run();
}

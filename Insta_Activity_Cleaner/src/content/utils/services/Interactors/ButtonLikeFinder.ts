import { IElementFinder, ButtonLikeQuery, WaitOptions, TextMatch } from "@content/ports";
import { norm, isVisible, getAccessibleName, closestClickableAncestor } from "@content/utils/dom";

const TextMatches = (value: string, needle: string | RegExp, mode: TextMatch) => {
  if (needle instanceof RegExp) return needle.test(value);
  const v = norm(value), n = norm(needle);
  switch (mode) {
    case "exact":      return v === n;
    case "contains":   return v.includes(n);
    case "startsWith": return v.startsWith(n);
    case "endsWith":   return v.endsWith(n);
    default:           return v.includes(n);
  }
};

const getSpanText = (span: Element, preferInnerText: boolean) =>
  preferInnerText ? (span as HTMLElement).innerText ?? "" : span.textContent ?? "";

// ---- helpers to prefer truly clickable nodes ----
function pe(el: Element): string { return getComputedStyle(el as HTMLElement).pointerEvents || ""; }
function isPEAuto(el: Element): boolean { return pe(el) !== "none"; }
function isPointery(el: Element): boolean {
  const c = getComputedStyle(el as HTMLElement).cursor || "";
  return c.includes("pointer");
}
function depth(el: Element): number {
  let d = 0, n: Element | null = el;
  while ((n = n.parentElement)) d++;
  return d;
}
function score(el: HTMLElement): number {
  // higher is better
  let s = 0;
  if (isPEAuto(el)) s += 10; else s -= 10;
  if (isPointery(el)) s += 3;
  if (el.tabIndex >= 0) s += 1;
  s += Math.min(5, depth(el) * 0.5); // prefer deeper nodes
  return s;
}

export class ButtonLikeFinder implements IElementFinder {
  constructor(private defaultRoot: ParentNode = document) {}

  findAllByText(q: ButtonLikeQuery): HTMLElement[] {
    const {
      text,
      match = "contains",
      root = this.defaultRoot,
      preferInnerText = false,
      visibleOnly = true,
    } = q;

    // Button-like candidates
    const containers = Array.from(
      root.querySelectorAll<HTMLElement>('button,[role="button"],[role="checkbox"],[tabindex],a')
    ).filter(el => !visibleOnly || isVisible(el));

    // Filter by text (accessible name + raw text)
    const matched = containers.filter(el => {
      const acc = getAccessibleName(el) ?? "";
      const raw = preferInnerText ? el.innerText : (el.textContent ?? "");
      return TextMatches(`${acc} ${raw}`.trim(), text, match);
    });

    if (matched.length) {
      // Prefer elements that can actually receive pointer events
      return matched
        .sort((a, b) => score(b) - score(a))
        .filter((el, i, arr) => arr.indexOf(el) === i);
    }

    // Fallback: spans → climb to nearest clickable ancestor
    const spans = Array.from(root.querySelectorAll("span")).filter(el => !visibleOnly || isVisible(el));
    const results: HTMLElement[] = [];
    for (const sp of spans) {
      const t = getSpanText(sp, preferInnerText);
      if (t && TextMatches(t, text, match)) {
        const clickable = closestClickableAncestor(sp) as HTMLElement | null;
        if (clickable && (!visibleOnly || isVisible(clickable)) && isPEAuto(clickable)) {
          results.push(clickable);
        }
      }
    }
    // dedupe
    return results.filter((el, i, arr) => arr.indexOf(el) === i);
  }

  findOneByText(q: ButtonLikeQuery): HTMLElement | null {
    return this.findAllByText(q)[0] ?? null;
  }

  waitForOneByText(q: WaitOptions): Promise<HTMLElement> {
    const { timeoutMs = 8000, ...rest } = q;
    const root = (rest.root ?? this.defaultRoot) as Document | Element;

    // TDZ-safe: declare first, never shadow
    let observer: MutationObserver | null = null;
    let timer: number | undefined;
    let settled = false;

    const cleanup = () => {
      if (observer) { observer.disconnect(); observer = null; }
      if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    };

    const tryFindNow = (): HTMLElement | null => {
      const el = this.findOneByText({ ...rest, root });
      if (el && observer) observer.disconnect();
      return el;
    };

    return new Promise<HTMLElement>((resolve, reject) => {
      const immediate = tryFindNow();
      if (immediate) { resolve(immediate); return; }

      observer = new MutationObserver(() => {
        if (settled) return;
        const el = tryFindNow();
        if (el) {
          settled = true;
          cleanup();
          resolve(el);
        }
      });

      observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["aria-label", "role", "title", "class", "style", "data-testid"],
        characterData: true,
      });

      timer = window.setTimeout(() => {
        if (settled) return;
        const el = tryFindNow();
        cleanup();
        el ? resolve(el)
           : reject(new Error(`Button-like "${String((rest as any).text)}" not found in ${timeoutMs}ms`));
      }, timeoutMs);
    });
  }
}

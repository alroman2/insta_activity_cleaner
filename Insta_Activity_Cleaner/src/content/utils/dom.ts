export const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Is the element visible (not display:none, visibility:hidden, and has a non-zero box in real browsers)?
 * Considers jsdom as always visible unless explicitly hidden (no layout).
 * @param el Element to check
 * @returns 
 */
export const isVisible = (el: Element): boolean => {
  const he = el as HTMLElement;
  const cs = getComputedStyle(he);

  // Explicitly hidden → not visible
  if (cs.display === "none" || cs.visibility === "hidden") {
    return false;
  }

  // In jsdom there is no layout: treat elements as visible unless explicitly hidden.
  const ua = (he.ownerDocument?.defaultView as any)?.navigator?.userAgent ?? "";
  if (/\bjsdom\b/i.test(ua)) return true;

  // Real browser: also require a non-zero box
  const r = he.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

/**
 * Is the element visible and can be interacted with (pointer-events not "none")?
 * @param el Element to check
 * @returns boolean - is the element visible and has pointer-events enabled
 */
export const isInteractable = (el: Element): boolean => {
  return isVisible(el) && getComputedStyle(el as HTMLElement).pointerEvents !== "none";
}


export const getAccessibleName = (el: Element): string | null => {
  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const t = labelledBy
      .split(/\s+/)
      .map(id => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    if (t.trim()) return t;
  }
  return el.getAttribute("aria-label");
};

export const closestClickableAncestor = (el: Element | null): HTMLElement | null =>
  (el?.closest?.('button, a, [role="button"], [role="checkbox"], [tabindex]') as HTMLElement) ??
  (el?.closest?.("div") as HTMLElement) ?? null;


  export function isTileSelected(tile: HTMLElement): boolean {
    const overlay = tile.querySelector<HTMLElement>('[data-testid="bulk_action_checkbox"]');
    if (!overlay) return false;

    // 1) Trust ARIA if IG exposes it on the toggle
    const toggle = overlay.querySelector<HTMLElement>('[role="button"][aria-label*="toggle checkbox" i]');
    if (toggle && (toggle.getAttribute("aria-pressed") != null || toggle.getAttribute("aria-checked") != null)) {
      const pressed = toggle.getAttribute("aria-pressed");
      const checked = toggle.getAttribute("aria-checked");
      if (pressed === "true" || checked === "true") return true;
      if (pressed === "false" || checked === "false") return false;
      // fall through if ARIA not provided / not updated
    }

    // 2) Icon heuristic: selected shows a blue filled check icon
    const icon = overlay.querySelector<HTMLElement>('[data-bloks-name="ig.components.Icon"]');
    if (!icon) return false;

    // mask-image often contains "circle-check__filled__" when ON
    const maskImage = getComputedStyle(icon).getPropertyValue("mask-image") || "";
    const hasFilledCheck = /circle[-_]check__filled/i.test(maskImage) || /check/i.test(maskImage);

    // background-color turns IG blue when ON
    const bg = getComputedStyle(icon).backgroundColor;

    //Patch: loosen to either/or as IG sometimes changes styles. They have changed rgb values before.
    const isBlue = isRgbCloseTo(bg, { r: 0, g: 149, b: 246 }, 30); // small tolerance

    // Require both a check-y mask and the blue color to be safe
    // Patch: Loosen to either/or as IG sometimees changes styles
    if (hasFilledCheck || isBlue) return true;

    // Not confidently selected
    return false;
}

function isRgbCloseTo(input: string, target: { r: number; g: number; b: number }, tol = 12): boolean {
  const m = input.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return false;
  const [r, g, b, aStr] = [Number(m[1]), Number(m[2]), Number(m[3]), m[4]];
  if (aStr !== undefined && Number(aStr) === 0) return false; // fully transparent ⇒ not selected
  return Math.abs(r - target.r) <= tol && Math.abs(g - target.g) <= tol && Math.abs(b - target.b) <= tol;
}

// The dialog's text signature (normalized)
const CONFIRM_UNLIKE_SIGNATURE = {
  header: norm("Unlike posts?"),
  prompt: norm("Are you sure you want to unlike these posts?"),
  confirm: norm("Unlike"),
  cancel: norm("Cancel"),
};

function looksLikeConfirmUnlikeDialog(node: Element): boolean {
  if (!(node instanceof HTMLElement)) return false;

  // Prefer the class hint if available (but don't require it)
  const hasHintClasses =
    node.classList.contains("x1n2onr6") && node.classList.contains("xzkaem6");

  // Check text signature
  const text = norm((node as HTMLElement).innerText || node.textContent || "");
  if (!text) return false;

  const hasAllBits =
    text.includes(CONFIRM_UNLIKE_SIGNATURE.header) &&
    text.includes(CONFIRM_UNLIKE_SIGNATURE.prompt) &&
    text.includes(CONFIRM_UNLIKE_SIGNATURE.confirm) &&
    text.includes(CONFIRM_UNLIKE_SIGNATURE.cancel);

  // Accept if text matches; the class hint just increases confidence
  return hasAllBits || (hasAllBits && hasHintClasses);
}

// Among matches, prefer:
// 1) has both hint classes
// 2) is deeper (usually the actual dialog container vs outer shells)
function scoreDialogCandidate(el: HTMLElement): number {
  let s = 0;
  if (el.classList.contains("x1n2onr6")) s += 2;
  if (el.classList.contains("xzkaem6")) s += 2;

  // Prefer nodes that actually contain a button-like "Unlike" inside
  if (el.querySelector('button, [role="button"], [tabindex]')) s += 1;

  // Prefer deeper elements (more specific)
  let d = 0, n: HTMLElement | null = el;
  while ((n = n.parentElement)) d++;
  s += Math.min(10, d * 0.2);

  return s;
}

function pickBestDialog(cands: HTMLElement[]): HTMLElement {
  return cands.sort((a, b) => scoreDialogCandidate(b) - scoreDialogCandidate(a))[0];
}

export async function waitForConfirmUnlikeDialog(timeoutMs = 8000): Promise<HTMLElement> {
  const scan = (): HTMLElement | null => {
    // Search likely containers first; keep it broad but cheap
    const candidates = Array.from(
      document.querySelectorAll<HTMLElement>(
        '.x1n2onr6.xzkaem6, [role="dialog"], ._a9-v, ._a9-y, ._a9-z'
      )
    );

    const matches = candidates.filter(looksLikeConfirmUnlikeDialog);
    if (matches.length) return pickBestDialog(matches);

    // Last resort: full document scan for heavy DOMs (still quick enough in practice)
    const allDivs = Array.from(document.querySelectorAll<HTMLElement>("div"));
    const wideMatches = allDivs.filter(looksLikeConfirmUnlikeDialog);
    if (wideMatches.length) return pickBestDialog(wideMatches);

    return null;
  };

  // Immediate check
  const immediate = scan();
  if (immediate) return immediate;

  // Observe for it to appear
  return new Promise<HTMLElement>((resolve, reject) => {
    const obs = new MutationObserver(() => {
      const dlg = scan();
      if (dlg) {
        obs.disconnect();
        resolve(dlg);
      }
    });

    obs.observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
      attributeFilter: ["class", "role", "style", "aria-label", "dir"],
    });

    const t = window.setTimeout(() => {
      obs.disconnect();
      reject(new Error("Confirm-Unlike dialog not found in time"));
    }, timeoutMs);
  });
}

export function isSpinnerVisible(root: ParentNode = document): boolean {
  // robust to class churn: prefer ARIA/role cues IG uses for the loading spinner
  const cand =
    root.querySelector('[role="progressbar"]') ||
    root.querySelector('svg[aria-label="Loading…"], svg[aria-label="Loading..."]') ||
    root.querySelector('[data-visualcompletion="loading-state"]') ||
    root.querySelector('[data-bloks-name="ig.components.Spinner"]');

  return !!(cand && isActuallyVisible(cand as Element));
}

function isActuallyVisible(el: Element): boolean {
  if (!el.isConnected) return false;
  const rect = (el as HTMLElement).getBoundingClientRect();
  const cs = getComputedStyle(el as HTMLElement);
  if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
  // treat small positive area as "visible enough"
  return rect.width > 1 && rect.height > 1;
}

export function hasVisibleSpinner(root = document): boolean {
  const sel = '[data-visualcompletion="loading-state"][role="progressbar"],svg[aria-label="Loading…"],svg[aria-label="Loading..."]';
  const nodes = Array.from(root.querySelectorAll(sel));
  const isZeroish = (v: string) => parseFloat(v || '0') <= 0.01;

  const isVisible = (el: Element) => {
    if (!el.isConnected || (el as HTMLElement).hidden) return false;
    if ((el as HTMLElement).getClientRects().length === 0) return false;
    let n: HTMLElement | null = el as HTMLElement;
    while (n) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || isZeroish(cs.opacity)) return false;
      n = n.parentElement;
    }
    const r = (el as HTMLElement).getBoundingClientRect();
    const vw = innerWidth || document.documentElement.clientWidth;
    const vh = innerHeight || document.documentElement.clientHeight;
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
  };

  return nodes.some(isVisible);
}
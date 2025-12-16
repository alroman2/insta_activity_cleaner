// tests/buttonLikeFinder.test.ts
import { describe, it, expect } from "vitest";
import { ButtonLikeFinder } from "../src/content/utils/services/Interactors/ButtonLikeFinder";

describe("ButtonLikeFinder", () => {
  it("finds a real button by aria-label text", () => {
    document.body.innerHTML = `
      <div>
        <button aria-label="Select">…</button>
      </div>
    `;
    const finder = new ButtonLikeFinder(document);
    const el = finder.findOneByText({ text: /select/i });
    expect(el).toBeInstanceOf(HTMLElement);
    expect(el?.getAttribute("aria-label")).toBe("Select");
  });

  it("finds a clickable ancestor when only a span contains the text", () => {
    document.body.innerHTML = `
      <div role="button" tabindex="0" id="clickable">
        <span> Select </span>
      </div>
    `;
    const finder = new ButtonLikeFinder(document);
    const el = finder.findOneByText({ text: "select" });
    expect(el).toBeInstanceOf(HTMLElement);
    expect((el as HTMLElement).id).toBe("clickable");
  });

  it("ignores invisible matches by default", () => {
    document.body.innerHTML = `
      <div role="button" style="display:none"><span>Select</span></div>
      <div role="button" id="v"><span>Other</span></div>
    `;
    const finder = new ButtonLikeFinder(document);
    const el = finder.findOneByText({ text: "select" });
    expect(el).toBeNull();
    // but if we allow invisible:
    const el2 = finder.findOneByText({ text: "select", visibleOnly: false });
    expect(el2).toBeInstanceOf(HTMLElement);
  });

  it("waitForOneByText resolves when node is added later (MutationObserver)", async () => {
    document.body.innerHTML = `<div id="root"></div>`;
    const root = document.getElementById("root")!;

    const finder = new ButtonLikeFinder(document);

    // Schedule element insertion
    setTimeout(() => {
      const wrap = document.createElement("div");
      wrap.setAttribute("role", "button");
      wrap.setAttribute("tabindex", "0");
      wrap.innerHTML = `<span>Select</span>`;
      root.appendChild(wrap);
    }, 10);

    const el = await finder.waitForOneByText({ text: /select/i, timeoutMs: 1000 });
    expect(el).toBeInstanceOf(HTMLElement);
    expect(el.getAttribute("role")).toBe("button");
  });
});

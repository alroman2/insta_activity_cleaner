// tests/buttonInteractor.test.ts
import { describe, it, expect, vi } from "vitest";
import { ButtonInteractor } from "../src/content/utils/services/Interactors/ButtonInteractor";
import type {
  IElementFinder,
  IClicker,
  ClickResult,
  WaitOptions,
  ClickOption
} from "../src/content/ports";

describe("ButtonInteractor", () => {
  it("calls finder.waitForOneByText and clicker.click with the same args", async () => {
    const el = document.createElement("div");

    const finder: IElementFinder = {
      findAllByText: vi.fn(),
      findOneByText: vi.fn(),
      waitForOneByText: vi.fn().mockResolvedValue(el)
    };

    const clickRes: ClickResult = { ok: true, target: el };
    const clicker: IClicker = {
      click: vi.fn().mockResolvedValue(clickRes),
      setDelays: vi.fn()
    };

    const interactor = new ButtonInteractor(finder, clicker);

    const q: WaitOptions = { text: /select/i, timeoutMs: 1234 };
    const opts: ClickOption = { retries: 3, keyboardFallback: true };

    const res = await interactor.findAndClickByText(q, opts);

    expect(res).toEqual(clickRes);
    expect(finder.waitForOneByText).toHaveBeenCalledTimes(1);
    expect(finder.waitForOneByText).toHaveBeenCalledWith(q);
    expect(clicker.click).toHaveBeenCalledTimes(1);
    expect(clicker.click).toHaveBeenCalledWith(el, opts);
  });

  it("propagates errors from the finder and does not call clicker", async () => {
    const err = new Error("not found");

    const finder: IElementFinder = {
      findAllByText: vi.fn(),
      findOneByText: vi.fn(),
      waitForOneByText: vi.fn().mockRejectedValue(err)
    };

    const clicker: IClicker = { 
      click: vi.fn(), 
      setDelays: vi.fn() 
    };

    const interactor = new ButtonInteractor(finder, clicker);

    await expect(interactor.findAndClickByText({ text: "Select" })).rejects.toThrow(err);
    expect(clicker.click).not.toHaveBeenCalled();
  });

  it("returns a failed click result if clicker returns ok=false", async () => {
    const el = document.createElement("div");

    const finder: IElementFinder = {
      findAllByText: vi.fn(),
      findOneByText: vi.fn(),
      waitForOneByText: vi.fn().mockResolvedValue(el)
    };

    const clicker: IClicker = {
      click: vi.fn().mockResolvedValue({ ok: false, target: el }),
      setDelays: vi.fn()
    };

    const interactor = new ButtonInteractor(finder, clicker);
    const res = await interactor.findAndClickByText({ text: "Select" });

    expect(res.ok).toBe(false);
    expect(clicker.click).toHaveBeenCalledOnce();
  });
});

import type { Page } from "@playwright/test";
import { test, expect, openReader } from "./fixture.ts";

const panelWidth = (page: Page) => page.locator("aside").first().evaluate((e) => e.getBoundingClientRect().width);

test.describe("reader panel resize", () => {
  test.use({ viewport: { width: 1440, height: 900 }, hasTouch: true });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("lsh-panel-w", "460"));
  });

  test("drags with a mouse", async ({ page, state }) => {
    await openReader(page, state);
    const before = await panelWidth(page);
    const h = (await page.getByRole("separator", { name: "Resize panel" }).boundingBox())!;
    const y = h.y + h.height / 2;
    await page.mouse.move(h.x + h.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(h.x + h.width / 2 + 40, y, { steps: 5 });
    await page.mouse.move(h.x + h.width / 2 + 80, y, { steps: 5 });
    await page.mouse.up();
    expect(before - (await panelWidth(page))).toBeGreaterThan(60);
  });

  test("drags with a finger", async ({ page, state, browserName }) => {
    test.skip(browserName !== "chromium", "Playwright sends touch moves only through Chromium's DevTools protocol");
    await openReader(page, state);
    const before = await panelWidth(page);
    const h = (await page.getByRole("separator", { name: "Resize panel" }).boundingBox())!;
    const x = h.x + h.width / 2;
    const y = h.y + h.height / 2;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", dx: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: x + dx, y }] });
    await touch("touchStart", 0);
    for (let dx = 10; dx <= 80; dx += 10) await touch("touchMove", dx);
    await touch("touchEnd", 80);
    expect(before - (await panelWidth(page))).toBeGreaterThan(60);
  });
});

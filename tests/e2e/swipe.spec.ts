import type { CDPSession, Page } from "@playwright/test";
import { test, expect, IPAD, openReader } from "./fixture.ts";

type Pt = { x: number; y: number };

/** Moves fingers in 8 steps from `from` to `to` (one entry per finger), through Chromium's DevTools protocol. */
async function gesture(cdp: CDPSession, from: Pt[], to: Pt[]) {
  const at = (k: number) => from.map((f, i) => ({ x: f.x + ((to[i].x - f.x) * k) / 8, y: f.y + ((to[i].y - f.y) * k) / 8, id: i }));
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
  for (let k = 1; k <= 8; k++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(k) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function slideCenter(page: Page): Promise<Pt> {
  const b = (await page.locator('img[alt^="Slide "]').first().boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

test.describe("swiping slides", () => {
  test.use({ viewport: IPAD.portrait, hasTouch: true });
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "chromium", "Playwright sends touch moves only through Chromium's DevTools protocol");
  });

  test("left goes to the next slide, right to the previous", async ({ page, state }) => {
    await openReader(page, state);
    const cdp = await page.context().newCDPSession(page);
    const c = await slideCenter(page);
    await gesture(cdp, [{ x: c.x + 120, y: c.y }], [{ x: c.x - 120, y: c.y + 10 }]);
    await expect(page).toHaveURL(/p=4/);
    // Swipe back once slide 4 is on screen, as a person would (under load it can take a moment).
    await expect(page.locator('img[alt="Slide 4"]')).toHaveClass(/opacity-100/);
    await gesture(cdp, [{ x: c.x - 120, y: c.y }], [{ x: c.x + 120, y: c.y }]);
    await expect(page).toHaveURL(/p=3/);
  });

  test("a vertical move or a pinch never changes the slide", async ({ page, state }) => {
    await openReader(page, state);
    const cdp = await page.context().newCDPSession(page);
    const c = await slideCenter(page);
    await gesture(cdp, [{ x: c.x, y: c.y - 100 }], [{ x: c.x + 40, y: c.y + 100 }]);
    await gesture(cdp, [{ x: c.x - 20, y: c.y }, { x: c.x + 20, y: c.y }], [{ x: c.x - 160, y: c.y }, { x: c.x + 160, y: c.y }]);
    await gesture(cdp, [{ x: c.x + 100, y: c.y - 30 }, { x: c.x + 100, y: c.y + 30 }], [{ x: c.x - 100, y: c.y - 30 }, { x: c.x - 100, y: c.y + 30 }]);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/p=3/);
  });
});

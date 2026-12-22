import { test, expect, IPAD, openReader, slideWidth, type IpadSize } from "./fixture.ts";

/** The smallest slide width each size must give, in CSS pixels. */
const MIN_SLIDE: Record<IpadSize, number> = {
  landscape: 550,
  portrait: IPAD.portrait.width * 0.9,
  splitView: IPAD.splitView.width * 0.9,
};

for (const size of Object.keys(IPAD) as IpadSize[]) {
  test.describe(`iPad ${size}`, () => {
    test.use({ viewport: IPAD[size], hasTouch: true });

    test("reader: the slide is big enough and nothing scrolls sideways", async ({ page, state }, info) => {
      await openReader(page, state);
      const width = await slideWidth(page);
      info.annotations.push({ type: "slide width", description: `${Math.round(width)} px of ${IPAD[size].width}` });
      expect(width).toBeGreaterThanOrEqual(MIN_SLIDE[size]);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });

    for (const [name, url] of [
      ["library", () => "/"],
      ["course page", (s: { courseId: string }) => `/c/${s.courseId}`],
      ["settings", () => "/settings"],
      ["document view", (s: { readingUrl: string }) => s.readingUrl],
    ] as const) {
      test(`${name}: nothing scrolls sideways`, async ({ page, state }) => {
        await page.goto(url(state as never));
        await page.waitForLoadState("networkidle");
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
      });
    }

    test("reader: the explanation panel is on screen", async ({ page, state }) => {
      await openReader(page, state);
      const tabs = page.getByRole("button", { name: "Explain", exact: true });
      await expect(tabs).toBeInViewport();
    });
  });
}

test.describe("iPad portrait: slide drawer", () => {
  test.use({ viewport: IPAD.portrait, hasTouch: true });

  test("starts closed, opens, and closes after picking a slide", async ({ page, state }) => {
    await openReader(page, state);
    const drawer = page.getByRole("navigation", { name: "Slides" });
    await expect(drawer).toHaveCount(0);
    await page.getByRole("button", { name: "Show slides" }).click();
    await expect(drawer).toBeVisible();
    await drawer.getByRole("button", { name: "Slide 5", exact: true }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page).toHaveURL(/p=5/);
  });
});

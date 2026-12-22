import { test, expect, IPAD, openReader } from "./fixture.ts";

/** The open dictionary card: it is the only thing on the page showing a term's definition. */
const card = (page: import("@playwright/test").Page) => page.locator("[data-term-card]");

test.describe("touch: dictionary terms", () => {
  test.use({ viewport: IPAD.portrait, hasTouch: true });

  test("a tap opens the card, it stays open, and a tap elsewhere closes it", async ({ page, state }) => {
    await openReader(page, state);
    const term = page.locator(".term-link").first();
    await term.scrollIntoViewIfNeeded();
    await term.tap();
    await page.waitForTimeout(1000);
    await expect(card(page)).toBeVisible();
    // Tapping inside the card keeps it open.
    await card(page).tap({ position: { x: 20, y: 20 } });
    await page.waitForTimeout(400);
    await expect(card(page)).toBeVisible();
    await page.getByRole("heading").first().tap();
    await expect(card(page)).toHaveCount(0);
  });
});

test.describe("mouse: dictionary terms", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("hovering opens the card and moving away closes it", async ({ page, state }) => {
    await openReader(page, state);
    const term = page.locator(".term-link").first();
    await term.hover();
    await expect(card(page)).toBeVisible();
    await page.mouse.move(5, 5);
    await expect(card(page)).toHaveCount(0);
  });

  test("the mouse can move from the term onto the card", async ({ page, state }) => {
    await openReader(page, state);
    await page.locator(".term-link").first().hover();
    await expect(card(page)).toBeVisible();
    await card(page).hover({ position: { x: 30, y: 30 } });
    await page.waitForTimeout(500);
    await expect(card(page)).toBeVisible();
  });

  test("keyboard focus opens the card", async ({ page, state }) => {
    await openReader(page, state);
    await page.locator(".term-link").first().focus();
    await expect(card(page)).toBeVisible();
  });
});

test.describe("touch: slide pointers", () => {
  // isMobile makes the browser report a coarse pointer, as an iPad's finger is.
  test.use({ viewport: IPAD.portrait, hasTouch: true, isMobile: true });

  const tip = (page: import("@playwright/test").Page) => page.getByRole("tooltip");

  test("a tap shows the popup, it stays, and a tap elsewhere closes it", async ({ page, state }) => {
    await openReader(page, state);
    await page.locator(".ptr-box").nth(1).tap();
    await page.waitForTimeout(1000);
    await expect(tip(page)).toBeVisible();
    await expect(tip(page)).toContainText("2");
    // Elsewhere on the slide, away from every pointer.
    const img = (await page.locator('img[alt^="Slide "]').first().boundingBox())!;
    await page.touchscreen.tap(img.x + img.width - 20, img.y + img.height - 20);
    await expect(tip(page)).toHaveCount(0);
  });

  test("the pointer popups setting applies to taps", async ({ page, state }) => {
    await page.addInitScript(() => localStorage.setItem("lsh-pointer-tips", "false"));
    await openReader(page, state);
    await page.locator(".ptr-box").nth(1).tap();
    await page.waitForTimeout(500);
    await expect(tip(page)).toHaveCount(0);
  });

  test("number badges take taps up to 20 px from their center", async ({ page, state }) => {
    await openReader(page, state);
    const b = (await page.locator(".ptr-badge").first().boundingBox())!;
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    for (const [dx, dy] of [[-19, 0], [19, 0], [0, -19], [0, 19]]) {
      const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className ?? "", [cx + dx, cy + dy]);
      expect(hit, `${dx},${dy}`).toContain("ptr-badge");
    }
  });
});

test.describe("mouse: slide pointers", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("hovering shows the popup beside the mouse and leaving hides it", async ({ page, state }) => {
    await openReader(page, state);
    const box = page.locator(".ptr-box").nth(1);
    await box.hover();
    await expect(page.getByRole("tooltip")).toBeVisible();
    await expect(box).toHaveClass(/is-active/);
    await page.mouse.move(5, 5);
    await expect(page.getByRole("tooltip")).toHaveCount(0);
  });
});

test.describe("touch: buttons a mouse reveals by hovering", () => {
  test.use({ viewport: IPAD.portrait, hasTouch: true, isMobile: true });

  test("are always shown", async ({ page, state }) => {
    await page.goto(`/c/${state.courseId}`);
    await page.waitForLoadState("networkidle");
    const menu = page.locator(".group span.size-8").first();
    await expect(menu).toHaveCSS("opacity", "1");
    await page.goto(`/c/${state.courseId}/glossary`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByTitle("Edit definition").first()).toBeInViewport();
    expect(await page.getByTitle("Edit definition").first().evaluate((e) => getComputedStyle(e.parentElement!).opacity)).toBe("1");
  });
});

test.describe("mouse: buttons revealed by hovering", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("stay hidden until hovered", async ({ page, state }) => {
    await page.goto(`/c/${state.courseId}`);
    await page.waitForLoadState("networkidle");
    await expect(page.locator(".group span.size-8").first()).toHaveCSS("opacity", "0");
  });
});

test.describe("text fields", () => {
  const sizes = (page: import("@playwright/test").Page) =>
    page.evaluate(() =>
      [...document.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select")]
        .filter((e) => (e as HTMLElement).offsetParent)
        .map((e) => parseFloat(getComputedStyle(e).fontSize)),
    );

  test.describe("on touch", () => {
    test.use({ viewport: IPAD.portrait, hasTouch: true, isMobile: true });
    test("are at least 16 px, so Safari doesn't zoom", async ({ page, state }) => {
      await openReader(page, state);
      await page.getByRole("button", { name: "Ask", exact: true }).click();
      await page.locator("textarea").first().waitFor();
      const s = await sizes(page);
      expect(s.length).toBeGreaterThan(1);
      for (const v of s) expect(v).toBeGreaterThanOrEqual(16);
    });
  });

  test.describe("with a mouse", () => {
    test.use({ viewport: { width: 1440, height: 900 } });
    test("keep their own sizes", async ({ page, state }) => {
      await openReader(page, state);
      expect(Math.min(...(await sizes(page)))).toBeLessThan(16);
    });
  });
});

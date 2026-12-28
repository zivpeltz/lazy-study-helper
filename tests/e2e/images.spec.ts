import { test, expect } from "./fixture.ts";

test("a page image that fails is retried, then offers a reload that works", async ({ page, state }) => {
  let failing = true;
  let asked = 0;
  await page.route(/\/pages\/2\.jpg\?w=1600/, (route) => (asked++, failing ? route.abort() : route.continue()));
  await page.goto(state.readerUrl.replace("p=3", "p=2"));
  const reload = page.getByRole("main").getByTitle("Reload this page image");
  await expect(reload).toBeVisible();
  expect(asked).toBeGreaterThanOrEqual(3);
  failing = false;
  await reload.click();
  const slide = page.getByRole("img", { name: "Slide 2", exact: true });
  await expect(slide).toBeVisible();
  await expect.poll(() => slide.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
});

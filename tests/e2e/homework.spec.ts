import { test, expect, IPAD } from "./fixture.ts";
import type { APIRequestContext } from "@playwright/test";
import type { HomeworkState } from "../../shared/types.ts";

test.describe.configure({ mode: "default" });

type Hw = { courseId: string; docId: string; solutionId: string };
const url = (h: Hw) => `/c/${h.courseId}/d/${h.docId}`;
const api = (h: Hw) => `/api/courses/${h.courseId}/docs/${h.docId}/homework`;
const state = async (request: APIRequestContext, h: Hw) => (await (await request.get(api(h))).json()) as HomeworkState;

async function summarized(request: APIRequestContext, h: Hw) {
  if (!(await state(request, h)).summary) await request.post(api(h));
  await expect.poll(async () => Boolean((await state(request, h)).summary), { timeout: 20_000 }).toBe(true);
}

test("a homework is summarized from its page, with its solution found by name", async ({ page, request, state: s }) => {
  const h = s.homework;
  await page.goto(`/c/${h.courseId}`);
  await expect(page.getByText("solution: HW3 sol")).toBeVisible();
  await page.getByText("HW3", { exact: true }).click();
  await expect(page.getByText("Answers will come from this file.")).toBeVisible();
  await page.getByRole("button", { name: "Summarize" }).click();
  await expect(page.getByRole("heading", { name: "Practising gradient descent" })).toBeVisible({ timeout: 20_000 });
  const { summary, stale } = await state(request, h);
  expect(summary!.exercises.map((e) => e.layout)).toEqual(["cards", "staircase", "proof", "blueprint", "sheet", "lab", "argument", "spec", "staircase"]);
  expect(summary!.solutionId).toBe(h.solutionId);
  expect(summary!.exercises[0].slides.length).toBe(1);
  expect(stale).toBe(false);
});

test("cards flip, recall hides answers, and Space doesn't leave the page", async ({ page, request, state: s }) => {
  await summarized(request, s.homework);
  await page.goto(url(s.homework));
  const cards = page.locator("#ex1");
  await cards.getByRole("button", { name: "Flip to the answer" }).first().click();
  await expect(cards.getByText("Step against the gradient.")).toBeVisible();

  const steps = page.locator("#ex2");
  await expect(steps.getByText("Step against the gradient.")).toHaveCount(3);
  await page.getByRole("button", { name: "Recall" }).click();
  await expect(cards.getByText("Step against the gradient.")).toHaveCount(0);
  await expect(steps.getByText("Step against the gradient.")).toHaveCount(0);
  await expect(page.getByLabel("Right answer")).toHaveCount(0);
  await steps.getByRole("button", { name: "Show answer" }).first().click();
  await expect(steps.getByText("Step against the gradient.")).toHaveCount(1);

  await page.locator("body").press("Space");
  await page.locator("body").press("ArrowRight");
  await expect(page).toHaveURL(new RegExp(`${s.homework.docId}$`));
});

test("an exercise can be shown another way, and the choice is kept", async ({ page, request, state: s }) => {
  await summarized(request, s.homework);
  await page.goto(url(s.homework));
  const showAs = page.getByRole("button", { name: "Show 2 as" });
  // Menus close when the page scrolls, so scroll there first.
  await showAs.evaluate((n) => n.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(200);
  await showAs.click();
  await expect(page.getByRole("button", { name: "Proof chain", exact: true })).toHaveCount(0); // it has no proof to show
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await expect(page.locator("#ex2").getByRole("button", { name: "Flip to the answer" })).toHaveCount(3);
  await page.reload();
  await expect(page.locator("#ex2").getByRole("button", { name: "Flip to the answer" })).toHaveCount(3);
});

test("the peek shows a crop of the original, and leads to the file", async ({ page, request, state: s }) => {
  await summarized(request, s.homework);
  await page.goto(url(s.homework));
  await page.locator("#ex1").getByRole("button", { name: "Show the original of 1 a" }).click();
  const img = page.getByAltText("Page 1 of the original");
  await expect(img).toBeVisible();
  const crop = await img.locator("xpath=../..").boundingBox();
  const full = await img.boundingBox();
  expect(crop!.height).toBeLessThan(full!.height / 3);
  await page.getByRole("button", { name: "Open the whole file here" }).click();
  await expect(page).toHaveURL(/p=1/);
  await page.getByRole("button", { name: "Summary" }).click();
  await expect(page.getByRole("heading", { name: "Practising gradient descent" })).toBeVisible();
});

test("every kind of block is drawn, and an unknown one is left out", async ({ page, request, state: s }) => {
  await summarized(request, s.homework);
  await page.goto(url(s.homework));
  const ex = page.locator("#ex9");
  const { summary } = await state(request, s.homework);
  const types = summary!.exercises[8].parts.flatMap((p) => p.blocks ?? []).map((b) => b.type);
  expect(types.length).toBeGreaterThanOrEqual(8);
  for (const t of types) await expect(ex.locator(`[data-block=${t}]`)).toBeVisible();
  await expect(page.locator("[data-block=hologram]")).toHaveCount(0);

  // The formulas and their stylesheet come from the same KaTeX: an exponent is smaller than its base.
  const [base, exponent] = await ex.locator("[data-block=calculation] .katex-html").filter({ hasText: "12000" }).evaluate((n) => {
    const size = (e: Element) => parseFloat(getComputedStyle(e).fontSize);
    return [size(n), size(n.querySelector(".msupsub .mord")!)];
  });
  expect(exponent).toBeLessThan(base * 0.8);

  const lines = ex.locator("[data-block=derivation]");
  await lines.getByRole("button", { name: "Cover the steps" }).click();
  await expect(lines.getByRole("listitem")).toHaveCount(1);
  await lines.getByRole("button", { name: "Next line" }).press("Enter");
  await expect(lines.getByRole("listitem")).toHaveCount(2);

  const trace = ex.locator("[data-block=trace]");
  await trace.getByRole("button", { name: "Next step" }).press("Enter");
  await expect(trace.getByText("2 / 3")).toBeVisible();

  const tree = ex.locator("[data-block=tree]");
  await expect(tree.getByText("eta", { exact: true })).toBeVisible();
  await tree.getByRole("button", { name: "Fold this branch" }).first().click();
  await expect(tree.getByText("eta", { exact: true })).toHaveCount(0);
});

test("search finds an exercise and opens it", async ({ page, request, state: s }) => {
  await summarized(request, s.homework);
  await page.goto(`/c/${s.homework.courseId}/study?tab=search`);
  await page.getByPlaceholder(/^Search slides/).fill("convergence on a parabola");
  await page.getByRole("link", { name: /Homework.*Convergence on a parabola/ }).first().click();
  await expect(page).toHaveURL(/ex=ex3/);
  await expect(page.locator("#ex3")).toBeInViewport();
});

test("changing the solution offers a new summary", async ({ page, request, state: s }) => {
  await summarized(request, s.homework);
  await page.goto(url(s.homework));
  await page.getByLabel("Solution").selectOption("");
  await expect(page.getByText("This was written with a solution you've since removed.")).toBeVisible();
  await page.getByLabel("Solution").selectOption(s.homework.solutionId);
  await expect(page.getByText("since removed")).toHaveCount(0);
});

for (const key of ["homework", "homeworkHebrew"] as const) {
  for (const size of ["landscape", "splitView"] as const) {
    test(`every layout fits: ${key}, ${size}`, async ({ page, request, state: s }) => {
      await summarized(request, s[key]);
      await page.setViewportSize(IPAD[size]);
      await page.goto(url(s[key]));
      const sections = page.locator("section[id^=ex]");
      await expect(sections).toHaveCount(9);
      for (const el of await sections.all()) {
        await expect(el).toHaveAttribute("dir", key === "homework" ? "ltr" : "rtl");
        expect(await el.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      if (process.env.LSH_SHOTS) {
        // The page scrolls inside itself: make the window tall enough to hold all of it.
        await page.setViewportSize({ width: IPAD[size].width, height: 9000 });
        await page.screenshot({ path: `${process.env.LSH_SHOTS}/${key}-${size}.png` });
      }
    });
  }
}

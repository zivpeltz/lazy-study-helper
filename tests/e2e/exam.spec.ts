import { test, expect, IPAD } from "./fixture.ts";
import type { APIRequestContext, Page } from "@playwright/test";
import type { ExamState } from "../../shared/types.ts";

test.describe.configure({ mode: "default" });

type Ex = { courseId: string; docId: string; solutionId: string };
const url = (e: Ex) => `/c/${e.courseId}/d/${e.docId}`;
const api = (e: Ex) => `/api/courses/${e.courseId}/docs/${e.docId}/exam`;
const state = async (request: APIRequestContext, e: Ex) => (await (await request.get(api(e))).json()) as ExamState;
async function prepared(request: APIRequestContext, e: Ex) {
  if (!(await state(request, e)).paper) await request.post(api(e));
  await expect.poll(async () => Boolean((await state(request, e)).paper), { timeout: 20_000 }).toBe(true);
}
/** Goes on, and waits until that question is on screen: the old one stays a moment on a slow machine. */
async function next(page: Page, question: string) {
  await page.getByRole("button", { name: "Next question" }).click();
  await expect(page.getByRole("heading", { name: question, exact: true })).toBeVisible();
}
/** Nothing on screen, or read out, says what the question is about. */
async function noSpoilers(page: Page) {
  const all = await page.locator("body").evaluate((b) => (b as HTMLElement).innerText + [...b.querySelectorAll("[aria-label],[title],[alt]")].map((n) => ["aria-label", "title", "alt"].map((a) => n.getAttribute(a)).join(" ")).join(" "));
  for (const secret of ["Gradient descent", "What would make you stop", "Write down the update rule", "The gradient is zero at a minimum", "The steps shrink as the gradient does", "Mentions the gradient", "Lecture 3"]) expect(all).not.toContain(secret);
}

test("an exam is prepared from the exams tab, and practised without spoilers", async ({ page, request, state: s }) => {
  const e = s.exams.flow;
  await page.goto(`/c/${e.courseId}/study?tab=exams`);
  await expect(page.getByText("Exam 2024", { exact: true })).toBeVisible();
  await expect(page.getByText("Exam 2024 solution")).toHaveCount(0);
  await noSpoilers(page);
  await page.getByRole("button", { name: "Practise" }).click();
  await page.getByRole("button", { name: "Get it ready" }).click();
  await expect(page.getByRole("heading", { name: "Take your time" })).toBeVisible({ timeout: 20_000 });
  await noSpoilers(page);

  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByText("Why do the steps get smaller?")).toBeVisible();
  await noSpoilers(page);
  await page.getByLabel("Your answer").fill("Because the slope gets flatter.");
  await page.getByRole("button", { name: "Next question" }).click();
  await expect(page.getByText("What is", { exact: false }).first()).toBeVisible();

  // Left mid-question: the answer was kept.
  await expect.poll(async () => (await state(request, e)).attempt?.answers["q1-1"]?.text).toBe("Because the slope gets flatter.");
  await page.goto(url(e));
  await expect(page.getByRole("button", { name: "Question 1 a, started" })).toBeVisible();
  await page.getByRole("button", { name: "Carry on" }).click();
  await expect(page.getByLabel("Your answer")).toHaveValue("Because the slope gets flatter.");

  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByText("The steps shrink as the gradient does.")).toBeVisible();
  await page.getByText("Mentions the gradient").click();
  await expect(page.getByRole("status")).toContainText("3 of 5");
  if (process.env.LSH_SHOTS) await page.screenshot({ path: `${process.env.LSH_SHOTS}/exam-review.png` });
  await page.getByRole("button", { name: "Have the AI mark it" }).click();
  await expect(page.getByRole("status")).toContainText("the AI's estimate");
  await page.getByRole("button", { name: "Mine was right" }).click();
  await expect(page.getByRole("status")).toContainText("5 of 5");
});

test("help opens a rung at a time, on the second tap", async ({ page, request, state: s }) => {
  const e = s.exams.help;
  await prepared(request, e);
  await page.goto(`${url(e)}?q=q1-1`);
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await noSpoilers(page);
  const nudge = page.getByRole("button", { name: /^A nudge/ });
  await nudge.click();
  await expect(page.getByText("What would make you stop?")).toHaveCount(0);
  await nudge.click();
  await expect(page.getByText("What would make you stop?")).toBeVisible();
  await expect(page.getByText("The gradient is zero at a minimum.")).toHaveCount(0);

  if (process.env.LSH_SHOTS) await page.screenshot({ path: `${process.env.LSH_SHOTS}/exam-help.png` });

  await page.getByLabel("Your answer").fill("Still thinking");
  const material = page.getByRole("button", { name: /^The material/ });
  await material.click();
  await material.click();
  await expect(page.getByRole("complementary", { name: "Course material" }).getByRole("link", { name: "Open the lecture here" }).first()).toBeVisible();
  await expect(page.getByLabel("Your answer")).toHaveValue("Still thinking");
  await expect.poll(async () => (await state(request, e)).attempt?.answers["q1-1"]?.opened).toEqual(["nudge", "material"]);

  await page.goto(url(e));
  await page.getByRole("button", { name: "No help" }).click();
  await page.getByRole("button", { name: "Question 1 b, not started" }).click();
  await expect(page.getByLabel("Your answer")).toBeVisible();
  await expect(page.getByRole("button", { name: "Help", exact: true })).toHaveCount(0);
});

test("choices, numbers and orderings mark themselves; results lead to another go", async ({ page, request, state: s }) => {
  const e = s.exams.results;
  await prepared(request, e);
  await page.goto(`${url(e)}?q=q1-2`);
  await page.getByLabel("Your answer").fill("4/5");
  // Pressed before the text had time to save itself.
  await page.getByRole("button", { name: /Check my answer|Show the answer/ }).click();
  await expect(page.getByRole("status")).toContainText("5 of 5");
  await next(page, "2");
  await page.getByRole("radio").first().check();
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByRole("status")).toContainText("0 of 5");
  await next(page, "3");

  // Sort the steps by moving each to its place.
  const steps = ["Take a batch", "Compute the gradient", "Update the weights"];
  const list = page.getByRole("list", { name: "Your answer" });
  for (const [to, step] of steps.entries()) {
    for (;;) {
      const now = (await list.getByRole("listitem").allInnerTexts()).findIndex((t) => t.includes(step));
      if (now <= to) break;
      await page.getByRole("button", { name: `Move step ${now + 1} up` }).click();
      await expect(list.getByRole("listitem").nth(now - 1)).toContainText(step);
    }
  }
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByRole("status")).toContainText("5 of 5");

  await next(page, "4");
  await page.getByLabel("Your answer").fill("$w = 3$");
  await page.getByRole("button", { name: "Done, check later" }).click();
  await expect(page.getByRole("heading", { name: "5", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Not now" }).click(); // the last question: back to the board
  await expect(page.getByRole("button", { name: "Question 5, for later" })).toBeVisible();
  await page.getByRole("button", { name: "See how it went" }).click();
  await expect(page.getByText("10 of 15", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^5\s*not answered/ })).toBeVisible();
  await page.getByRole("button", { name: "Have the AI mark 1 answer" }).click();
  await expect(page.getByText("14 of 20", { exact: true }).first()).toBeVisible();
  if (process.env.LSH_SHOTS) await page.screenshot({ path: `${process.env.LSH_SHOTS}/exam-results.png` });
  await page.getByRole("button", { name: "Another go at 2 questions" }).click();
  await expect(page.getByRole("heading", { name: "Another go" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Question / })).toHaveCount(2);
});

test("the original of an exam and its solution lead back to practising", async ({ page, request, state: s }) => {
  const e = s.exams.layout;
  await prepared(request, e);
  await page.goto(`/c/${e.courseId}/d/${e.solutionId}`);
  await page.getByRole("button", { name: "Its exam" }).click();
  await expect(page.getByRole("heading", { name: "Take your time" })).toBeVisible();
  await page.getByRole("button", { name: "Original" }).click();
  await expect(page).toHaveURL(/p=1/);
  await page.getByRole("button", { name: "Practise" }).click();
  await expect(page.getByRole("heading", { name: "Take your time" })).toBeVisible();
});

for (const key of ["layout", "hebrew"] as const) {
  for (const size of ["landscape", "splitView"] as const) {
    test(`exam pages fit: ${key}, ${size}`, async ({ page, request, state: s }) => {
      const e = s.exams[key];
      await prepared(request, e);
      await page.setViewportSize(IPAD[size]);
      for (const [name, at] of [["board", ""], ["text", "?q=q1-1"], ["number", "?q=q1-2"], ["choice", "?q=q2-1"], ["order", "?q=q3-1"], ["math", "?q=q4-1"], ["results", "?view=results"]]) {
        await page.goto(url(e) + at);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        const wide = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(await wide(), name).toBeLessThanOrEqual(0);
        if (process.env.LSH_SHOTS) await page.screenshot({ path: `${process.env.LSH_SHOTS}/exam-${key}-${size}-${name}.png` });
        if (name === "math") {
          await page.getByRole("button", { name: "Show the answer" }).click();
          await page.getByRole("button", { name: "See the material" }).click();
          await expect(page.locator("[data-block=derivation]")).toBeVisible();
          expect(await wide(), "material").toBeLessThanOrEqual(0);
          if (process.env.LSH_SHOTS) {
            await page.waitForTimeout(500);
            await page.screenshot({ path: `${process.env.LSH_SHOTS}/exam-${key}-${size}-material.png` });
          }
        }
      }
    });
  }
}

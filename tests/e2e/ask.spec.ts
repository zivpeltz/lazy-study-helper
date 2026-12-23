import fs from "node:fs";
import { E2E_DATA } from "../../playwright.config.ts";
import { test, expect } from "./fixture.ts";

test.describe.configure({ mode: "serial" });

test("Ask is one conversation for the lecture, and each question remembers its slide", async ({ page, request, state }) => {
  const api = `/api/courses/${state.courseId}/docs/${state.docId}/chat`;
  await request.delete(api);

  await page.goto(`/c/${state.courseId}/d/${state.docId}?p=3`);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByText("Ask about this lecture")).toBeVisible();
  await expect(page.getByText("Slide 3 goes with your question")).toBeVisible();

  await page.getByPlaceholder("Ask about slide 3 or the whole lecture…").fill("What does this slide say?");
  await page.keyboard.press("Enter");
  await expect(page.getByText("hilly landscape")).toBeVisible(); // the fake AI's answer
  await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0); // finished streaming

  // On another slide the conversation stays, and the next question goes with that slide.
  await page.locator("textarea").blur(); // arrow keys typed in the question box stay there
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/p=4/);
  await expect(page.getByText("What does this slide say?")).toBeVisible();
  await page.getByPlaceholder("Ask about slide 4 or the whole lecture…").fill("And how does this one follow?");
  await page.keyboard.press("Enter");
  await expect(page.getByText("hilly landscape")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);

  const chat = (await (await request.get(api)).json()) as { messages: { role: string; page?: number }[] };
  expect(chat.messages.filter((m) => m.role === "user").map((m) => m.page)).toEqual([3, 4]);

  // A question's slide chip goes back to the slide it was asked from.
  await page.getByRole("button", { name: "Asked on slide 3" }).click();
  await expect(page).toHaveURL(/p=3/);
});

test("older per-slide chats are merged into the lecture's conversation", async ({ request, state }) => {
  const api = `/api/courses/${state.courseId}/docs/${state.docId}/chat`;
  await request.delete(api);
  const dir = `${E2E_DATA}/courses/${state.courseId}/ai/${state.docId}`;
  const old = (page: number, at: string, q: string) =>
    fs.writeFileSync(
      `${dir}/chat-${page}.json`,
      JSON.stringify({ costUsd: 0.01, messages: [{ role: "user", content: q, at }, { role: "assistant", content: `answer to ${q}`, at }] }),
    );
  old(5, "2026-01-02T10:00:00.000Z", "second");
  old(2, "2026-01-01T10:00:00.000Z", "first");

  const chat = (await (await request.get(api)).json()) as { messages: { role: string; content: string; page?: number }[]; costUsd: number };
  expect(chat.messages.map((m) => [m.role, m.content, m.page])).toEqual([
    ["user", "first", 2],
    ["assistant", "answer to first", undefined],
    ["user", "second", 5],
    ["assistant", "answer to second", undefined],
  ]);
  expect(chat.costUsd).toBeCloseTo(0.02);
  expect(fs.readdirSync(dir).filter((f) => f.startsWith("chat-"))).toEqual([]);
});

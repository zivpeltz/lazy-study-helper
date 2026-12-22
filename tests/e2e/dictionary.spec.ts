import { test, expect } from "./fixture.ts";

test("terms in another language are counted and translated, keeping their old names", async ({ page, request, state }) => {
  const api = `/api/courses/${state.dictionaryCourseId}/glossary`;
  const g = await (await request.get(api)).json();
  expect(g.entries.length).toBeGreaterThan(0);
  expect(g.language).toBeNull(); // the sample course is English, and so are its terms
  const entry = g.entries[0];

  // Turn one entry Hebrew, as an older explanation might have left it.
  const hebrew = "ירידה במורד הגרדיאנט";
  await request.patch(`${api}/${entry.id}`, { data: { term: hebrew, definition: "שיטה למציאת מינימום של פונקציה על ידי צעדים בכיוון ההפוך לגרדיאנט." } });

  await page.goto(`/c/${state.dictionaryCourseId}/glossary`);
  await expect(page.getByText("1 term isn't in English")).toBeVisible();
  await page.getByRole("button", { name: "Translate 1 term" }).click();
  await expect(page.getByText("1 term isn't in English")).toHaveCount(0);

  const after = (await (await request.get(api)).json()) as { entries: { id: string; term: string; aliases: string[] }[]; language: unknown };
  expect(after.language).toBeNull();
  const renamed = after.entries.find((e) => e.id === entry.id)!;
  expect(renamed.term).toContain("English"); // the fake model's translation
  expect(renamed.aliases).toContain(hebrew);
  expect(after.entries.length).toBe(g.entries.length);
});

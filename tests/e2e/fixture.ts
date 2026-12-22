import fs from "node:fs";
import { test as base, type Page } from "@playwright/test";
import { STATE_FILE, type E2EState } from "./global-setup.ts";

/** The iPad sizes the layout must work at (CSS pixels). */
export const IPAD = {
  landscape: { width: 1180, height: 820 },
  portrait: { width: 820, height: 1180 },
  splitView: { width: 590, height: 820 },
} as const;
export type IpadSize = keyof typeof IPAD;

export const test = base.extend<{ state: E2EState }>({
  // eslint-disable-next-line no-empty-pattern
  state: async ({}, use) => use(JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as E2EState),
});
export { expect } from "@playwright/test";

/** Opens the reader on the explained slide, with the slide and its pointers drawn. */
export async function openReader(page: Page, state: E2EState) {
  await page.goto(state.readerUrl);
  await page.locator(".ptr-badge").first().waitFor();
  // The dictionary loads after the explanation and re-renders it with term links.
  await page.waitForLoadState("networkidle");
}

/** The drawn slide's width in CSS pixels. */
export async function slideWidth(page: Page) {
  const box = await page.locator('img[alt^="Slide "]').first().boundingBox();
  return box?.width ?? 0;
}

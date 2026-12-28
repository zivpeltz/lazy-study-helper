// The web app's data layer: images are released, and screens never call the server themselves.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { holdImage } from "../../web/src/lib/data/hold.ts";
import type { LoadedImage } from "../../web/src/lib/data/types.ts";

function setup() {
  const log: string[] = [];
  let resolve!: (i: LoadedImage) => void;
  let reject!: (e: Error) => void;
  const loading = new Promise<LoadedImage>((res, rej) => ((resolve = res), (reject = rej)));
  const letGo = holdImage(() => loading, (url) => log.push(`ready ${url}`), () => log.push("error"));
  const image = { url: "blob:1", release: () => log.push("released") };
  return { log, letGo, arrive: async () => (resolve(image), await loading), fail: async () => (reject(new Error("no")), await loading.catch(() => {})) };
}

test("an image is released once, when it is let go", async () => {
  const s = setup();
  await s.arrive();
  assert.deepEqual(s.log, ["ready blob:1"]);
  s.letGo();
  s.letGo();
  assert.deepEqual(s.log, ["ready blob:1", "released"]);
});

test("an image that arrives after it was let go is released and never shown", async () => {
  const s = setup();
  s.letGo();
  await s.arrive();
  assert.deepEqual(s.log, ["released"]);
});

test("a failure is reported, unless the image was let go", async () => {
  const shown = setup();
  await shown.fail();
  await new Promise(setImmediate);
  assert.deepEqual(shown.log, ["error"]);
  const gone = setup();
  gone.letGo();
  await gone.fail();
  await new Promise(setImmediate);
  assert.deepEqual(gone.log, []);
});

test("only web/src/lib/data/ talks to the server", () => {
  const src = path.resolve(import.meta.dirname, "../../web/src");
  const files = (fs.readdirSync(src, { recursive: true }) as string[]).map((f) => f.split(path.sep).join("/"));
  const code = files.filter((f) => /\.tsx?$/.test(f) && !f.startsWith("lib/data/"));
  assert.ok(code.length > 20);
  const bad = code.filter((f) => /["'`]\/api\b|\bfetch\(/.test(fs.readFileSync(path.join(src, f), "utf8")));
  assert.deepEqual(bad, []);
});

test("shared code doesn't depend on the server, the web app or Node", () => {
  const dir = path.resolve(import.meta.dirname, "../../shared");
  for (const f of fs.readdirSync(dir, { recursive: true }) as string[]) {
    if (!f.endsWith(".ts")) continue;
    assert.doesNotMatch(fs.readFileSync(path.join(dir, f), "utf8"), /from "(node:|[./]*(server|web)\/)/, f);
  }
});

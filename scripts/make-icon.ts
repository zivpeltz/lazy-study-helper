// Draws the app icon (build/icon.png, 1024×1024): the same gradient "z" tile as the in-app logo.
// electron-builder turns it into .icns / .ico. Run with: npx tsx scripts/make-icon.ts
import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";

const SIZE = 1024;
const TILE = 824; // macOS-style margin around the tile
const font = path.resolve("node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2");
const family = fs.existsSync(font) && GlobalFonts.registerFromPath(font, "Fraunces") ? "Fraunces" : "serif";

const c = createCanvas(SIZE, SIZE);
const g = c.getContext("2d");
const x = (SIZE - TILE) / 2;

// Soft shadow, then the rounded tile.
g.save();
g.shadowColor = "rgba(20, 20, 60, 0.35)";
g.shadowBlur = 40;
g.shadowOffsetY = 14;
g.beginPath();
g.roundRect(x, x, TILE, TILE, 185);
const grad = g.createLinearGradient(x, x, x + TILE, x + TILE);
grad.addColorStop(0, "#4f7cf0"); // ≈ oklch(0.6 0.17 262)
grad.addColorStop(1, "#b25bc9"); // ≈ oklch(0.62 0.16 320)
g.fillStyle = grad;
g.fill();
g.restore();

g.fillStyle = "#ffffff";
g.textAlign = "center";
g.textBaseline = "middle";
g.font = `700 560px ${family}`;
g.fillText("z", SIZE / 2, SIZE / 2 - 40);

fs.mkdirSync("build", { recursive: true });
fs.writeFileSync("build/icon.png", c.toBuffer("image/png"));
console.log(`build/icon.png (${family})`);

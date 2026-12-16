// Renders the app icon (build/icon.png, 1024×1024) from the logo, web/public/logo.svg,
// with a macOS-style margin and soft shadow. electron-builder turns it into .icns / .ico.
// Run with: npm run icon
import fs from "node:fs";
import { createCanvas, loadImage } from "@napi-rs/canvas";

const SIZE = 1024;
const TILE = 824; // macOS-style margin around the tile

const svg = fs.readFileSync("web/public/logo.svg", "utf8").replace("<svg ", `<svg width="${TILE}" height="${TILE}" `);
const logo = await loadImage(Buffer.from(svg));

const c = createCanvas(SIZE, SIZE);
const g = c.getContext("2d");
const x = (SIZE - TILE) / 2;
g.shadowColor = "rgba(30, 20, 80, 0.35)";
g.shadowBlur = 40;
g.shadowOffsetY = 14;
g.drawImage(logo, x, x, TILE, TILE);

fs.mkdirSync("build/icons", { recursive: true });
fs.writeFileSync("build/icon.png", c.toBuffer("image/png"));
console.log("build/icon.png");

// Linux icon themes look up fixed sizes (hicolor has no 1024×1024), so ship the usual ones.
for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
  const small = createCanvas(size, size);
  const sg = small.getContext("2d");
  sg.imageSmoothingQuality = "high";
  sg.drawImage(c, 0, 0, size, size);
  fs.writeFileSync(`build/icons/${size}x${size}.png`, small.toBuffer("image/png"));
}
console.log("build/icons/*.png");

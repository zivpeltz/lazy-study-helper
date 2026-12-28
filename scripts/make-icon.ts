// Renders the app icon (build/icon.png, 1024×1024) from the logo, web/public/logo.svg (the mascot,
// which brings its own margin and ground shadow). electron-builder turns it into .icns / .ico.
// Run with: npm run icon
import fs from "node:fs";
import { createCanvas, loadImage } from "@napi-rs/canvas";

/** Draws the SVG at exactly this size, which is sharper than shrinking a big picture of it. */
async function render(svgFile: string, size: number, out: string) {
  const svg = fs.readFileSync(svgFile, "utf8").replace("<svg ", `<svg width="${size}" height="${size}" `);
  const c = createCanvas(size, size);
  c.getContext("2d").drawImage(await loadImage(Buffer.from(svg)), 0, 0, size, size);
  fs.writeFileSync(out, c.toBuffer("image/png"));
}

const LOGO = "web/public/logo.svg";
// The logo's detail turns to mush at 32 px and less, so those sizes have a simpler drawing.
const SMALL = "build/icon-small.svg";

await render(LOGO, 1024, "build/icon.png");
console.log("build/icon.png");

// Linux icon themes look up fixed sizes (hicolor has no 1024×1024), so ship the usual ones.
fs.mkdirSync("build/icons", { recursive: true });
for (const size of [16, 24, 32, 48, 64, 96, 128, 256, 512]) {
  await render(size <= 32 ? SMALL : LOGO, size, `build/icons/${size}x${size}.png`);
}
console.log("build/icons/*.png");

// Writes light WebP copies of public/images.img/*.png|jpg to
// public/images.img/opt/<file name>.webp, e.g. a.png -> opt/a.png.webp (max 1000 px wide). The storefront loads
// these first and falls back to the original file if a copy is missing.
// Usage: node scripts/optimize-images.js [path-to-ffmpeg]
// Run again after adding new images to images.img.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ffmpeg = process.argv[2] || "ffmpeg";
const srcDir = path.join(__dirname, "..", "public", "images.img");
const outDir = path.join(srcDir, "opt");
fs.mkdirSync(outDir, { recursive: true });

let written = 0;
for (const name of fs.readdirSync(srcDir)) {
  if (!/\.(png|jpe?g)$/i.test(name)) continue;
  const src = path.join(srcDir, name);
  const out = path.join(outDir, `${name}.webp`);
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs) continue;
  execFileSync(ffmpeg, ["-v", "error", "-y", "-i", src,
    "-vf", "scale='min(1000,iw)':-2", "-c:v", "libwebp", "-quality", "80", out]);
  const before = fs.statSync(src).size;
  const after = fs.statSync(out).size;
  console.log(`${name}: ${Math.round(before / 1024)} KB -> ${Math.round(after / 1024)} KB`);
  written += 1;
}
console.log(`optimize-images: ${written} written`);

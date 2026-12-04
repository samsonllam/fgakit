// Record and assemble the README walkthrough GIF from the frames the browser suite writes in Chromium.
//   npm run build && npm run demo:gif                 (writes docs/assets/mini-drive.gif)
//   node scripts/demo-gif.mjs --frames <dir> <out>    (encode frames recorded earlier)
// Needs OpenFGA running, like the browser suite.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import gifenc from "gifenc";
import { PNG } from "pngjs";

const { GIFEncoder, quantize, applyPalette } = gifenc;
const args = process.argv.slice(2);
const framesFlag = args.indexOf("--frames");
const recorded = framesFlag >= 0 ? args.splice(framesFlag, 2)[1] : undefined;
const out = args[0] ?? "docs/assets/mini-drive.gif";
const dir = recorded ?? mkdtempSync(join(tmpdir(), "fgakit-frames-"));
if (!recorded) {
  execFileSync(process.platform === "win32" ? "npx.cmd" : "npx",
    ["playwright", "test", "--project=chromium", "-g", "Alice shares a folder"],
    { stdio: "inherit", env: { ...process.env, FGAKIT_DEMO_FRAMES: dir } });
}
const files = readdirSync(dir).filter((name) => name.endsWith(".png")).sort();
assert.ok(files.length > 1, `No frames in ${dir}`);
const frames = files.map((name) => PNG.sync.read(readFileSync(join(dir, name))));
const { width, height } = frames[0];
for (const [index, frame] of frames.entries()) {
  assert.equal(`${frame.width}x${frame.height}`, `${width}x${height}`, `${files[index]} has a different size`);
}

// Each frame gets its own palette for fidelity. Index 255 means "keep the pixel already on screen", used only
// where this frame's quantized color equals what is displayed, so no earlier frame can show through.
const transparent = 255;
const gif = GIFEncoder();

/** Keep the most common exact colors (flat UI fills such as subtle grays), then quantize the rest. */
function paletteFor(data) {
  const counts = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const color = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  const common = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 48).map(([color]) => color);
  return {
    palette: [...common.map((color) => [color >> 16, (color >> 8) & 255, color & 255]), ...quantize(data, transparent - common.length)],
    exact: new Map(common.map((color, index) => [color, index])),
  };
}
const displayed = new Uint8Array(width * height * 3);
for (const [index, frame] of frames.entries()) {
  const delay = index === 0 ? 2600 : index === frames.length - 1 ? 3200 : 2400;
  const { palette, exact } = paletteFor(frame.data);
  const pixels = applyPalette(frame.data, palette);
  // applyPalette matches at RGB565 precision, which merges near-whites; map the exact common colors first.
  for (let pixel = 0, i = 0; pixel < pixels.length; pixel++, i += 4) {
    const match = exact.get((frame.data[i] << 16) | (frame.data[i + 1] << 8) | frame.data[i + 2]);
    if (match !== undefined) pixels[pixel] = match;
  }
  palette.push([0, 0, 0]);
  for (let pixel = 0; pixel < pixels.length; pixel++) {
    const [r, g, b] = palette[pixels[pixel]];
    const i = pixel * 3;
    if (index > 0 && displayed[i] === r && displayed[i + 1] === g && displayed[i + 2] === b) pixels[pixel] = transparent;
    else displayed.set([r, g, b], i);
  }
  gif.writeFrame(pixels, width, height, index > 0
    ? { palette, delay, transparent: true, transparentIndex: transparent, dispose: 1 }
    : { palette, delay });
}
gif.finish();
writeFileSync(out, gif.bytes());
console.log(`Wrote ${files.length} frames (${width}x${height}) to ${out}: ${Math.round(statSync(out).size / 1024)} KiB.`);
assert.ok(statSync(out).size < 800 * 1024, "Keep the README GIF well under 1 MB");
if (!recorded) rmSync(dir, { recursive: true, force: true });

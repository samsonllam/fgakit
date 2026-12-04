// Render the 1280x640 repository social preview from Mini Drive's share dialog.
//   npm run build && npm run demo:social        (writes docs/assets/social-preview.png)
// Needs OpenFGA running, like the browser suite. GitHub takes the image only through the repository settings.
import { spawn } from "node:child_process";
import { chromium } from "@playwright/test";

const out = process.argv[2] ?? "docs/assets/social-preview.png";
const origin = "http://127.0.0.1:3101";
const server = spawn(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "start", "--", "--port", "3101"], {
  env: { ...process.env, DEMO_ORIGIN: origin }, stdio: ["ignore", "ignore", "inherit"], detached: process.platform !== "win32",
});
const stop = () => {
  try {
    if (process.platform === "win32") server.kill();
    else process.kill(-server.pid);
  } catch {}
};

try {
  for (let attempt = 0; ; attempt++) {
    if (await fetch(origin).then((response) => response.ok, () => false)) break;
    if (attempt === 60 || server.exitCode !== null) throw new Error(`Mini Drive did not start at ${origin}. Run npm run build first.`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  const browser = await chromium.launch();
  try {
    const app = await browser.newPage({ viewport: { width: 1000, height: 820 }, deviceScaleFactor: 2 });
    await app.goto(origin);
    await app.getByRole("button", { name: "Alice", exact: true }).click();
    await app.getByRole("button", { name: "Share Marketing" }).click();
    const dialog = app.getByRole("dialog", { name: "Share Marketing" });
    const search = dialog.getByRole("combobox", { name: "Add people, groups or agents" });
    for (const [query, option] of [["Bob", "Bob"], ["Engineering", "Engineering Group · 1 member"], ["Brief", "Brief Assistant AI agent"]]) {
      await search.fill(query);
      await dialog.getByRole("option", { name: option }).click();
      await dialog.getByRole("button", { name: "Share", exact: true }).click();
      await dialog.getByText(/^Shared with/).waitFor();
    }
    await dialog.getByRole("combobox", { name: "Change Bob’s Viewer role" }).selectOption("editor");
    await dialog.getByText("Bob is now Editor.").waitFor();
    if (await dialog.getByText("Results may be incomplete.").count()) throw new Error("The access list is marked incomplete");
    await search.fill("a");
    await dialog.getByRole("option").first().waitFor();
    await app.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
    await app.mouse.move(0, 0);
    const shot = await dialog.screenshot({ animations: "disabled" });

    const page = await browser.newPage({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><html><head><style>
      * { box-sizing: border-box; margin: 0; }
      body { width: 1280px; height: 640px; overflow: hidden; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
        background: radial-gradient(1200px 600px at 85% 30%, #e7f3ec 0%, #f6f8f7 55%, #ffffff 100%); color: #0b1f17; }
      .wrap { display: grid; grid-template-columns: 560px 1fr; height: 100%; padding: 64px 0 0 72px; gap: 40px; }
      .mark { display: inline-flex; align-items: center; justify-content: center; width: 64px; height: 64px; border-radius: 16px;
        background: #0b6b48; color: #fff; font: 700 26px/1 ui-monospace, SFMono-Regular, Menlo, monospace; }
      h1 { font-size: 76px; letter-spacing: -0.04em; margin-top: 36px; }
      p.pitch { font-size: 34px; line-height: 1.22; letter-spacing: -0.015em; margin-top: 18px; color: #12382a; }
      ul { list-style: none; padding: 0; margin-top: 34px; display: grid; gap: 12px; font-size: 22px; color: #345046; }
      li::before { content: ""; display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: #0b6b48; margin-right: 14px; vertical-align: middle; }
      .shot { position: relative; }
      .shot img { position: absolute; left: 0; top: -8px; width: 600px; border-radius: 18px;
        box-shadow: 0 30px 80px rgb(11 31 23 / 0.22), 0 0 0 1px rgb(11 31 23 / 0.06); }
    </style></head><body><div class="wrap"><div>
      <span class="mark">fg</span>
      <h1>fgakit</h1>
      <p class="pitch">Google Docs-style sharing for React apps on OpenFGA or SpiceDB</p>
      <ul><li>Share dialog, access list and “why access”</li><li>shadcn components, light and dark</li><li>Every change authorized on your server</li></ul>
    </div><div class="shot"><img src="data:image/png;base64,${shot.toString("base64")}"></div></div></body></html>`);
    await page.screenshot({ path: out });
    console.log(`Wrote ${out}.`);
  } finally {
    await browser.close();
  }
} finally {
  stop();
}

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Verify a published release: GitHub release assets, the stable registry and the browser preview on GitHub
// Pages, and npm.
//   npm run verify:public -- samsonllam/fgakit [https://demo-host]
const [repo, host] = process.argv.slice(2);
assert.match(repo ?? "", /^[\w.-]+\/[\w.-]+$/, "Pass the public GitHub owner/repo");
const [owner, repoName] = repo.split("/");
const pages = new URL(`https://${owner.toLowerCase()}.github.io/${repoName}/`);
const origin = host ? new URL(host) : undefined;
if (origin) assert.equal(origin.protocol, "https:");
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const items = JSON.parse(readFileSync("registry.json", "utf8")).items;
const names = ["core", "server", "openfga", "react", "spicedb"];
const response = await fetch(`https://api.github.com/repos/${repo}/releases/tags/v${version}`);
assert.equal(response.status, 200, "GitHub release must be public");
const release = await response.json();
assert.equal(release.tag_name, `v${version}`);

async function asset(name) {
  const url = release.assets.find((entry) => entry.name === name)?.browser_download_url;
  assert.ok(url, `Missing release asset ${name}`);
  const response = await fetch(url);
  assert.ok(response.ok, `Cannot download release asset ${name}`);
  return response;
}

await Promise.all(items.map(async ({ name }) => {
  const registry = await (await asset(`${name}.json`)).json();
  assert.equal(registry.name, name);
  // The stable URL must serve exactly what the latest release attached.
  const stable = await fetch(new URL(`r/${name}.json`, pages), { cache: "no-store" });
  assert.equal(stable.status, 200, `Registry item ${name} must be on GitHub Pages`);
  assert.deepEqual(await stable.json(), registry, `GitHub Pages serves a different ${name} than release v${version}`);
  if (origin) {
    const registry = await fetch(new URL(`/r/${name}.json`, origin));
    assert.equal(registry.status, 200, `Registry item ${name} must be public`);
    assert.equal((await registry.json()).name, name);
  }
}));

// The browser preview must be the page at demo/, and its scripts must load from Pages.
const preview = await fetch(new URL("demo/", pages), { cache: "no-store" });
assert.equal(preview.status, 200, "The browser preview must be on GitHub Pages at demo/");
const page = await preview.text();
assert.match(page, /Browser preview\./, "GitHub Pages must serve the browser preview at demo/");
const scripts = [...page.matchAll(/<script[^>]* src="([^"]+)"/g)].map(([, src]) => new URL(src, preview.url));
assert.ok(scripts.length, "The browser preview must load its scripts");
await Promise.all(scripts.map(async (src) => {
  assert.equal((await fetch(src)).status, 200, `The browser preview cannot load ${src.pathname}`);
}));

await Promise.all(names.map(async (pkg) => {
  const response = await fetch(`https://registry.npmjs.org/@fgakit%2f${pkg}/${version}`);
  assert.ok(response.ok, `Cannot resolve @fgakit/${pkg}@${version}`);
  const { dist } = await response.json();
  const tarball = await asset(`fgakit-${pkg}-${version}.tgz`);
  const hash = createHash("sha512").update(Buffer.from(await tarball.arrayBuffer())).digest("base64");
  assert.equal(dist.integrity, `sha512-${hash}`, `Release artifact and npm tarball differ for ${pkg}`);
}));

const root = mkdtempSync(join(tmpdir(), "fgakit-public-"));
try {
  writeFileSync(join(root, "package.json"), '{"private":true,"type":"module"}');
  execFileSync("npm", ["install", "--registry=https://registry.npmjs.org", "--ignore-scripts", "--no-audit",
    ...names.map((pkg) => `@fgakit/${pkg}@${version}`)], { cwd: root, stdio: "inherit" });
  execFileSync(process.execPath, ["--input-type=module", "-e",
    `for (const name of ${JSON.stringify(names)}) await import("@fgakit/" + name);`],
  { cwd: root, stdio: "inherit" });
  console.log(`Public GitHub release, the registry on ${pages.href}r/, the browser preview on ${pages.href}demo/ ` +
    `and npm packages verified at v${version}.`);
} finally {
  rmSync(root, { recursive: true, force: true });
}

// Assemble the GitHub Pages site for a release: the built registry under r/, the browser preview of Mini Drive
// under demo/ (npm run build:preview), and a root page that points to the repository. Refuses to run unless
// the tag matches the version and the packages the registry installs are already on npm.
//   node scripts/build-pages.mjs v0.3.0 _site
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [tag, out] = process.argv.slice(2);
const { version, repository = "samsonllam/fgakit" } = JSON.parse(readFileSync("package.json", "utf8"));
assert.equal(tag, `v${version}`, "Deploy the registry from the tag that matches the root version");
assert.ok(out, "Pass an output directory");

const items = JSON.parse(readFileSync("public/r/registry.json", "utf8")).items.map(({ name }) => name);
const packages = new Set(items.flatMap((name) => JSON.parse(readFileSync(`public/r/${name}.json`, "utf8")).dependencies ?? [])
  .filter((spec) => spec.startsWith("@fgakit/")).map((spec) => spec.slice(0, spec.lastIndexOf("@"))));
// npm takes a minute or two to serve a version after it is published, and this runs right after the publish
// job. Wait up to five minutes before giving up.
const deadline = Date.now() + 5 * 60_000;
for (const name of packages) {
  const url = `https://registry.npmjs.org/${name.replaceAll("/", "%2f")}/${version}`;
  let found = (await fetch(url, { cache: "no-store" })).ok;
  while (!found && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 15_000));
    found = (await fetch(url, { cache: "no-store" })).ok;
  }
  assert.ok(found, `${name}@${version} must be on npm before the registry points to it`);
}

// The preview's asset URLs are fixed at build time by its basePath, so it must be built for this site's path.
const preview = "preview/out/index.html";
assert.ok(existsSync(preview), "Build the browser preview first: npm run build:preview");
const site = `/${repository.split("/")[1]}/demo/`;
assert.ok(readFileSync(preview, "utf8").includes(`${site}_next/`), `The browser preview must be built for ${site}`);

const repo = `https://github.com/${repository}`;
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync("public/r", join(out, "r"), { recursive: true });
cpSync("preview/out", join(out, "demo"), { recursive: true });
writeFileSync(join(out, ".nojekyll"), "");
writeFileSync(join(out, "index.html"), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>fgakit</title>
<meta http-equiv="refresh" content="0; url=${repo}">
<link rel="canonical" href="${repo}">
</head>
<body>
<p>fgakit ${version} lives on <a href="${repo}">GitHub</a>. This site serves its shadcn registry, for example
<code>npx shadcn@latest add https://samsonllam.github.io/fgakit/r/share-dialog.json</code>, and a
<a href="demo/">browser preview</a> of the Mini Drive demo.</p>
</body>
</html>
`);
console.log(`Assembled ${out} with ${items.length} registry items and the browser preview for ${tag}.`);

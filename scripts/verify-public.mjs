import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [repo, host] = process.argv.slice(2);
assert.match(repo ?? "", /^[\w.-]+\/[\w.-]+$/, "Pass the public GitHub owner/repo");
const origin = new URL(host);
assert.equal(origin.protocol, "https:");
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const root = mkdtempSync(join(tmpdir(), "fgakit-public-"));
try {
  const response = await fetch(`https://api.github.com/repos/${repo}/releases/tags/v${version}`);
  assert.equal(response.status, 200, "GitHub release must be public");
  const release = await response.json();
  assert.equal(release.tag_name, `v${version}`);
  for (const name of ["share-dialog", "access-list"]) {
    const registry = await fetch(new URL(`/r/${name}.json`, origin));
    assert.equal(registry.status, 200, `Registry item ${name} must be public`);
    assert.equal((await registry.json()).name, name);
  }
  writeFileSync(join(root, "package.json"), '{"private":true,"type":"module"}');
  execFileSync("npm", ["install", "--registry=https://registry.npmjs.org", "--ignore-scripts", "--no-audit",
    ...["core", "server", "openfga", "react"].map((pkg) => `@fgakit/${pkg}@${version}`)], { cwd: root, stdio: "inherit" });
  execFileSync(process.execPath, ["--input-type=module", "-e",
    'for (const name of ["core", "server", "openfga", "react"]) await import("@fgakit/" + name);'],
  { cwd: root, stdio: "inherit" });
  console.log(`Public GitHub release, registry and npm packages verified at v${version}.`);
} finally {
  rmSync(root, { recursive: true, force: true });
}

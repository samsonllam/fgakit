import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
assert.equal(process.argv[2], `v${version}`);
assert.match(version, /^\d+\.\d+\.\d+$/);
const packages = ["core", "server", "openfga", "react", "spicedb"];
const registry = "--registry=https://registry.npmjs.org";
const work = mkdtempSync(join(tmpdir(), "fgakit-publish-"));

try {
  for (const pkg of packages) {
    const name = `@fgakit/${pkg}`;
    const spec = `${name}@${version}`;
    if (pkg === "spicedb" && version === "0.2.0") {
      console.log(`First publication of ${spec} requires a maintainer bootstrap after core goes live.`);
      continue;
    }
    const [pack] = JSON.parse(execFileSync("npm", ["pack", "-w", name, "--pack-destination", work, "--json"], { encoding: "utf8" }));
    const check = spawnSync("npm", ["view", spec, "dist.integrity", "--json", registry], { encoding: "utf8" });
    if (check.status === 0) {
      assert.equal(JSON.parse(check.stdout), pack.integrity, `Existing version ${spec} differs from the verified tarball`);
      console.log(`${spec} was already published with matching content.`);
      continue;
    }
    if (check.error || JSON.parse(check.stdout || "{}").error?.code !== "E404") {
      throw new Error(`Unable to verify npm state for ${spec}: ${check.error ?? check.stderr}`);
    }
    execFileSync("npm", ["publish", join(work, pack.filename), "--access", "public", "--provenance", registry], { stdio: "inherit" });
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

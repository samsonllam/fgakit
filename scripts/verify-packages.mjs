import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = process.cwd();
const packages = ["core", "server", "openfga", "react", "spicedb"];
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const run = (args, cwd = root) => execFileSync(npm, args, {
  cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"],
});
const source = (file) => JSON.parse(readFileSync(file, "utf8"));
const version = source("package.json").version;
const tag = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
const example = process.argv.includes("--example");
if (tag) assert.equal(tag, `v${version}`, "Tag must match the root version");

const work = mkdtempSync(join(tmpdir(), "fgakit-packages-"));
try {
  writeFileSync(join(work, "package.json"), JSON.stringify({ private: true, type: "module" }));
  const archives = packages.map((pkg) => {
    const manifest = source(`packages/${pkg}/package.json`);
    assert.equal(manifest.name, `@fgakit/${pkg}`);
    assert.equal(manifest.version, version);
    for (const [dependency, requested] of Object.entries(manifest.dependencies ?? {})) {
      if (dependency.startsWith("@fgakit/")) assert.equal(requested, version);
    }
    for (const [dependency, requested] of Object.entries(manifest.peerDependencies ?? {})) {
      if (dependency.startsWith("@fgakit/")) assert.equal(requested, `^${version}`);
    }
    const [archive] = JSON.parse(run(["pack", "-w", manifest.name, "--pack-destination", work, "--json"]));
    const files = archive.files.map(({ path }) => path);
    for (const file of ["LICENSE", "README.md", "package.json", "dist/index.js", "dist/index.d.ts"]) {
      assert.ok(files.includes(file), `${archive.name} does not ship ${file}`);
    }
    assert.ok(!files.some((file) => file.startsWith("src/") || file.startsWith("test/")));
    return join(work, archive.filename);
  });
  const react = process.env.FGAKIT_EXAMPLE_REACT ?? "19.3.1";
  run(["install", "--ignore-scripts", "--no-audit", "--no-fund", ...archives, `react@${react}`, ...(example ? ["@openfga/sdk@0.9.8", `react-dom@${react}`] : [])], work);
  if (example) {
    const exampleManifest = source("examples/project-sharing/package.json");
    for (const [name, requested] of Object.entries(exampleManifest.dependencies)) {
      if (name.startsWith("@fgakit/")) assert.equal(requested, version);
    }
    for (const name of ["app.mjs", "smoke.mjs"]) copyFileSync(`examples/project-sharing/${name}`, join(work, name));
    execFileSync(process.execPath, ["smoke.mjs"], { cwd: work, stdio: "inherit" });
  }
  execFileSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { objectKey } from "@fgakit/core";
    import { createShareHandler } from "@fgakit/server";
    import { createOpenFgaAdapter } from "@fgakit/openfga";
    import { createShareClient } from "@fgakit/react";
    import { createSpiceDbAdapter } from "@fgakit/spicedb";
    assert.equal(objectKey({type:"doc",id:"brief"}), "doc:brief");
    for (const fn of [createShareHandler, createOpenFgaAdapter, createShareClient, createSpiceDbAdapter]) assert.equal(typeof fn, "function");
  `], { cwd: work, stdio: "inherit" });
  const registry = source("public/r/registry.json");
  for (const { name } of registry.items) {
    const item = source(`public/r/${name}.json`);
    for (const dependency of item.dependencies ?? []) {
      if (dependency.startsWith("@fgakit/")) assert.match(dependency, new RegExp(`^@fgakit/[a-z]+@\\^${version.replaceAll(".", "\\.")}$`),
        `${name} must install the matching @fgakit packages`);
    }
    for (const file of item.files) {
      assert.equal(file.content, readFileSync(file.path, "utf8"));
      assert.match(file.target, /^@components\/fgakit\//);
    }
  }
  console.log(`Installed and imported ${archives.length} npm tarballs in a clean consumer; verified ${registry.items.length} registry items.`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

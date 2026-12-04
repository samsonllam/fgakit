// Install the built registry items into fresh shadcn Next.js apps, one per component base, the way a
// consumer would. Each app gets the locally packed @fgakit packages, must type-check and build, and then
// runs the share dialog in Chromium against the real share handler with an in-memory adapter.
//
// Needs network access (create-next-app, npm and the shadcn registry) and takes a few minutes.
// Run `npm run build:packages && npm run build:registry` first. Usage:
//   node scripts/verify-registry.mjs [--keep]           (FGAKIT_REGISTRY_BASES=base,radix by default)
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const root = process.cwd();
const keep = process.argv.includes("--keep");
const bases = (process.env.FGAKIT_REGISTRY_BASES ?? "base,radix").split(",").filter(Boolean);
const shadcn = resolve(root, "node_modules/.bin/shadcn");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const items = JSON.parse(readFileSync("public/r/registry.json", "utf8")).items.map(({ name }) => name);
const work = mkdtempSync(join(tmpdir(), "fgakit-registry-"));

function run(command, args, cwd) {
  console.log(`\n$ ${[command, ...args].join(" ")}  (in ${cwd})`);
  execFileSync(command, args, { cwd, stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, CI: "1" } });
}

// The registry pins the released packages. Point the copies at local tarballs of the same version instead.
const tarballs = Object.fromEntries(["core", "react", "server", "openfga"].map((pkg) => {
  const [archive] = JSON.parse(execFileSync(npm, ["pack", "-w", `@fgakit/${pkg}`, "--pack-destination", work, "--json"],
    { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }));
  return [`@fgakit/${pkg}`, join(work, archive.filename)];
}));
mkdirSync(join(work, "r"));
const registry = items.map((name) => {
  const item = JSON.parse(readFileSync(`public/r/${name}.json`, "utf8"));
  item.dependencies = item.dependencies.map((spec) => {
    const [, name, range] = spec.match(/^(@fgakit\/[a-z]+)@(.+)$/) ?? [];
    if (!name) return spec;
    assert.equal(range, `^${version}`, `${item.name} must depend on ${name}@^${version}`);
    return `${name}@file:${tarballs[name]}`;
  });
  const file = join(work, "r", `${name}.json`);
  writeFileSync(file, JSON.stringify(item, null, 2));
  return file;
});

// The README's server route and client component must compile against these packages as written.
const readme = readFileSync("README.md", "utf8");
const snippet = (language, marker) => {
  const block = [...readme.matchAll(new RegExp("```" + language + "\\n([\\s\\S]*?)```", "g"))]
    .map(([, code]) => code).find((code) => code.includes(marker));
  assert.ok(block, `README has a ${language} block with ${marker}`);
  return block;
};
const readmeRoute = snippet("ts", "createShareHandler");
const readmeButton = snippet("tsx", "ShareButton");
const users = `import type { Subject, SubjectRef } from "@fgakit/core";

export async function getUser(request: Request): Promise<{ id: string } | null> {
  return request.headers.has("x-user") ? { id: request.headers.get("x-user")! } : null;
}
export async function searchUsers(query: string): Promise<Subject[]> {
  return [{ type: "user", id: "ada", name: "Ada" }].filter(({ name }) => name.includes(query));
}
export async function findUsers(refs: readonly SubjectRef[]): Promise<Subject[]> {
  return refs.map((ref) => ({ ...ref, name: ref.id }));
}
`;

const page = `import { ShareButton } from "@/components/share-button";
import { SharingCheck } from "@/components/sharing-check";

export default function Page() {
  return <main className="grid gap-4 p-8"><SharingCheck /><ShareButton id="readme" title="README" /></main>;
}
`;

// A complete client: the real share handler runs in the browser over an in-memory adapter.
const check = `"use client";

import { useState } from "react";
import type { AccessGrant, ObjectRef, Subject, SubjectRef } from "@fgakit/core";
import { createShareClient, ShareProvider, useAccess } from "@fgakit/react";
import { createShareHandler, type AuthzAdapter } from "@fgakit/server";
import { AccessList } from "@/components/fgakit/access-list";
import { ShareDialog } from "@/components/fgakit/share-dialog";
import { WhyAccess } from "@/components/fgakit/why-access";

const plan = { type: "doc", id: "plan" };
const people: Subject[] = [
  { type: "user", id: "ada", name: "Ada Lovelace" },
  { type: "user", id: "jamie", name: "Jamie Rivera" },
  { type: "group", id: "design", relation: "member", name: "Design", memberCount: 3 },
  { type: "agent", id: "helper", name: "Release Helper" },
];
const roles = [{ relation: "viewer", label: "Viewer" }, { relation: "editor", label: "Editor" }, { relation: "owner", label: "Owner" }];
const key = (s: SubjectRef) => s.relation ? \`\${s.type}:\${s.id}#\${s.relation}\` : \`\${s.type}:\${s.id}\`;
const tuples = new Set(["user:ada|owner"]);
const holds = (s: SubjectRef, r: string) => tuples.has(\`\${key(s)}|\${r}\`);
const adapter: AuthzAdapter = {
  async check(subject, relation) {
    if (relation === "can_share") return holds(subject, "owner");
    const rank = roles.findIndex((role) => role.relation === relation);
    return roles.slice(rank).some((role) => holds(subject, role.relation));
  },
  async grant(subject, relation) { tuples.add(\`\${key(subject)}|\${relation}\`); },
  async revoke(subject, relation, _object, { preserveOwner }) {
    const owners = [...tuples].filter((tuple) => tuple.endsWith("|owner"));
    if (preserveOwner && holds(subject, relation) && owners.length === 1) return "last-owner";
    tuples.delete(\`\${key(subject)}|\${relation}\`);
    return "revoked";
  },
  async listDirectGrants() {
    return [...tuples].map((tuple) => {
      const [subject, relation] = tuple.split("|");
      return { subject: people.find((person) => key(person) === subject)!, relation };
    });
  },
  async listSubjects(_object, relation) {
    return { subjects: people.filter((person) => holds(person, relation)), incomplete: false };
  },
  async explain(subject, relation, object) {
    return holds(subject, relation)
      ? { allowed: true, incomplete: false, paths: [[{ kind: "direct", object: { ...object, name: "Plan" }, relation }]] }
      : { allowed: false, incomplete: false, paths: [] };
  },
};
const handle = createShareHandler({
  basePath: "/share", adapter, getActor: async () => people[0],
  config: { doc: { roles, manageRelation: "can_share", subjectTypes: ["user", "group#member", "agent"], explainRelations: ["viewer", "editor", "owner"] } },
  directory: {
    async search(query) { return people.filter((person) => person.name.toLowerCase().includes(query.toLowerCase())); },
    async resolve(refs) { return people.filter((person) => refs.some((ref) => key(ref) === key(person))); },
  },
  allowGrantTarget: async (target) => people.some((person) => key(person) === key(target)),
});
const client = createShareClient({
  basePath: "/share",
  fetcher: async (input, init) => handle(new Request(new URL(String(input), window.location.origin), init)),
});

function Access({ revision }: { revision: number }) {
  const access = useAccess(plan);
  const [selected, setSelected] = useState<AccessGrant>();
  return <div key={revision} className="grid gap-2">
    {access.data ? <AccessList result={access.data} roles={roles} explanation={{ onSelect: setSelected, selected }} /> : null}
    {selected ? <WhyAccess object={plan} subject={selected.subject} relation={selected.relation} /> : null}
  </div>;
}

export function SharingCheck() {
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  return <ShareProvider client={client}>
    <button type="button" onClick={() => setOpen(true)}>Share Plan</button>
    <Access key={revision} revision={revision} />
    {open ? <ShareDialog object={plan as ObjectRef} name="Plan" roles={roles} url="https://example.test/plan"
      onChange={() => setRevision((value) => value + 1)} onClose={() => setOpen(false)} /> : null}
  </ShareProvider>;
}
`;

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}

async function exercise(app, base) {
  const port = await freePort();
  const server = spawn(npx, ["next", "start", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: app, stdio: "ignore" });
  const browser = await chromium.launch();
  try {
    const origin = `http://127.0.0.1:${port}`;
    for (let attempt = 0; ; attempt++) {
      try {
        if ((await fetch(origin)).ok) break;
      } catch {}
      if (attempt > 60) throw new Error(`${base}: next start did not respond`);
      await new Promise((done) => setTimeout(done, 500));
    }
    const colors = {};
    for (const colorScheme of ["light", "dark"]) {
      const page = await browser.newPage({ colorScheme });
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(origin);
      const trigger = page.getByRole("button", { name: "Share Plan" });
      await trigger.click();
      const dialog = page.getByRole("dialog", { name: "Share Plan" });
      const search = dialog.getByRole("combobox", { name: "Add people, groups or agents" });
      await assertFocused(search, `${base}: the search input receives focus`);
      colors[colorScheme] = await dialog.evaluate((element) => getComputedStyle(element).backgroundColor);
      if (colorScheme === "light") {
        await search.pressSequentially("ja");
        await dialog.getByRole("option", { name: "Jamie Rivera" }).waitFor();
        assert.equal(await search.getAttribute("aria-expanded"), "true");
        await page.keyboard.press("Escape");
        assert.equal(await dialog.isVisible(), true, `${base}: Escape closes the suggestions before the dialog`);
        await page.keyboard.press("ArrowDown");
        await dialog.getByRole("option", { name: "Jamie Rivera" }).waitFor();
        await page.keyboard.press("Enter");
        await page.keyboard.press("Enter");
        await dialog.getByText("Shared with Jamie Rivera.").waitFor();
        const role = dialog.getByRole("combobox", { name: "Change Jamie Rivera’s Viewer role" });
        await role.focus();
        await role.selectOption("editor");
        await dialog.getByText("Jamie Rivera is now Editor.").waitFor();
        await assertFocused(dialog.getByRole("combobox", { name: "Change Jamie Rivera’s Editor role" }),
          `${base}: the role picker keeps focus after a change`);
        await dialog.getByRole("combobox", { name: "Change Ada Lovelace’s Owner role" }).selectOption("viewer");
        assert.equal(await dialog.getByRole("alert").textContent(), "Keep at least one owner.");
        await search.fill("design");
        await dialog.getByRole("option", { name: "Design Group · 3 members" }).click();
        await dialog.getByRole("button", { name: "Share", exact: true }).click();
        await dialog.getByText("Shared with Design.").waitFor();
        await page.screenshot({ path: join(work, `${base}-dialog.png`) });
      }
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      await assertFocused(trigger, `${base}: focus returns to the trigger`);
      if (colorScheme === "light") {
        await page.getByRole("button", { name: "Why? Jamie Rivera’s editor access" }).click();
        await page.getByRole("list", { name: "Access path 1" }).waitFor();
      }
      assert.deepEqual(errors, [], `${base}: no page errors`);
      await page.close();
    }
    assert.notEqual(colors.light, colors.dark, `${base}: the dialog follows the dark theme`);
  } finally {
    await browser.close();
    server.kill();
  }
}

async function assertFocused(locator, message) {
  for (let attempt = 0; attempt < 20; attempt++) {
    if (await locator.evaluate((element) => element === document.activeElement)) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.fail(message);
}

try {
  for (const base of bases) {
    run(shadcn, ["init", "--template", "next", "--base", base, "--preset", "nova", "--name", base, "--yes", "--no-monorepo"], work);
    const app = join(work, base);
    run(shadcn, ["add", ...registry, "--yes", "--overwrite"], app);
    run(npm, ["install", "--no-audit", "--no-fund", tarballs["@fgakit/server"], tarballs["@fgakit/openfga"], "@openfga/sdk@0.9.8"], app);
    mkdirSync(join(app, "app/api/share/[action]"), { recursive: true });
    mkdirSync(join(app, "lib"), { recursive: true });
    writeFileSync(join(app, "app/api/share/[action]/route.ts"), readmeRoute);
    writeFileSync(join(app, "components/share-button.tsx"), readmeButton);
    writeFileSync(join(app, "lib/users.ts"), users);
    for (const name of ["share-dialog", "access-list", "role-select", "subject-search", "subject-avatar", "why-access"]) {
      readFileSync(join(app, "components/fgakit", `${name}.tsx`), "utf8");
    }
    writeFileSync(join(app, "components/sharing-check.tsx"), check);
    writeFileSync(join(app, "app/page.tsx"), page);
    run(npx, ["tsc", "--noEmit"], app);
    run(npx, ["next", "build"], app);
    await exercise(app, base);
    console.log(`\n${base}: registry items installed, type-checked, built and exercised in Chromium.`);
  }
  console.log(`\nVerified ${items.length} registry items on shadcn bases: ${bases.join(", ")}.`);
} finally {
  if (keep) console.log(`Kept ${work}`);
  else rmSync(work, { recursive: true, force: true });
}

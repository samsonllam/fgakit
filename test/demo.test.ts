import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { AccessResult, Subject } from "@fgakit/core";
import { createDemo } from "../src/demo.ts";

const origin = "http://127.0.0.1:3000";
const folder = "folder:marketing";
const document = "doc:brief";
const workspace = "workspace:studio";

async function openDemo(t: TestContext) {
  const demo = await createDemo(origin);
  t.after(() => demo.close());

  function request(path: string, options: { cookie?: string; body?: object; origin?: string } = {}) {
    return demo.handle(new Request(`${origin}/api/demo/${path}`, {
      method: options.body ? "POST" : "GET",
      headers: {
        origin: options.origin ?? origin,
        ...(options.cookie ? { cookie: options.cookie } : {}),
        ...(options.body ? { "content-type": "application/json" } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    }));
  }

  async function signIn(as: "alice" | "bob" | "agent") {
    const response = await request("session", { body: { as } });
    assert.equal(response.status, 204);
    const cookie = response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    assert.ok(cookie);
    return cookie;
  }

  async function subject(name: string, cookie: string): Promise<Subject> {
    const response = await request(`search?object=${folder}&q=${name}`, { cookie });
    assert.equal(response.status, 200);
    const { subjects } = await response.json() as { subjects: Subject[] };
    assert.equal(subjects.length, 1);
    return subjects[0];
  }

  async function grants(object: string, cookie: string) {
    const response = await request(`access?object=${object}`, { cookie });
    assert.equal(response.status, 200);
    return await response.json() as AccessResult;
  }

  return { request, signIn, subject, grants };
}

test("Alice shares the folder and Bob can read its locked document", async (t) => {
  const { request, signIn, subject, grants } = await openDemo(t);
  const [alice, bob] = await Promise.all([signIn("alice"), signIn("bob")]);

  assert.equal((await request("document", { cookie: bob })).status, 403);
  assert.equal((await request("grant", {
    cookie: alice,
    body: { object: folder, subject: await subject("Bob", alice), relation: "viewer" },
  })).status, 204);

  const brief = await request("document", { cookie: bob });
  assert.equal(brief.status, 200);
  assert.equal((await brief.json()).content, "Lead with the customer story.");
  const access = await grants(document, alice);
  // compose.yaml and src/openfga.ts agree on the ListUsers limits, so the demo's lists are complete.
  assert.equal(access.incomplete, false);
  assert.ok(access.grants.some((row) =>
    row.subject.name === "Bob" && row.relation === "viewer" && row.source === "inherited" && row.via?.name === "Marketing"));
});

test("Bob cannot share, revoke, or enumerate another user's access", async (t) => {
  const { request, signIn, subject, grants } = await openDemo(t);
  const [alice, bob] = await Promise.all([signIn("alice"), signIn("bob")]);
  const body = { object: folder, subject: await subject("Bob", alice), relation: "viewer" };
  assert.equal((await request("grant", { cookie: alice, body })).status, 204);
  assert.equal((await request("grant", { cookie: bob, body: { ...body, object: document } })).status, 403);
  assert.equal((await request("revoke", { cookie: bob, body })).status, 403);
  assert.equal((await request(`access?object=${document}`, { cookie: bob })).status, 403);
  assert.equal((await request(`search?object=${folder}&q=Alice`, { cookie: bob })).status, 403);
  assert.equal((await request(`can?object=${document}&relation=can_read`, { cookie: bob }).then((r) => r.json())).allowed, true);
  assert.equal((await grants(document, alice)).grants.some((row) => row.source === "direct"), false);

  assert.equal((await request("revoke", { cookie: alice, body, origin: "https://other.test" })).status, 403);
  assert.equal((await request("document", { cookie: bob })).status, 200);
  assert.equal((await request("revoke", { cookie: alice, body })).status, 204);
  assert.equal((await request("document", { cookie: bob })).status, 403);
});

test("a workspace group grant reaches the file, and direct and inherited rows remain distinct", async (t) => {
  const { request, signIn, subject, grants } = await openDemo(t);
  const [alice, bob] = await Promise.all([signIn("alice"), signIn("bob")]);
  const group = await subject("Engineering", alice);
  assert.equal(group.memberCount, 1);
  assert.equal(group.relation, "member");

  const inherited = { object: workspace, subject: group, relation: "viewer" };
  const direct = { ...inherited, object: document };
  assert.equal((await request("grant", { cookie: alice, body: inherited })).status, 204);
  assert.equal((await request("document", { cookie: bob })).status, 200);
  assert.equal((await request("revoke", { cookie: alice, body: direct })).status, 204);
  assert.equal((await request("document", { cookie: bob })).status, 200);
  assert.equal((await request("grant", { cookie: alice, body: direct })).status, 204);
  const rows = (await grants(document, alice)).grants.filter(({ subject }) => subject.name === "Engineering");
  assert.deepEqual(rows.map((row) => row.source), ["direct", "inherited"]);
  assert.equal(rows[1].source === "inherited" && rows[1].via?.name, "Studio");
  assert.equal((await request("revoke", { cookie: alice, body: direct })).status, 204);
  assert.equal((await request("document", { cookie: bob })).status, 200);
  assert.equal((await request("revoke", { cookie: alice, body: inherited })).status, 204);
  assert.equal((await request("document", { cookie: bob })).status, 403);
});

test("OpenFGA preserves one workspace owner across overlapping revocations", async (t) => {
  const { request, signIn, subject, grants } = await openDemo(t);
  const [alice, bob] = await Promise.all([signIn("alice"), signIn("bob")]);
  const aliceOwner = { object: workspace, subject: await subject("Alice", alice), relation: "owner" };
  const bobOwner = { object: workspace, subject: await subject("Bob", alice), relation: "owner" };
  assert.equal((await request("revoke", { cookie: alice, body: aliceOwner })).status, 409);
  assert.equal((await request("grant", { cookie: alice, body: bobOwner })).status, 204);
  const results = await Promise.all([
    request("revoke", { cookie: alice, body: aliceOwner }),
    request("revoke", { cookie: bob, body: bobOwner }),
  ]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [204, 409]);
  const ownerCookie = results[0].status === 409 ? alice : bob;
  const { grants: rows } = await grants(workspace, ownerCookie);
  assert.equal(rows.filter(({ relation, source }) => relation === "owner" && source === "direct").length, 1);
});

test("a sharing manager can explain Bob's group access through Studio and Marketing", async (t) => {
  const { request, signIn, subject } = await openDemo(t);
  const [alice, bob] = await Promise.all([signIn("alice"), signIn("bob")]);
  const member = await subject("Bob", alice);
  const group = await subject("Engineering", alice);
  const query = new URLSearchParams({ object: document, subject: `user:${member.id}`, relation: "viewer" });
  const route = `explain?${query}`;
  const read = (cookie: string) => request(route, { cookie });

  assert.equal((await read(alice).then((response) => response.json())).allowed, false);
  assert.equal((await request("grant", {
    cookie: alice, body: { object: workspace, subject: group, relation: "viewer" },
  })).status, 204);
  assert.equal((await read(bob)).status, 403);

  const response = await read(alice);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const { allowed, paths, incomplete } = await response.json() as import("@fgakit/core").AccessExplanation;
  assert.equal(allowed, true);
  assert.equal(incomplete, false);
  assert.deepEqual(paths.map((path) => path.map(({ kind, object, relation }) => [kind, object.name, relation])), [
    [
      ["direct", "Engineering", "member"],
      ["direct", "Studio", "viewer"],
      ["inherited", "Marketing", "viewer"],
      ["inherited", "Launch brief", "viewer"],
    ],
  ]);
});

test("an AI agent receives and loses document access through the same sharing API", async (t) => {
  const { request, signIn, subject, grants } = await openDemo(t);
  const alice = await signIn("alice");
  const agent = await signIn("agent");
  const assistant = await subject("Brief Assistant", alice);
  assert.equal(assistant.type, "agent");

  const access = { object: folder, subject: assistant, relation: "viewer" };
  assert.equal((await request("document", { cookie: agent })).status, 403);
  assert.equal((await request("grant", { cookie: alice, body: access })).status, 204);
  assert.equal((await request("document", { cookie: agent })).status, 200);
  assert.equal((await request("grant", { cookie: agent, body: { ...access, relation: "owner" } })).status, 403);
  assert.ok((await grants(document, alice)).grants.some((row) => row.subject.type === "agent" && row.source === "inherited"));
  assert.equal((await request("revoke", { cookie: alice, body: access })).status, 204);
  assert.equal((await request("document", { cookie: agent })).status, 403);
});

test("Alice changes Bob's folder role in place on OpenFGA, and the last owner cannot be demoted", async (t) => {
  const { request, signIn, subject, grants } = await openDemo(t);
  const [alice, bob] = await Promise.all([signIn("alice"), signIn("bob")]);
  const bobRef = await subject("Bob", alice);
  const aliceRef = await subject("Alice", alice);
  const direct = async (object: string, name: string) => (await grants(object, alice)).grants
    .filter((row) => row.source === "direct" && row.subject.name === name).map((row) => row.relation).sort();

  assert.equal((await request("grant", { cookie: alice, body: { object: folder, subject: bobRef, relation: "viewer" } })).status, 204);
  assert.equal((await request("change", { cookie: alice, body: { object: folder, subject: bobRef, from: "viewer", to: "editor" } })).status, 204);
  assert.deepEqual(await direct(folder, "Bob"), ["editor"]);
  assert.equal((await request("document", { cookie: bob })).status, 200);
  assert.equal((await request("change", { cookie: bob, body: { object: folder, subject: bobRef, from: "editor", to: "owner" } })).status, 403);
  assert.equal((await request("change", {
    cookie: alice, body: { object: folder, subject: bobRef, from: "editor", to: "viewer" }, origin: "https://other.test",
  })).status, 403);
  assert.deepEqual(await direct(folder, "Bob"), ["editor"]);

  const demoteAlice = { object: workspace, subject: aliceRef, from: "owner", to: "viewer" };
  const refused = await request("change", { cookie: alice, body: demoteAlice });
  assert.equal(refused.status, 409);
  assert.deepEqual(await refused.json(), { error: "last_owner" });
  assert.deepEqual(await direct(workspace, "Alice"), ["owner"]);

  assert.equal((await request("grant", { cookie: alice, body: { object: workspace, subject: bobRef, relation: "owner" } })).status, 204);
  const results = await Promise.all([
    request("change", { cookie: alice, body: demoteAlice }),
    request("change", { cookie: bob, body: { object: workspace, subject: bobRef, from: "owner", to: "viewer" } }),
  ]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [204, 409]);
  const owner = results[0].status === 204 ? bob : alice;
  const { grants: rows } = await grants(workspace, owner);
  assert.equal(rows.filter(({ relation, source }) => relation === "owner" && source === "direct").length, 1);
  assert.equal(rows.filter(({ relation, source }) => relation === "viewer" && source === "direct").length, 1);
});

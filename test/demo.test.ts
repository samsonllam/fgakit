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

  async function signIn(as: "alice" | "bob") {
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
  assert.equal(access.incomplete, true);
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

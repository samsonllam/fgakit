import assert from "node:assert/strict";
import { test } from "node:test";
import { createShareClient, ShareError } from "@fgakit/react";

const object = { type: "folder", id: "marketing" };

test("browser reads use the configured app route and encode search parameters", async () => {
  const requests: Request[] = [];
  const client = createShareClient({ basePath: "/custom/share/", fetcher: async (input, init) => {
    requests.push(new Request(new URL(String(input), "https://app.test"), init));
    return Response.json({ subjects: [] });
  } });
  assert.deepEqual(await client.search(object, "R&D + Brand"), { subjects: [] });
  const url = new URL(requests[0].url);
  assert.equal(url.pathname, "/custom/share/search");
  assert.equal(url.searchParams.get("q"), "R&D + Brand");
  assert.equal(url.searchParams.get("object"), "folder:marketing");
  assert.equal(requests[0].credentials, "same-origin");
  assert.equal(requests[0].cache, "no-store");
});

test("the client exposes the last-owner error for the UI", async () => {
  const client = createShareClient({ fetcher: async (input, init) => {
    const request = new Request(new URL(String(input), "https://app.test"), init);
    assert.equal(new URL(request.url).pathname, "/api/share/revoke");
    assert.equal(request.method, "POST");
    assert.deepEqual(await request.json(), { object: "folder:marketing", subject: { type: "user", id: "alice" }, relation: "owner" });
    return Response.json({ error: "last_owner" }, { status: 409 });
  } });
  await assert.rejects(client.revoke({ object, subject: { type: "user", id: "alice" }, relation: "owner" }),
    (error: unknown) => error instanceof ShareError && error.status === 409 && error.code === "last_owner");
});

test("the client tells a conflict apart from the last-owner error and says it can be retried", async () => {
  const client = createShareClient({ fetcher: async () => Response.json({ error: "conflict" }, { status: 409 }) });
  const subject = { type: "user", id: "alice" };
  for (const attempt of [client.revoke({ object, subject, relation: "owner" }), client.changeRole({ object, subject, from: "owner", to: "viewer" })]) {
    await assert.rejects(attempt, (error: unknown) => error instanceof ShareError && error.status === 409
      && error.code === "conflict" && error.message === "Access changed at the same time. Try again.");
  }
});

test("a role change is one request that sends only the subject reference", async () => {
  const requests: Request[] = [];
  const client = createShareClient({ fetcher: async (input, init) => {
    requests.push(new Request(new URL(String(input), "https://app.test"), init));
    return new Response(null, { status: 204 });
  } });
  const subject = { type: "group", id: "eng", relation: "member", name: "Engineering", avatarUrl: "/eng.png" };
  await client.changeRole({ object, subject, from: "viewer", to: "editor" });
  assert.equal(requests.length, 1);
  assert.equal(new URL(requests[0].url).pathname, "/api/share/change");
  assert.deepEqual(await requests[0].json(), {
    object: "folder:marketing", subject: { type: "group", id: "eng", relation: "member" }, from: "viewer", to: "editor",
  });
});

test("a denied change reports a readable error", async () => {
  const client = createShareClient({ fetcher: async () => new Response(null, { status: 403 }) });
  await assert.rejects(client.changeRole({ object, subject: { type: "user", id: "bob" }, from: "viewer", to: "owner" }),
    (error: unknown) => error instanceof ShareError && error.status === 403 && /permission/.test(error.message));
});

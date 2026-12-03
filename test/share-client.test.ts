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

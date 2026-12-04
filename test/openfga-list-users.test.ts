import assert from "node:assert/strict";
import { test } from "node:test";
import { OpenFgaClient } from "@openfga/sdk";
import { createOpenFgaAdapter } from "@fgakit/openfga";
import type { SubjectRef } from "@fgakit/core";

test("OpenFGA access lists claim completeness only with the server's ListUsers limits", async (t) => {
  const apiUrl = process.env.FGA_API_URL ?? "http://127.0.0.1:8080";
  const { id: storeId } = await new OpenFgaClient({ apiUrl }).createStore({ name: "fgakit-list-users" });
  const store = new OpenFgaClient({ apiUrl, storeId });
  t.after(() => store.deleteStore());
  const { authorization_model_id: authorizationModelId } = await store.writeAuthorizationModel({
    schema_version: "1.1",
    type_definitions: [
      { type: "user" },
      { type: "doc",
        relations: { viewer: { this: {} } },
        metadata: { relations: { viewer: { directly_related_user_types: [{ type: "user" }, { type: "user", wildcard: {} }] } } },
      },
    ],
  });
  const client = new OpenFgaClient({ apiUrl, storeId, authorizationModelId });
  const doc = { type: "doc", id: "brief" };
  const list = (options?: Parameters<typeof createOpenFgaAdapter>[1]) =>
    createOpenFgaAdapter(client, options).listSubjects(doc, "viewer", ["user"]);
  const ids = ({ subjects }: { subjects: SubjectRef[] }) => subjects.map(({ id }) => id).sort();
  const known = { listUsers: { deadlineDisabled: true as const, maxResults: 1000 } };
  await client.writeTuples([
    { user: "user:alice", relation: "viewer", object: "doc:brief" },
    { user: "user:bob", relation: "viewer", object: "doc:brief" },
  ]);

  const cautious = await list();
  assert.deepEqual(ids(cautious), ["alice", "bob"]);
  assert.equal(cautious.incomplete, true, "Without the server's limits, a list is never claimed complete");

  const complete = await list(known);
  assert.deepEqual(ids(complete), ["alice", "bob"]);
  assert.equal(complete.incomplete, false);

  assert.equal((await list({ listUsers: { deadlineDisabled: true, maxResults: 2 } })).incomplete, true,
    "A list that reaches the result cap may have been cut off");

  await client.writeTuples([{ user: "user:*", relation: "viewer", object: "doc:brief" }]);
  const wildcard = await list(known);
  assert.deepEqual(ids(wildcard), ["alice", "bob"]);
  assert.equal(wildcard.incomplete, true, "A wildcard grant reaches people the list cannot name");
});

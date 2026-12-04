import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import { v1 } from "@authzed/authzed-node";
import { createShareHandler } from "@fgakit/server";
import { createSpiceDbAdapter } from "@fgakit/spicedb";
import type { AccessResult, ObjectRef, SubjectRef } from "@fgakit/core";

const schema = `
definition user {}
definition agent {}
definition group {
  relation member: user
}
definition folder {
  relation direct_viewer: user | user:* | group#member | agent
  relation direct_owner: user
  permission viewer = direct_viewer
  permission owner = direct_owner
}
definition document {
  relation parent: folder
  relation direct_viewer: user | group#member | agent
  relation direct_owner: user
  permission viewer = direct_viewer + parent->viewer
  permission owner = direct_owner + parent->owner
}
`;

async function setup(t: TestContext) {
  const connection = v1.NewClient("fgakit-local-test", process.env.SPICEDB_ENDPOINT ?? "localhost:50051",
    v1.ClientSecurity.INSECURE_LOCALHOST_ALLOWED);
  const client = connection.promises;
  t.after(() => connection.close());
  await client.writeSchema(v1.WriteSchemaRequest.create({ schema }));
  const id = randomUUID();
  const parent = { type: "folder", id };
  const doc = { type: "document", id };
  const alice = { type: "user", id: "alice" };
  const bob = { type: "user", id: "bob" };
  const group = { type: "group", id, relation: "member" };
  const agent = { type: "agent", id: "brief-assistant" };
  const mapping = { viewer: { relation: "direct_viewer", permission: "viewer" }, owner: { relation: "direct_owner", permission: "owner" } };
  const adapter = createSpiceDbAdapter(client, { roles: { folder: mapping, document: mapping } });
  const policy = { manageRelation: "owner", roles: [{ relation: "viewer" }, { relation: "owner" }], subjectTypes: ["user", "group#member", "agent"] };
  function call(actor: SubjectRef, path: string, body?: object) {
    const handle = createShareHandler({ adapter, getActor: async () => actor, config: { folder: policy, document: policy } });
    return handle(new Request(`http://localhost/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : undefined));
  }
  async function seed(resource: ObjectRef, relation: string, subject: SubjectRef) {
    await client.writeRelationships(v1.WriteRelationshipsRequest.create({
      updates: [{ operation: v1.RelationshipUpdate_Operation.TOUCH, relationship: {
        resource: { objectType: resource.type, objectId: resource.id }, relation,
        subject: { object: { objectType: subject.type, objectId: subject.id }, optionalRelation: subject.relation ?? "" },
      } }],
    }));
  }
  await adapter.grant(alice, "owner", parent);
  await seed(doc, "parent", parent);
  await seed(group, "member", bob);
  return { adapter, call, seed, parent, doc, alice, bob, group, agent };
}

test("SpiceDB lets a manager share a folder with a group and an agent and revoke inherited access", async (t) => {
  const { adapter, call, parent, doc, alice, bob, group, agent } = await setup(t);
  const object = `folder:${parent.id}`;
  assert.equal(await adapter.check(bob, "viewer", doc), false);
  assert.equal((await call(bob, "grant", { object, subject: agent, relation: "viewer" })).status, 403);

  for (const subject of [group, agent]) {
    const grant = { object, subject, relation: "viewer" };
    assert.equal((await call(alice, "grant", grant)).status, 204);
    assert.equal((await call(alice, "grant", grant)).status, 204);
  }
  assert.equal(await adapter.check(bob, "viewer", doc), true);
  assert.equal(await adapter.check(agent, "viewer", doc), true);

  const result = await call(alice, `access?object=document:${doc.id}`);
  assert.equal(result.status, 200);
  const { grants, incomplete } = await result.json() as AccessResult;
  assert.equal(incomplete, false);
  assert.ok(grants.some((row) => row.subject.type === "group" && row.subject.relation === "member" && row.source === "inherited"));
  assert.ok(grants.some((row) => row.subject.id === "bob" && row.source === "inherited"));
  assert.ok(grants.some((row) => row.subject.type === "agent" && row.source === "inherited"));
  assert.deepEqual((await adapter.listDirectGrants(parent)).filter((row) => row.relation === "viewer").map((row) => row.subject.type).sort(), ["agent", "group"]);

  assert.equal((await call(alice, "revoke", { object, subject: group, relation: "viewer" })).status, 204);
  assert.equal((await call(alice, "revoke", { object, subject: group, relation: "viewer" })).status, 204);
  assert.equal(await adapter.check(bob, "viewer", doc), false);
  assert.equal(await adapter.check(agent, "viewer", doc), true);
});

test("SpiceDB atomically preserves a direct owner when removals overlap", async (t) => {
  const { adapter, call, parent, alice, bob } = await setup(t);
  const object = `folder:${parent.id}`;
  const remove = (actor: SubjectRef) => call(actor, "revoke", { object, subject: actor, relation: "owner" });
  assert.equal((await remove(alice)).status, 409);
  await adapter.grant(bob, "owner", parent);

  const removed = await Promise.all([remove(alice), remove(bob)]);
  assert.deepEqual(removed.map(({ status }) => status).sort(), [204, 409]);
  assert.equal((await adapter.listDirectGrants(parent)).filter((row) => row.relation === "owner").length, 1);
});

test("SpiceDB does not report an unenumerable wildcard as a concrete subject", async (t) => {
  const { adapter, seed, parent, doc, bob } = await setup(t);
  await seed(parent, "direct_viewer", { type: "user", id: "*" });
  assert.equal(await adapter.check(bob, "viewer", doc), true);
  assert.deepEqual(await adapter.listSubjects(doc, "viewer", ["user"]), { subjects: [], incomplete: true });
});

test("SpiceDB changes a role in one write and never demotes the last owner", async (t) => {
  const { adapter, call, parent, alice, bob } = await setup(t);
  const object = `folder:${parent.id}`;
  const direct = async (subject: SubjectRef) => (await adapter.listDirectGrants(parent))
    .filter((row) => row.subject.id === subject.id).map((row) => row.relation).sort();
  const change = (actor: SubjectRef, subject: SubjectRef, from: string, to: string) =>
    call(actor, "change", { object, subject, from, to });

  assert.equal((await call(alice, "grant", { object, subject: bob, relation: "viewer" })).status, 204);
  assert.equal((await change(bob, bob, "viewer", "owner")).status, 403);
  assert.equal((await change(alice, bob, "viewer", "owner")).status, 204);
  assert.deepEqual(await direct(bob), ["owner"]);

  assert.equal((await change(alice, alice, "owner", "viewer")).status, 204);
  assert.deepEqual(await direct(alice), ["viewer"]);
  const last = await change(bob, bob, "owner", "viewer");
  assert.equal(last.status, 409);
  assert.deepEqual(await direct(bob), ["owner"]);

  // An existing target relationship is kept as is while the old role is removed.
  await adapter.grant(alice, "owner", parent);
  await adapter.grant(bob, "viewer", parent);
  assert.deepEqual(await direct(bob), ["owner", "viewer"]);
  assert.equal((await change(alice, bob, "owner", "viewer")).status, 204);
  assert.deepEqual(await direct(bob), ["viewer"]);
  assert.deepEqual(await direct(alice), ["owner", "viewer"]);

  await adapter.grant(bob, "owner", parent);
  const results = await Promise.all([change(alice, alice, "owner", "viewer"), change(bob, bob, "owner", "viewer")]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [204, 409]);
  assert.equal((await adapter.listDirectGrants(parent)).filter((row) => row.relation === "owner").length, 1);
});

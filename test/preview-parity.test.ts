import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { objectKey, subjectKey, type ObjectRef, type SubjectRef } from "@fgakit/core";
import { createShareHandler, type AuthzAdapter } from "@fgakit/server";
import { createMemoryEngine } from "../src/memory-engine.ts";
import {
  assistant, createMiniDrive, document, engineering, folder, policy, roles, seedTuples, workspace,
} from "../src/mini-drive.ts";
import { createDemoOpenFga } from "../src/openfga.ts";

// The browser preview swaps OpenFGA for src/memory-engine.ts. Every scenario here runs through the same Mini Drive
// wiring on both engines, checks the expected status of each request, and requires identical transcripts,
// including a snapshot of every check, effective subject list, explanation and direct grant along the way.

const alice = { type: "user", id: "alice" };
const bob = { type: "user", id: "bob" };
const actors = { alice, bob, agent: assistant };
type Person = keyof typeof actors;
const subjects: SubjectRef[] = [alice, bob, engineering, assistant];
const objects = [workspace, folder, document];
const relations = [...roles, "can_read"];

/** Everything the engine says about the demo's objects. */
async function snapshot(adapter: AuthzAdapter) {
  const cells = objects.flatMap((object) => relations.flatMap((relation) => subjects.map((subject) => ({ object, relation, subject }))));
  const label = ({ object, relation, subject }: typeof cells[number]) => `${subjectKey(subject)} ${relation} ${objectKey(object)}`;
  const [checks, explanations, lists, direct] = await Promise.all([
    Promise.all(cells.map(({ object, relation, subject }) => adapter.check(subject, relation, object))),
    Promise.all(cells.map(({ object, relation, subject }) => adapter.explain!(subject, relation, object))),
    Promise.all(objects.flatMap((object) => relations.map(async (relation) => {
      const { subjects: found, incomplete } = await adapter.listSubjects!(object, relation, policy.subjectTypes);
      return [`${relation} ${objectKey(object)}`, { subjects: found.map(subjectKey).sort(), incomplete }];
    }))),
    Promise.all(objects.map(async (object) => [objectKey(object), (await adapter.listDirectGrants!(object))
      .map(({ subject, relation }) => `${subjectKey(subject)} ${relation}`).sort()])),
  ]);
  return {
    checks: Object.fromEntries(cells.map((cell, index) => [label(cell), checks[index]])),
    explanations: Object.fromEntries(cells.map((cell, index) => [label(cell), explanations[index]])),
    lists: Object.fromEntries(lists),
    direct: Object.fromEntries(direct),
  };
}

const share = (object: ObjectRef, subject: SubjectRef, relation: string) => ({ object: objectKey(object), subject, relation });
const change = (object: ObjectRef, subject: SubjectRef, from: string, to: string) => ({ object: objectKey(object), subject, from, to });
const why = (object: ObjectRef, subject: SubjectRef, relation: string) =>
  `explain?${new URLSearchParams({ object: objectKey(object), subject: subjectKey(subject), relation })}`;

type Drive = {
  /** Send a request as a demo identity and require its status. `editors` lets editors manage sharing too. */
  call(label: string, as: Person, route: string, body: object | undefined, status: number, editors?: boolean): Promise<void>;
  observe(label: string): Promise<void>;
  record(label: string, value: unknown): void;
  send(as: Person, route: string, body?: object): Promise<Response>;
};

async function play(engine: string, adapter: AuthzAdapter, scenario: (drive: Drive) => Promise<void>) {
  const transcript: { label: string; value: unknown }[] = [];
  const getActor = async (request: Request) => actors[request.headers.get("x-demo-as") as Person] ?? null;
  const drive = createMiniDrive({ adapter, getActor, userIds: { alice: alice.id, bob: bob.id } });
  // Mini Drive lets only owners manage sharing. Owner is the top role, so the role ceiling never refuses there.
  // With editors managing, the handler asks the engine whether the actor also holds a role above editor.
  const editorPolicy = { ...policy, manageRelation: "editor" };
  const editors = createShareHandler({
    adapter, getActor, basePath: "/api/demo", config: { workspace: editorPolicy, folder: editorPolicy, doc: editorPolicy },
  });
  function send(as: Person, route: string, body?: object, managedByEditors = false) {
    const request = new Request(`https://drive.test/api/demo/${route}`, {
      method: body ? "POST" : "GET",
      headers: { "x-demo-as": as, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return (managedByEditors ? editors : drive)(request);
  }
  await scenario({
    async call(label, as, route, body, status, managedByEditors) {
      const response = await send(as, route, body, managedByEditors);
      const text = await response.text();
      assert.equal(response.status, status, `${engine}: ${label}`);
      transcript.push({ label, value: { status, body: text ? JSON.parse(text) : null } });
    },
    async observe(label) {
      transcript.push({ label: `snapshot ${label}`, value: await snapshot(adapter) });
    },
    record(label, value) {
      transcript.push({ label, value });
    },
    send,
  });
  return transcript;
}

async function parity(t: TestContext, scenario: (drive: Drive) => Promise<void>) {
  const openfga = await createDemoOpenFga(alice.id, bob.id);
  t.after(() => openfga.close());
  const real = await play("OpenFGA", openfga.adapter, scenario);
  const simulated = await play("in-memory engine", createMemoryEngine(seedTuples(alice.id, bob.id)), scenario);
  assert.deepEqual(simulated.map(({ label }) => label), real.map(({ label }) => label));
  for (const [index, { label, value }] of real.entries()) {
    assert.deepEqual(simulated[index].value, value, `The in-memory engine differs from OpenFGA at "${label}"`);
  }
}

test("who can read Launch brief before and after a share at each level", async (t) => {
  await parity(t, async ({ call, observe }) => {
    await observe("at the start");
    await call("Alice reads the brief", "alice", "document", undefined, 200);
    await call("Bob cannot read it", "bob", "document", undefined, 403);
    await call("nor can Brief Assistant", "agent", "document", undefined, 403);

    await call("Alice shares the brief with Bob", "alice", "grant", share(document, bob, "viewer"), 204);
    await call("Bob reads the brief", "bob", "document", undefined, 200);
    await observe("after a document share");
    await call("Alice removes Bob from the brief", "alice", "revoke", share(document, bob, "viewer"), 204);
    await call("Bob is locked out again", "bob", "document", undefined, 403);

    await call("Alice shares Marketing with Brief Assistant", "alice", "grant", share(folder, assistant, "viewer"), 204);
    await call("Brief Assistant reads the brief", "agent", "document", undefined, 200);
    await call("Bob still cannot", "bob", "document", undefined, 403);
    await observe("after a folder share with an agent");

    await call("Alice shares Studio with Engineering", "alice", "grant", share(workspace, engineering, "editor"), 204);
    await call("Bob reads the brief as a member of Engineering", "bob", "document", undefined, 200);
    await observe("after a workspace share with a group");
    await call("Alice removes Engineering from Studio", "alice", "revoke", share(workspace, engineering, "editor"), 204);
    await call("Alice removes Brief Assistant from Marketing", "alice", "revoke", share(folder, assistant, "viewer"), 204);
    await call("Bob is locked out", "bob", "document", undefined, 403);
    await call("and so is Brief Assistant", "agent", "document", undefined, 403);
    await observe("after removing both");
  });
});

test("access lists and explanations show direct, inherited, group and agent access", async (t) => {
  await parity(t, async ({ call, observe, record, send }) => {
    await call("Alice shares Studio with Engineering", "alice", "grant", share(workspace, engineering, "viewer"), 204);
    await call("Alice shares Marketing with Brief Assistant as editor", "alice", "grant", share(folder, assistant, "editor"), 204);
    await call("Alice shares the brief with Bob", "alice", "grant", share(document, bob, "viewer"), 204);
    await call("Alice shares the brief with Engineering too", "alice", "grant", share(document, engineering, "viewer"), 204);
    for (const object of objects) {
      await call(`who can access ${objectKey(object)}`, "alice", `access?object=${objectKey(object)}`, undefined, 200);
    }
    await call("why Bob can view the brief: directly, through Engineering, and through Studio", "alice", why(document, bob, "viewer"), undefined, 200);
    await call("why Brief Assistant can edit the brief: through Marketing", "alice", why(document, assistant, "editor"), undefined, 200);
    await call("why Engineering can view the brief", "alice", why(document, engineering, "viewer"), undefined, 200);
    await call("why Alice owns the brief: through Studio", "alice", why(document, alice, "owner"), undefined, 200);
    await call("Bob does not own the brief", "alice", why(document, bob, "owner"), undefined, 200);
    await call("Bob cannot ask why", "bob", why(document, bob, "viewer"), undefined, 403);
    await call("search lists people, groups and agents", "alice", `search?object=${objectKey(document)}&q=b`, undefined, 200);
    await observe("with direct, inherited, group and agent grants");

    await call("Alice removes Engineering's direct grant", "alice", "revoke", share(document, engineering, "viewer"), 204);
    await call("Alice gives it back, and its tuple moves to the end", "alice", "grant", share(document, engineering, "viewer"), 204);
    await call("the explanation order follows", "alice", why(document, bob, "viewer"), undefined, 200);
    await observe("after a grant is written again");

    await call("Alice shares Marketing with Bob", "alice", "grant", share(folder, bob, "viewer"), 204);
    await call("and with Engineering", "alice", "grant", share(folder, engineering, "viewer"), 204);
    await call("and Studio with Bob", "alice", "grant", share(workspace, bob, "viewer"), 204);
    const explanation = await send("alice", why(document, bob, "viewer")).then((response) => response.json());
    assert.equal(explanation.paths.length, 5);
    assert.equal(explanation.incomplete, true);
    record("Bob has six paths to the brief, and the explanation stops at five", explanation);
    await observe("with six paths");
  });
});

test("role changes, the role ceiling, and last-owner protection", async (t) => {
  await parity(t, async ({ call, observe, record, send }) => {
    await call("Alice shares Marketing with Bob as viewer", "alice", "grant", share(folder, bob, "viewer"), 204);
    await call("Alice makes him editor in place", "alice", "change", change(folder, bob, "viewer", "editor"), 204);
    await call("Marketing lists Bob once, as editor", "alice", `access?object=${objectKey(folder)}`, undefined, 200);
    await call("Bob reads the brief", "bob", "document", undefined, 200);
    await observe("after an in-place role change");

    await call("Bob, an editor, cannot make himself owner", "bob", "change", change(folder, bob, "editor", "owner"), 403);
    await call("nor grant ownership", "bob", "grant", share(document, assistant, "owner"), 403);
    await call("nor remove Alice", "bob", "revoke", share(workspace, alice, "owner"), 403);

    await call("Alice owns the brief directly as well", "alice", "grant", share(document, alice, "owner"), 204);
    await call("where editors manage sharing, Bob shares the brief with Brief Assistant", "bob", "grant", share(document, assistant, "viewer"), 204, true);
    await call("but not as owner, above his own role", "bob", "grant", share(document, assistant, "owner"), 403, true);
    await call("nor promotes it to owner", "bob", "change", change(document, assistant, "viewer", "owner"), 403, true);
    await call("nor removes an owner", "bob", "revoke", share(document, alice, "owner"), 403, true);
    await call("he removes the viewer he added", "bob", "revoke", share(document, assistant, "viewer"), 204, true);
    await call("Alice makes Bob an owner of Studio", "alice", "grant", share(workspace, bob, "owner"), 204);
    await call("ownership through Studio lets Bob grant ownership of the brief", "bob", "grant", share(document, assistant, "owner"), 204, true);
    await call("and manage Marketing in Mini Drive itself", "bob", "change", change(folder, bob, "editor", "viewer"), 204);
    await observe("after role ceiling checks");

    await call("Alice steps down to viewer on Studio", "alice", "change", change(workspace, alice, "owner", "viewer"), 204);
    await call("Bob cannot remove himself as Studio's last owner", "bob", "revoke", share(workspace, bob, "owner"), 409);
    await call("nor demote himself", "bob", "change", change(workspace, bob, "owner", "editor"), 409);
    await call("Alice removes Brief Assistant's ownership of the brief", "alice", "revoke", share(document, assistant, "owner"), 204);
    await call("an owner through Studio does not count as a direct owner of the brief", "alice", "revoke", share(document, alice, "owner"), 409);
    await call("nor does it let Alice demote herself there", "alice", "change", change(document, alice, "owner", "editor"), 409);
    await observe("after last-owner refusals");

    await call("Bob owns the brief directly too", "bob", "grant", share(document, bob, "owner"), 204);
    const results = await Promise.all([
      send("alice", "revoke", share(document, alice, "owner")),
      send("bob", "revoke", share(document, bob, "owner")),
    ]);
    record("two owners removing themselves at once: one succeeds", results.map(({ status }) => status).sort());
    const direct = await send("bob", `access?object=${objectKey(document)}`).then((response) => response.json());
    record("one direct owner remains", direct.grants.filter((row: { relation: string; source: string }) =>
      row.relation === "owner" && row.source === "direct").length);
  });
});

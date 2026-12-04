import assert from "node:assert/strict";
import { test } from "node:test";
import { createShareHandler, type ObjectRef, type SubjectRef } from "@fgakit/server";

const alice = { type: "user", id: "alice" };
const bob = { type: "user", id: "bob" };
const carol = { type: "user", id: "carol" };
const dan = { type: "user", id: "dan" };
const record = { type: "record", id: "summary" };

type Setup = {
  extraOwner?: SubjectRef;
  /** Effective roles the actor holds through a parent, which check sees but revoke cannot delete. */
  inherited?: string[];
  roleCeiling?: boolean;
};

function shareRecordAs(actor: SubjectRef | null, { extraOwner, inherited = [], roleCeiling }: Setup = {}) {
  const revoked: string[] = [];
  const granted = new Set([
    "user:alice:owner:record:summary",
    "user:alice:can_share:record:summary",
    "user:bob:viewer:record:summary",
    "user:dan:editor:record:summary",
    "user:dan:can_share:record:summary",
  ]);
  const key = (subject: SubjectRef, relation: string, object: ObjectRef) =>
    `${subject.type}:${subject.id}:${relation}:${object.type}:${object.id}`;
  if (extraOwner) granted.add(key(extraOwner, "owner", record));
  const adapter = {
    async check(subject: SubjectRef, relation: string, object: ObjectRef) {
      const target = key(subject, relation, object);
      return granted.has(target) || inherited.includes(target);
    },
    async grant(subject: SubjectRef, relation: string, object: ObjectRef) {
      granted.add(key(subject, relation, object));
    },
    async revoke(subject: SubjectRef, relation: string, object: ObjectRef, options: { preserveOwner: boolean }) {
      const target = key(subject, relation, object);
      revoked.push(target);
      const owners = [...granted].filter((entry) => entry.endsWith(`:owner:${object.type}:${object.id}`));
      if (options.preserveOwner && owners.length === 1 && owners[0] === target) return "last-owner" as const;
      granted.delete(target);
      return "revoked" as const;
    },
  };
  const handle = createShareHandler({
    adapter,
    config: {
      record: {
        manageRelation: "can_share",
        roles: [{ relation: "viewer" }, { relation: "editor" }, { relation: "owner" }],
        subjectTypes: ["user"],
        roleCeiling,
      },
    },
    getActor: async () => actor,
  });

  function mutate(action: "grant" | "revoke", subject: SubjectRef, relation: string) {
    return handle(new Request(`https://host.test/${action}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ object: "record:summary", subject, relation }),
    }));
  }
  return {
    grant: (relation: string) => mutate("grant", carol, relation),
    revoke: (subject: SubjectRef, relation: string) => mutate("revoke", subject, relation),
    hasRole: (subject: SubjectRef, relation: string) => adapter.check(subject, relation, record),
    carolHas: (relation: string) => adapter.check(carol, relation, record),
    revoked,
  };
}

test("a viewer cannot share a record or create a grant", async () => {
  const { grant, carolHas } = shareRecordAs(bob);

  assert.equal((await grant("viewer")).status, 403);
  assert.equal(await carolHas("viewer"), false);
});

test("an editor who can share cannot grant a role above editor", async () => {
  const { grant, carolHas } = shareRecordAs(dan);

  assert.equal((await grant("owner")).status, 403);
  assert.equal(await carolHas("owner"), false);
});

test("an editor who can share can grant viewer access", async () => {
  const { grant, carolHas } = shareRecordAs(dan);

  assert.equal((await grant("viewer")).status, 204);
  assert.equal(await carolHas("viewer"), true);
});

test("an unauthenticated request cannot create a grant", async () => {
  const { grant, carolHas } = shareRecordAs(null);

  assert.equal((await grant("viewer")).status, 401);
  assert.equal(await carolHas("viewer"), false);
});

test("the last owner cannot be removed", async () => {
  const { revoke, hasRole } = shareRecordAs(alice);

  const result = await revoke(alice, "owner");
  assert.equal(result.status, 409);
  assert.deepEqual(await result.json(), { error: "last_owner" });
  assert.equal(await hasRole(alice, "owner"), true);
});

test("overlapping removals leave one owner in place", async () => {
  const { revoke, hasRole } = shareRecordAs(alice, { extraOwner: carol });

  const results = await Promise.all([revoke(alice, "owner"), revoke(carol, "owner")]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [204, 409]);
  assert.notEqual(await hasRole(alice, "owner"), await hasRole(carol, "owner"));
});

test("an editor who can share cannot remove an owner", async () => {
  const { revoke, hasRole, revoked } = shareRecordAs(dan, { extraOwner: carol });

  assert.equal((await revoke(alice, "owner")).status, 403);
  assert.equal(await hasRole(alice, "owner"), true);
  assert.deepEqual(revoked, []);
});

test("an editor who can share removes viewers and editors, including their own grant", async () => {
  const { revoke, hasRole } = shareRecordAs(dan);

  assert.equal((await revoke(bob, "viewer")).status, 204);
  assert.equal(await hasRole(bob, "viewer"), false);
  assert.equal((await revoke(dan, "editor")).status, 204);
  assert.equal(await hasRole(dan, "editor"), false);
});

test("a viewer or an anonymous request cannot remove access", async () => {
  const viewer = shareRecordAs(bob);
  assert.equal((await viewer.revoke(dan, "editor")).status, 403);
  assert.equal(await viewer.hasRole(dan, "editor"), true);
  const anonymous = shareRecordAs(null);
  assert.equal((await anonymous.revoke(bob, "viewer")).status, 401);
  assert.equal(await anonymous.hasRole(bob, "viewer"), true);
  assert.deepEqual([...viewer.revoked, ...anonymous.revoked], []);
});

test("an inherited owner role counts toward the ceiling for removing an owner", async () => {
  const erin = { type: "user", id: "erin" };
  const { revoke, hasRole } = shareRecordAs(erin, {
    extraOwner: carol,
    inherited: ["user:erin:owner:record:summary", "user:erin:can_share:record:summary"],
  });

  assert.equal((await revoke(alice, "owner")).status, 204);
  assert.equal(await hasRole(alice, "owner"), false);
  assert.equal(await hasRole(carol, "owner"), true);
});

test("with roleCeiling: false any sharing manager can remove an owner, but not the last one", async () => {
  const { revoke, hasRole } = shareRecordAs(dan, { extraOwner: carol, roleCeiling: false });

  assert.equal((await revoke(alice, "owner")).status, 204);
  assert.equal(await hasRole(alice, "owner"), false);
  const last = await revoke(carol, "owner");
  assert.equal(last.status, 409);
  assert.deepEqual(await last.json(), { error: "last_owner" });
  assert.equal(await hasRole(carol, "owner"), true);
});

test("permission probes cannot query unconfigured OpenFGA relations", async () => {
  const adapter = {
    async check() { throw new Error("An unconfigured relation must not reach the authorization adapter"); },
    async grant() {},
    async revoke() { return "revoked" as const; },
  };
  const handler = createShareHandler({
    basePath: "/api/share",
    adapter,
    config: { record: { manageRelation: "owner", roles: [{ relation: "viewer" }], subjectTypes: ["user"] } },
    getActor: async () => alice,
  });
  const response = await handler(new Request("https://host.test/api/share/can?object=record:summary&relation=hidden"));
  assert.equal(response.status, 400);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

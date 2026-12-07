import assert from "node:assert/strict";
import { test } from "node:test";
import { createShareHandler, type AuthzAdapter, type ObjectRef, type SubjectRef } from "@fgakit/server";

const alice = { type: "user", id: "alice" };
const bob = { type: "user", id: "bob" };
const carol = { type: "user", id: "carol" };
const dan = { type: "user", id: "dan" };
const record = { type: "record", id: "summary" };
const key = (subject: SubjectRef, relation: string, object: ObjectRef) =>
  `${subject.type}:${subject.id}:${relation}:${object.type}:${object.id}`;

type Options = {
  actor?: SubjectRef | null;
  owners?: SubjectRef[];
  failGrant?: (relation: string) => boolean;
  failRevoke?: boolean;
  allowTarget?: boolean;
  listDirect?: boolean;
  atomic?: boolean;
  /** The adapter gives up on every removal and atomic change, as after repeated write conflicts. */
  conflict?: boolean;
};

function shareRecord({ actor = alice, owners = [alice], failGrant, failRevoke, allowTarget = true, listDirect, atomic, conflict }: Options = {}) {
  const granted = new Set([
    "user:alice:can_share:record:summary",
    "user:bob:viewer:record:summary",
    "user:dan:editor:record:summary",
    "user:dan:can_share:record:summary",
    ...owners.map((owner) => key(owner, "owner", record)),
  ]);
  const calls: string[] = [];
  const ownerCount = () => [...granted].filter((entry) => entry.endsWith(":owner:record:summary")).length;
  const adapter: AuthzAdapter = {
    async check(subject, relation, object) {
      return granted.has(key(subject, relation, object));
    },
    async grant(subject, relation, object) {
      calls.push(`grant ${subject.id} ${relation}`);
      if (failGrant?.(relation)) throw new Error("grant failed");
      granted.add(key(subject, relation, object));
    },
    async revoke(subject, relation, object, options) {
      calls.push(`revoke ${subject.id} ${relation}`);
      if (failRevoke) throw new Error("revoke failed");
      if (conflict) return "conflict";
      const target = key(subject, relation, object);
      if (options.preserveOwner && granted.has(target) && ownerCount() === 1) return "last-owner";
      granted.delete(target);
      return "revoked";
    },
    ...(listDirect ? {
      async listDirectGrants(object: ObjectRef) {
        return [...granted].flatMap((entry) => {
          const [type, id, relation, objectType, objectId] = entry.split(":");
          return objectType === object.type && objectId === object.id ? [{ subject: { type, id }, relation }] : [];
        });
      },
    } : {}),
    ...(atomic ? {
      async changeRole(subject: SubjectRef, from: string, to: string, object: ObjectRef, options: { preserveOwner: boolean }) {
        calls.push(`change ${subject.id} ${from} ${to}`);
        if (conflict) return "conflict" as const;
        const old = key(subject, from, object);
        if (options.preserveOwner && granted.has(old) && ownerCount() === 1) return "last-owner" as const;
        granted.delete(old);
        granted.add(key(subject, to, object));
        return "changed" as const;
      },
    } : {}),
  };
  const handle = createShareHandler({
    adapter,
    config: {
      record: {
        manageRelation: "can_share",
        roles: [{ relation: "viewer" }, { relation: "editor" }, { relation: "owner" }],
        subjectTypes: ["user"],
      },
    },
    getActor: async () => actor,
    allowGrantTarget: async () => allowTarget,
  });
  const change = (subject: SubjectRef, from: unknown, to: unknown) => handle(new Request("https://host.test/change", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ object: "record:summary", subject, from, to }),
  }));
  const roles = (subject: SubjectRef) => ["viewer", "editor", "owner"].filter((relation) => granted.has(key(subject, relation, record)));
  return { change, roles, calls };
}

test("an owner changes a viewer to an editor in place", async () => {
  const { change, roles, calls } = shareRecord();
  assert.equal((await change(bob, "viewer", "editor")).status, 204);
  assert.deepEqual(roles(bob), ["editor"]);
  assert.deepEqual(calls, ["grant bob editor", "revoke bob viewer"]);
});

test("a role change cannot exceed the actor's own role", async () => {
  const { change, roles } = shareRecord({ actor: dan });
  assert.equal((await change(bob, "viewer", "owner")).status, 403);
  assert.deepEqual(roles(bob), ["viewer"]);
});

test("an editor who can share cannot demote an owner", async () => {
  const { change, roles } = shareRecord({ actor: dan, owners: [alice, carol] });
  assert.equal((await change(alice, "owner", "viewer")).status, 403);
  assert.deepEqual(roles(alice), ["owner"]);
});

test("a viewer or an anonymous request cannot change roles", async () => {
  const viewer = shareRecord({ actor: bob });
  assert.equal((await viewer.change(bob, "viewer", "editor")).status, 403);
  assert.deepEqual(viewer.roles(bob), ["viewer"]);
  const anonymous = shareRecord({ actor: null });
  assert.equal((await anonymous.change(bob, "viewer", "editor")).status, 401);
  assert.deepEqual(anonymous.roles(bob), ["viewer"]);
});

test("the host's grant target policy applies to the new role", async () => {
  const { change, roles, calls } = shareRecord({ allowTarget: false });
  assert.equal((await change(bob, "viewer", "editor")).status, 403);
  assert.deepEqual(roles(bob), ["viewer"]);
  assert.deepEqual(calls, []);
});

test("invalid role changes are rejected and a same-role change is a no-op", async () => {
  const { change, roles, calls } = shareRecord();
  assert.equal((await change(bob, "viewer", "admin")).status, 400);
  assert.equal((await change(bob, "guest", "viewer")).status, 400);
  assert.equal((await change(bob, "viewer", 3)).status, 400);
  assert.equal((await change({ type: "user", id: "a:b" }, "viewer", "editor")).status, 400);
  assert.equal((await change(bob, "viewer", "viewer")).status, 204);
  assert.deepEqual(roles(bob), ["viewer"]);
  assert.deepEqual(calls, []);
});

test("demoting the last owner is refused with nothing changed", async () => {
  const { change, roles } = shareRecord();
  const response = await change(alice, "owner", "viewer");
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "last_owner" });
  assert.deepEqual(roles(alice), ["owner"]);
});

test("a role change the adapter gave up on is a conflict, not a last-owner refusal", async () => {
  const atomic = shareRecord({ owners: [alice, carol], atomic: true, conflict: true });
  const response = await atomic.change(alice, "owner", "viewer");
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "conflict" });
  assert.deepEqual(atomic.roles(alice), ["owner"]);

  // Without changeRole, an owner demotion stops at the guarded revoke, before any grant.
  const ordered = shareRecord({ owners: [alice, carol], conflict: true });
  const demotion = await ordered.change(alice, "owner", "viewer");
  assert.equal(demotion.status, 409);
  assert.deepEqual(await demotion.json(), { error: "conflict" });
  assert.deepEqual(ordered.roles(alice), ["owner"]);
  assert.deepEqual(ordered.calls, ["revoke alice owner"]);

  // Other changes grant first, so the subject keeps both roles and the answer says the change is not done.
  const promotion = await ordered.change(bob, "viewer", "editor");
  assert.equal(promotion.status, 409);
  assert.deepEqual(await promotion.json(), { error: "conflict" });
  assert.deepEqual(ordered.roles(bob), ["viewer", "editor"]);
});

test("demoting one of two owners revokes ownership first, then grants the new role", async () => {
  const { change, roles, calls } = shareRecord({ owners: [alice, carol] });
  assert.equal((await change(alice, "owner", "editor")).status, 204);
  assert.deepEqual(roles(alice), ["editor"]);
  assert.deepEqual(roles(carol), ["owner"]);
  assert.deepEqual(calls, ["revoke alice owner", "grant alice editor"]);
});

test("a failed grant after demoting an owner restores ownership", async () => {
  const { change, roles, calls } = shareRecord({ owners: [alice, carol], failGrant: (relation) => relation === "editor" });
  await assert.rejects(change(alice, "owner", "editor"), /grant failed/);
  assert.deepEqual(roles(alice), ["owner"]);
  assert.deepEqual(calls, ["revoke alice owner", "grant alice editor", "grant alice owner"]);
});

test("a failed revoke leaves the subject with the new role rather than no access", async () => {
  const { change, roles } = shareRecord({ failRevoke: true });
  await assert.rejects(change(bob, "viewer", "editor"), /revoke failed/);
  assert.deepEqual(roles(bob), ["viewer", "editor"]);
});

test("the fallback never restores a role the subject did not hold", async () => {
  const { change, roles, calls } = shareRecord({ owners: [alice, dan], listDirect: true, failGrant: () => true });
  await assert.rejects(change(carol, "owner", "viewer"), /grant failed/);
  assert.deepEqual(roles(carol), []);
  assert.deepEqual(calls, ["grant carol viewer"]);
});

test("an adapter's atomic role change replaces separate grant and revoke calls", async () => {
  const { change, roles, calls } = shareRecord({ atomic: true });
  assert.equal((await change(bob, "viewer", "editor")).status, 204);
  assert.equal((await change(alice, "owner", "viewer")).status, 409);
  assert.deepEqual(roles(bob), ["editor"]);
  assert.deepEqual(roles(alice), ["owner"]);
  assert.deepEqual(calls, ["change bob viewer editor", "change alice owner viewer"]);
});

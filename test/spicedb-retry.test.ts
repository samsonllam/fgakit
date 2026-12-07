import assert from "node:assert/strict";
import { test } from "node:test";
import type { v1 } from "@authzed/authzed-node";
import { createSpiceDbAdapter } from "@fgakit/spicedb";

type Client = Parameters<typeof createSpiceDbAdapter>[0];
/** A gRPC status code and the ErrorInfo reason SpiceDB 1.56.2 sends with it. */
type Failure = readonly [code: number, reason?: string];
const preconditionFailed: Failure = [9, "ERROR_REASON_WRITE_OR_DELETE_PRECONDITION_FAILURE"];
const serializationFailure: Failure = [10, "ERROR_REASON_SERIALIZATION_FAILURE"];
const abortedWithoutReason: Failure = [10];
const preconditionFailedWithoutReason: Failure = [9];
const alreadyExists: Failure = [6, "ERROR_REASON_ATTEMPT_TO_RECREATE_RELATIONSHIP"];
const unknownRelation: Failure = [9, "ERROR_REASON_UNKNOWN_RELATION_OR_PERMISSION"];
const readOnly: Failure = [10, "ERROR_REASON_SERVICE_READ_ONLY"];
const unavailable: Failure = [14];
const names = { viewer: { relation: "direct_viewer", permission: "viewer" }, owner: { relation: "direct_owner", permission: "owner" } };
const folder = { type: "folder", id: "plans" };
const alice = { type: "user", id: "alice" };

const field = (tag: number, bytes: Buffer) =>
  Buffer.concat([Buffer.from([tag, ...(bytes.length < 128 ? [bytes.length] : [bytes.length & 127 | 128, bytes.length >> 7])]), bytes]);
/**
 * The serialized google.rpc.Status that grpc-js puts in the grpc-status-details-bin trailer: the code, then the
 * message, then the ErrorInfo. Like SpiceDB's, the message quotes an object ID, here one that looks like a reason.
 */
function statusDetails(code: number, reason: string) {
  const info = Buffer.concat([field(0x0a, Buffer.from(reason)), field(0x12, Buffer.from("authzed.com")),
    field(0x1a, Buffer.from("\n\x02id\x12\x0eERROR_REASON_Q")),
    // SpiceDB's FAILED_PRECONDITION details run past 127 bytes, so the length of the ErrorInfo takes two bytes.
    ...(code === 9 ? [field(0x1a, Buffer.concat([field(0x0a, Buffer.from("precondition")), field(0x12, Buffer.alloc(120, "x"))]))] : [])]);
  const any = Buffer.concat([field(0x0a, Buffer.from("type.googleapis.com/google.rpc.ErrorInfo")), field(0x12, info)]);
  return Buffer.concat([Buffer.from([0x08, code]), field(0x12, Buffer.from("failed for `folder:ERROR_REASON_Q`")), field(0x1a, any)]);
}

/**
 * A SpiceDB holding these user IDs per relation on the folder, whose writes fail with the given errors in
 * turn and then succeed. A write changes no rows; `afterWrite` stands in for what other requests did.
 */
function spicedb(rows: Record<string, string[]>, failures: Failure[], afterWrite?: () => void) {
  const writes: v1.WriteRelationshipsRequest[] = [];
  let reads = 0;
  const client = {
    async readRelationships({ relationshipFilter }: v1.ReadRelationshipsRequest) {
      reads++;
      return Object.entries(rows).flatMap(([relation, ids]) => relation === relationshipFilter?.optionalRelation
        ? ids.map((id) => ({ relationship: {
          resource: { objectType: folder.type, objectId: folder.id }, relation,
          subject: { object: { objectType: "user", objectId: id }, optionalRelation: "" },
        } })) : []);
    },
    async writeRelationships(request: v1.WriteRelationshipsRequest) {
      writes.push(request);
      const failure = failures.shift();
      afterWrite?.();
      if (!failure) return {};
      const [code, reason] = failure;
      const details = reason ? [statusDetails(code, reason)] : [];
      throw Object.assign(new Error(`gRPC status ${code}`), { code, metadata: { get: (key: string) => key === "grpc-status-details-bin" ? details : [] } });
    },
  } as unknown as Client;
  return {
    adapter: createSpiceDbAdapter(client, { roles: { folder: names } }),
    writes,
    reads: () => reads,
    /** Per write, the user each precondition required to still hold a relation. */
    required: () => writes.map(({ optionalPreconditions }) =>
      optionalPreconditions.map(({ filter }) => `${filter?.optionalRelation}@${filter?.optionalSubjectFilter?.optionalSubjectId}`)),
    updates: () => writes.map(({ updates }) => updates.length),
  };
}

type Db = ReturnType<typeof spicedb>;
const removeOwner = (db: Db) => db.adapter.revoke(alice, "owner", folder, { preserveOwner: true });
const demoteOwner = (db: Db) => db.adapter.changeRole(alice, "owner", "viewer", folder, { preserveOwner: true });
const owners = (...ids: string[]) => ({ direct_owner: ids });

for (const [name, act, done] of [["removal", removeOwner, "revoked"], ["demotion", demoteOwner, "changed"]] as const) {
  test(`SpiceDB owner ${name} reads the owners again and retries after a conflicting write`, async () => {
    for (const failure of [serializationFailure, abortedWithoutReason, preconditionFailed, preconditionFailedWithoutReason]) {
      const db = spicedb(owners("alice", "bob"), [failure]);
      assert.equal(await act(db), done);
      assert.equal(db.reads(), 2);
      assert.deepEqual(db.required(), [["direct_owner@bob"], ["direct_owner@bob"]]);
    }
  });

  test(`SpiceDB owner ${name} guards the retry with the owners it read again`, async () => {
    const replaced = owners("alice", "bob");
    const db = spicedb(replaced, [serializationFailure], () => { replaced.direct_owner = ["alice", "carol"]; });
    assert.equal(await act(db), done);
    assert.deepEqual(db.required(), [["direct_owner@bob"], ["direct_owner@carol"]]);

    const left = owners("alice", "bob");
    const alone = spicedb(left, [serializationFailure], () => { left.direct_owner = ["alice"]; });
    assert.equal(await act(alone), "last-owner");
    assert.equal(alone.writes.length, 1);
  });

  test(`SpiceDB owner ${name} gives up with a conflict, not a throw or a last-owner refusal, after three conflicts`, async () => {
    for (const failures of [
      [serializationFailure, serializationFailure, serializationFailure],
      [preconditionFailed, preconditionFailed, preconditionFailed],
      [preconditionFailed, abortedWithoutReason, serializationFailure],
    ]) {
      const db = spicedb(owners("alice", "bob"), [...failures, serializationFailure]);
      assert.equal(await act(db), "conflict");
      assert.equal(db.reads(), 3);
      assert.equal(db.writes.length, 3);
    }
  });

  test(`SpiceDB owner ${name} throws an error that is not a write conflict, without retrying`, async () => {
    // A read-only datastore and an unknown relation share their status codes with the two conflicts.
    for (const failure of [readOnly, unknownRelation, unavailable]) {
      const db = spicedb(owners("alice", "bob"), [failure, failure, failure]);
      await assert.rejects(act(db), { code: failure[0] });
      assert.equal(db.writes.length, 1);
    }
  });
}

test("SpiceDB keeps an existing target role through conflicts and still guards the owner", async () => {
  const both = () => ({ direct_owner: ["alice", "bob"], direct_viewer: ["alice"] });
  const kept = ["direct_owner@bob", "direct_viewer@alice"];

  // An aborted delete-only write is repeated as it was.
  const aborted = spicedb(both(), [alreadyExists, serializationFailure]);
  assert.equal(await demoteOwner(aborted), "changed");
  assert.deepEqual(aborted.updates(), [2, 1, 1]);
  assert.deepEqual(aborted.required(), [["direct_owner@bob"], kept, kept]);

  // A failed precondition may mean the target is gone, so the next attempt creates it again.
  const gone = spicedb(both(), [alreadyExists, preconditionFailed]);
  assert.equal(await demoteOwner(gone), "changed");
  assert.deepEqual(gone.updates(), [2, 1, 2]);

  // Finding the target there is not an attempt: the adapter still gives up after three conflicts.
  const refused = spicedb(both(), [alreadyExists, serializationFailure, serializationFailure, serializationFailure]);
  assert.equal(await demoteOwner(refused), "conflict");
  assert.deepEqual(refused.updates(), [2, 1, 1, 1]);
  assert.deepEqual(refused.required().slice(1), [kept, kept, kept]);

  // ALREADY_EXISTS from the delete-only write is an error, not another round.
  const broken = spicedb(both(), [alreadyExists, alreadyExists, alreadyExists]);
  await assert.rejects(demoteOwner(broken), { code: 6 });
  assert.equal(broken.writes.length, 2);
});

test("SpiceDB retries a conflicting role change that removes no owner, and gives up after three conflicts", async () => {
  const promote = (db: Db) => db.adapter.changeRole(alice, "viewer", "owner", folder, { preserveOwner: false });
  const once = spicedb(owners("bob"), [serializationFailure]);
  assert.equal(await promote(once), "changed");
  assert.equal(once.writes.length, 2);

  const always = spicedb(owners("bob"), [serializationFailure, serializationFailure, serializationFailure, serializationFailure]);
  assert.equal(await promote(always), "conflict");
  assert.equal(always.writes.length, 3);
  assert.equal(always.reads(), 0);

  // The same holds for an owner demotion of someone who is not an owner.
  const notOwner = spicedb(owners("bob"), [serializationFailure, serializationFailure, serializationFailure, serializationFailure]);
  assert.equal(await demoteOwner(notOwner), "conflict");
  assert.equal(notOwner.writes.length, 3);

  // An error that is not a conflict is still thrown at once.
  const down = spicedb(owners("bob"), [unavailable, unavailable]);
  await assert.rejects(promote(down), { code: 14 });
  assert.equal(down.writes.length, 1);
});

import { v1 } from "@authzed/authzed-node";
import { isRefPart, subjectKey, type ObjectRef, type SubjectRef } from "@fgakit/core";

type Client = Pick<ReturnType<typeof v1.NewClient>["promises"],
  "checkPermission" | "readRelationships" | "lookupSubjects" | "writeRelationships">;
type RoleMapping = { relation: string; permission: string };
type RoleMappings = Readonly<Record<string, Readonly<Record<string, RoleMapping>>>>;
const consistency = v1.Consistency.create({ requirement: { oneofKind: "fullyConsistent", fullyConsistent: true } });
const grpc = { alreadyExists: 6, preconditionFailed: 9, aborted: 10 };
const hasCode = (error: unknown, code: number) =>
  !!error && typeof error === "object" && "code" in error && error.code === code;

/** The reason in the google.rpc.ErrorInfo that SpiceDB attaches to a gRPC error, if it attached one. */
function errorReason(error: unknown) {
  const metadata = error && typeof error === "object" && "metadata" in error ? error.metadata : null;
  if (!metadata || typeof metadata !== "object" || !("get" in metadata) || typeof metadata.get !== "function") return undefined;
  const details: unknown = metadata.get("grpc-status-details-bin");
  for (const value of Array.isArray(details) ? details : []) {
    // The status message comes first and can quote an object ID that looks like a reason, so match the reason
    // only as the first field of the ErrorInfo: its type URL, then the tag and length of the value and the reason.
    const reason = value instanceof Uint8Array && new TextDecoder("latin1").decode(value)
      .match(/google\.rpc\.ErrorInfo\x12[^]{1,3}?\n[^](ERROR_REASON_[A-Z_]+)/);
    if (reason) return reason[1];
  }
}

/**
 * Whether a write failed because of a concurrent one, having written nothing. Either a precondition no longer
 * held, or SpiceDB answered ABORTED for a serialization failure it ran out of retries for, which can happen
 * while the precondition still holds. Without a reason both codes count: MySQL's ABORTED has none, nor has the
 * FAILED_PRECONDITION for a schema that changed during the write. The same codes with another reason, such as
 * an unknown relation or a read-only datastore, are errors and not conflicts.
 */
function conflicted(error: unknown) {
  const expected = hasCode(error, grpc.preconditionFailed) ? "ERROR_REASON_WRITE_OR_DELETE_PRECONDITION_FAILURE"
    : hasCode(error, grpc.aborted) ? "ERROR_REASON_SERIALIZATION_FAILURE" : null;
  if (!expected) return false;
  const reason = errorReason(error);
  return !reason || reason === expected;
}

function objectRef(object: ObjectRef) {
  return { objectType: object.type, objectId: object.id };
}

function spiceSubject(subject: SubjectRef) {
  return { object: objectRef(subject), optionalRelation: subject.relation ?? "" };
}

function subjectRef(subject?: v1.SubjectReference): SubjectRef | null {
  const object = subject?.object;
  if (!object || !isRefPart(object.objectType) || !isRefPart(object.objectId)) return null;
  return subject.optionalRelation
    ? { type: object.objectType, id: object.objectId, relation: subject.optionalRelation }
    : { type: object.objectType, id: object.objectId };
}

function filter(object: ObjectRef, relation?: string) {
  return v1.RelationshipFilter.create({ resourceType: object.type, optionalResourceId: object.id, optionalRelation: relation });
}

export function createSpiceDbAdapter(client: Client, { roles = {} }: { roles?: RoleMappings } = {}) {
  const mappings = new Map(Object.entries(roles).map(([type, byRole]) => {
    const forward = new Map(Object.entries(byRole));
    const reverse = new Map([...forward].map(([role, names]) => [names.relation, role]));
    if (forward.size !== reverse.size) throw new Error(`SpiceDB role mappings for ${type} must have distinct relations`);
    return [type, { forward, reverse }];
  }));
  const mapping = (object: ObjectRef, role: string) => mappings.get(object.type)?.forward.get(role);
  const checkName = (object: ObjectRef, role: string) => mapping(object, role)?.permission ?? role;
  const writeName = (object: ObjectRef, role: string) => mapping(object, role)?.relation ?? role;

  async function read(object: ObjectRef, relation?: string) {
    const rows = await client.readRelationships(v1.ReadRelationshipsRequest.create({ relationshipFilter: filter(object, relation), consistency }));
    return rows.flatMap(({ relationship }) => relationship ? [relationship] : []);
  }

  async function write(subject: SubjectRef, relation: string, object: ObjectRef,
    operation: v1.RelationshipUpdate_Operation, optionalPreconditions: v1.Precondition[] = []) {
    await writeAll(object, subject, [[relation, operation]], optionalPreconditions);
  }

  async function writeAll(object: ObjectRef, subject: SubjectRef,
    updates: [string, v1.RelationshipUpdate_Operation][], optionalPreconditions: v1.Precondition[] = []) {
    await client.writeRelationships(v1.WriteRelationshipsRequest.create({
      optionalPreconditions,
      updates: updates.map(([relation, operation]) => ({
        operation, relationship: { resource: objectRef(object), relation, subject: spiceSubject(subject) },
      })),
    }));
  }

  /** A precondition that the exact subject still holds this relation on the object. */
  function holds(object: ObjectRef, relation: string, ref: SubjectRef) {
    return v1.Precondition.create({
      operation: v1.Precondition_Operation.MUST_MATCH,
      filter: {
        ...filter(object, relation),
        optionalSubjectFilter: {
          subjectType: ref.type, optionalSubjectId: ref.id,
          optionalRelation: { relation: ref.relation ?? "" },
        },
      },
    });
  }

  /**
   * Find a replacement owner for a guarded removal. Returns null when there is nothing to protect,
   * "last-owner" when the subject is the only unconditional direct owner, or a precondition otherwise.
   */
  async function ownerGuard(subject: SubjectRef, relation: string, object: ObjectRef) {
    const target = subjectKey(subject);
    const owners = await read(object, relation);
    if (!owners.some((row) => {
      const ref = subjectRef(row.subject);
      return ref && subjectKey(ref) === target;
    })) return null;
    const alternate = owners.flatMap((row) => {
      const ref = subjectRef(row.subject);
      return ref && subjectKey(ref) !== target && !row.optionalCaveat && !row.optionalExpiresAt ? [ref] : [];
    })[0];
    if (!alternate) return "last-owner" as const;
    // Recheck the exact alternate in the same transaction as the deletion.
    return holds(object, relation, alternate);
  }

  return {
    async check(subject: SubjectRef, relation: string, object: ObjectRef) {
      const result = await client.checkPermission(v1.CheckPermissionRequest.create({
        consistency, permission: checkName(object, relation), resource: objectRef(object), subject: spiceSubject(subject),
      }));
      return result.permissionship === v1.CheckPermissionResponse_Permissionship.HAS_PERMISSION;
    },
    async grant(subject: SubjectRef, relation: string, object: ObjectRef) {
      // Do not overwrite an existing caveat or expiration while making grants idempotent.
      try {
        await write(subject, writeName(object, relation), object, v1.RelationshipUpdate_Operation.CREATE);
      } catch (error) {
        if (!hasCode(error, grpc.alreadyExists)) throw error;
      }
    },
    async revoke(subject: SubjectRef, relation: string, object: ObjectRef, { preserveOwner }: { preserveOwner: boolean }) {
      const direct = writeName(object, relation);
      const remove = (preconditions?: v1.Precondition[]) => write(subject, direct, object, v1.RelationshipUpdate_Operation.DELETE, preconditions);
      if (!preserveOwner && direct !== writeName(object, "owner")) {
        await remove();
        return "revoked" as const;
      }

      for (let attempt = 0; attempt < 3; attempt++) {
        const guard = await ownerGuard(subject, direct, object);
        if (!guard) return "revoked" as const;
        if (guard === "last-owner") return guard;
        try {
          await remove([guard]);
          return "revoked" as const;
        } catch (error) {
          if (!conflicted(error)) throw error;
        }
      }
      // Every attempt conflicted with a concurrent write. Refuse the removal; nothing was written.
      return "last-owner" as const;
    },
    /** Creates the new relationship and deletes the old one in one SpiceDB write. */
    async changeRole(subject: SubjectRef, from: string, to: string, object: ObjectRef, { preserveOwner }: { preserveOwner: boolean }) {
      const fromRelation = writeName(object, from);
      const toRelation = writeName(object, to);
      const guarded = preserveOwner || fromRelation === writeName(object, "owner");
      const { CREATE, DELETE } = v1.RelationshipUpdate_Operation;
      let keepExisting = false;
      let conflicts = 0;
      for (;;) {
        const guard = guarded ? await ownerGuard(subject, fromRelation, object) : null;
        if (guard === "last-owner") return guard;
        const preconditions = guard ? [guard] : [];
        try {
          if (keepExisting) {
            // Keep an existing target relationship unchanged (including any caveat), but only delete
            // the old role while the target still exists.
            await writeAll(object, subject, [[fromRelation, DELETE]], [...preconditions, holds(object, toRelation, subject)]);
          } else {
            await writeAll(object, subject, [[toRelation, CREATE], [fromRelation, DELETE]], preconditions);
          }
          return "changed" as const;
        } catch (error) {
          if (!keepExisting && hasCode(error, grpc.alreadyExists)) {
            keepExisting = true;
            continue;
          }
          if (!conflicted(error)) throw error;
          if (++conflicts === 3) {
            // Refuse an owner demotion that keeps conflicting with concurrent writes; nothing was written.
            if (guard) return "last-owner" as const;
            throw error;
          }
          // A failed precondition may mean the target relationship is gone, so try to create it again.
          if (hasCode(error, grpc.preconditionFailed)) keepExisting = false;
        }
      }
    },
    async listDirectGrants(object: ObjectRef) {
      const names = mappings.get(object.type);
      return (await read(object)).flatMap((row) => {
        const subject = subjectRef(row.subject);
        const role = names?.reverse.get(row.relation);
        if (!subject || row.optionalCaveat || (names?.forward.has(row.relation) && !role)) return [];
        return [{ subject, relation: role ?? row.relation }];
      });
    },
    async listSubjects(object: ObjectRef, relation: string, types: readonly string[]) {
      const results = await Promise.all([...new Set(types)].map(async (value) => {
        const [type, userset] = value.split("#");
        const rows = await client.lookupSubjects(v1.LookupSubjectsRequest.create({
          consistency, resource: objectRef(object), permission: checkName(object, relation),
          subjectObjectType: type, optionalSubjectRelation: userset,
        }));
        return rows.map((row) => ({
          type, userset, id: row.subject?.subjectObjectId ?? row.subjectObjectId,
          permissionship: row.subject?.permissionship ?? row.permissionship,
        }));
      }));
      const subjects = new Map<string, SubjectRef>();
      let incomplete = false;
      for (const { type, userset, id, permissionship } of results.flat()) {
        if (!isRefPart(id) || permissionship !== v1.LookupPermissionship.HAS_PERMISSION) {
          incomplete = true;
          continue;
        }
        const subject = userset ? { type, id, relation: userset } : { type, id };
        subjects.set(subjectKey(subject), subject);
      }
      return { subjects: [...subjects.values()], incomplete };
    },
  };
}

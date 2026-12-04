import { v1 } from "@authzed/authzed-node";
import { isRefPart, subjectKey, type ObjectRef, type SubjectRef } from "@fgakit/core";

type Client = Pick<ReturnType<typeof v1.NewClient>["promises"],
  "checkPermission" | "readRelationships" | "lookupSubjects" | "writeRelationships">;
type RoleMapping = { relation: string; permission: string };
type RoleMappings = Readonly<Record<string, Readonly<Record<string, RoleMapping>>>>;
const consistency = v1.Consistency.create({ requirement: { oneofKind: "fullyConsistent", fullyConsistent: true } });
const grpc = { alreadyExists: 6, preconditionFailed: 9 };
const hasCode = (error: unknown, code: number) =>
  !!error && typeof error === "object" && "code" in error && error.code === code;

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
    await client.writeRelationships(v1.WriteRelationshipsRequest.create({
      optionalPreconditions,
      updates: [{ operation, relationship: { resource: objectRef(object), relation, subject: spiceSubject(subject) } }],
    }));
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

      const target = subjectKey(subject);
      for (let attempt = 0; ; attempt++) {
        const owners = await read(object, direct);
        if (!owners.some((row) => {
          const ref = subjectRef(row.subject);
          return ref && subjectKey(ref) === target;
        })) return "revoked" as const;
        const alternate = owners.find((row) => {
          const ref = subjectRef(row.subject);
          return ref && subjectKey(ref) !== target && !row.optionalCaveat && !row.optionalExpiresAt;
        })?.subject;
        if (!alternate?.object) return "last-owner" as const;

        // Recheck the exact alternate in the same transaction as the deletion.
        const hasAlternate = v1.Precondition.create({
          operation: v1.Precondition_Operation.MUST_MATCH,
          filter: {
            ...filter(object, direct),
            optionalSubjectFilter: {
              subjectType: alternate.object.objectType, optionalSubjectId: alternate.object.objectId,
              optionalRelation: { relation: alternate.optionalRelation },
            },
          },
        });
        try {
          await remove([hasAlternate]);
          return "revoked" as const;
        } catch (error) {
          if (attempt >= 2 || !hasCode(error, grpc.preconditionFailed)) throw error;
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

import {
  objectKey, parseObject, parseSubjectKey, subjectKey, subjectType,
  type AccessExplanation, type AccessStep, type ObjectRef, type SubjectRef,
} from "@fgakit/core";
import type { AuthzAdapter } from "@fgakit/server";
import { roles } from "./mini-drive.ts";

type Tuple = { user: string; relation: string; object: string };

const resources = new Set(["workspace", "folder", "doc"]);
const grantable = ["user", "group#member", "agent"];
const key = ({ user, relation, object }: Tuple) => `${object}#${relation}@${user}`;

function resource(object: ObjectRef) {
  if (!resources.has(object.type)) throw new Error(`Mini Drive has no ${object.type} resources`);
}

function role(relation: string) {
  if (!(roles as readonly string[]).includes(relation)) throw new Error(`Mini Drive has no ${relation} role`);
}

/**
 * Stands in for OpenFGA in the browser preview. It knows only Mini Drive's model in src/openfga.ts: viewer, editor
 * and owner on a workspace, folder or doc pass down to its children through `parent`, `can_read` means any of
 * them, and a role goes to a user, an AI agent or a group's members. No method awaits, so a write and the owner
 * check before it happen together, as under the OpenFGA adapter's owner lock.
 * test/preview-parity.test.ts requires the same answers from this and from OpenFGA.
 */
export function createMemoryEngine(seed: readonly Tuple[]) {
  // Ordered like OpenFGA's reads: a tuple that is deleted and written again moves to the end.
  const tuples = new Map(seed.map((tuple) => [key(tuple), tuple]));

  function read(object: ObjectRef, relation?: string) {
    const target = objectKey(object);
    return [...tuples.values()].filter((tuple) => tuple.object === target && (!relation || tuple.relation === relation));
  }

  /** Every path that gives `user` the relation, ordered from the subject to the object, in OpenFGA's tracing order. */
  function trace(user: string, relation: string, object: ObjectRef): AccessStep[][] {
    if (relation === "can_read") {
      return roles.flatMap((held) => trace(user, held, object)
        .map((path): AccessStep[] => [...path, { object, relation, kind: "computed" }]));
    }
    role(relation);
    const paths: AccessStep[][] = [];
    for (const tuple of read(object, relation)) {
      const granted: AccessStep = { object, relation, kind: "direct" };
      if (tuple.user === user) {
        paths.push([granted]);
        continue;
      }
      const userset = parseSubjectKey(tuple.user);
      if (userset?.relation !== "member") continue;
      const group = { type: userset.type, id: userset.id };
      if (read(group, "member").some((member) => member.user === user)) {
        paths.push([{ object: group, relation: "member", kind: "direct" }, granted]);
      }
    }
    for (const tuple of read(object, "parent")) {
      for (const path of trace(user, relation, parseObject(tuple.user)!)) {
        paths.push([...path, { object, relation, kind: "inherited", viaRelation: "parent" }]);
      }
    }
    return paths;
  }

  /** Like an OpenFGA write, refuse a tuple the model does not allow. */
  function allowed(subject: SubjectRef, relation: string, object: ObjectRef): Tuple {
    resource(object);
    role(relation);
    if (!grantable.includes(subjectType(subject))) throw new Error(`Mini Drive cannot grant roles to ${subjectType(subject)}`);
    return { user: subjectKey(subject), relation, object: objectKey(object) };
  }

  function write(tuple: Tuple) {
    if (!tuples.has(key(tuple))) tuples.set(key(tuple), tuple);
  }

  /** Whether the user is the only direct holder of the relation, so removing it would leave none. */
  function onlyHolder(user: string, relation: string, object: ObjectRef) {
    const holders = read(object, relation).map((tuple) => tuple.user);
    return holders.includes(user) && holders.every((holder) => holder === user);
  }

  return {
    async check(subject: SubjectRef, relation: string, object: ObjectRef) {
      resource(object);
      return trace(subjectKey(subject), relation, object).length > 0;
    },
    async grant(subject: SubjectRef, relation: string, object: ObjectRef) {
      write(allowed(subject, relation, object));
    },
    async revoke(subject: SubjectRef, relation: string, object: ObjectRef, { preserveOwner }: { preserveOwner: boolean }) {
      resource(object);
      const user = subjectKey(subject);
      if ((preserveOwner || relation === "owner") && onlyHolder(user, relation, object)) return "last-owner" as const;
      tuples.delete(key({ user, relation, object: objectKey(object) }));
      return "revoked" as const;
    },
    async changeRole(subject: SubjectRef, from: string, to: string, object: ObjectRef, { preserveOwner }: { preserveOwner: boolean }) {
      const next = allowed(subject, to, object);
      const { user } = next;
      if ((preserveOwner || from === "owner") && onlyHolder(user, from, object)) return "last-owner" as const;
      tuples.delete(key({ user, relation: from, object: next.object }));
      write(next);
      return "changed" as const;
    },
    async listDirectGrants(object: ObjectRef) {
      resource(object);
      return read(object).flatMap(({ user, relation }) => {
        const subject = parseSubjectKey(user);
        return subject ? [{ subject, relation }] : [];
      });
    },
    async listSubjects(object: ObjectRef, relation: string, types: readonly string[]) {
      resource(object);
      // Anyone with access appears in some tuple: as a grantee, or as a member of a group that is one.
      const candidates = new Map<string, SubjectRef>();
      for (const { user } of tuples.values()) {
        const subject = parseSubjectKey(user);
        if (subject && grantable.includes(subjectType(subject))) candidates.set(user, subject);
      }
      const subjects = [...new Set(types)].flatMap((type) => [...candidates.entries()]
        .filter(([user, subject]) => subjectType(subject) === type && trace(user, relation, object).length > 0)
        .map(([, subject]) => subject));
      return { subjects, incomplete: false };
    },
    async explain(subject: SubjectRef, relation: string, object: ObjectRef): Promise<AccessExplanation> {
      resource(object);
      const paths = trace(subjectKey(subject), relation, object);
      if (!paths.length) return { allowed: false, paths: [], incomplete: false };
      // The OpenFGA tracer stops after five paths and marks the explanation incomplete.
      return { allowed: true, paths: paths.slice(0, 5), incomplete: paths.length > 5 };
    },
  } satisfies AuthzAdapter;
}

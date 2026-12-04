import {
  ClientWriteRequestOnDuplicateWrites, ClientWriteRequestOnMissingDeletes, ConsistencyPreference,
  type OpenFgaClient,
} from "@openfga/sdk";
import { objectKey, parseSubjectKey, subjectKey, type ObjectRef, type SubjectRef } from "@fgakit/core";
import { createExplain } from "./explain.js";

export type OwnerLock = <T>(object: ObjectRef, work: () => Promise<T>) => Promise<T>;

/** Use one instance per store in a single process. Distributed hosts must supply a shared lock. */
export function createInProcessOwnerLock(): OwnerLock {
  const pending = new Map<string, Promise<void>>();
  return async (object, work) => {
    const key = objectKey(object);
    const previous = pending.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    pending.set(key, current);
    await previous;
    try {
      return await work();
    } finally {
      release();
      if (pending.get(key) === current) pending.delete(key);
    }
  };
}

type Options = {
  ownerLock?: OwnerLock;
  /** Set only to match the server. Omit when that server can silently cut off at a deadline. */
  listUsers?: { deadlineDisabled: true; maxResults: number };
  /** Required to trace and check against the same immutable model. */
  explanations?: { authorizationModelId: string };
};

const consistency = ConsistencyPreference.HigherConsistency;

export function createOpenFgaAdapter(client: OpenFgaClient, options: Options = {}) {
  const modelId = options.explanations?.authorizationModelId;
  const modelOptions = modelId ? { authorizationModelId: modelId } : {};
  function tuple(subject: SubjectRef, relation: string, object: ObjectRef) {
    return { user: subjectKey(subject), relation, object: objectKey(object) };
  }

  async function* read(object: ObjectRef, relation?: string) {
    let continuationToken: string | undefined;
    do {
      const page = await client.read({ object: objectKey(object), relation }, { consistency, continuationToken });
      yield* page.tuples;
      continuationToken = page.continuation_token;
    } while (continuationToken);
  }

  async function remove(subject: SubjectRef, relation: string, object: ObjectRef) {
    await client.deleteTuples([tuple(subject, relation, object)], { ...modelOptions,
      conflict: { onMissingDeletes: ClientWriteRequestOnMissingDeletes.Ignore },
    });
    return "revoked" as const;
  }

  return {
    ...(modelId ? { explain: createExplain(client, modelId) } : {}),
    async check(subject: SubjectRef, relation: string, object: ObjectRef) {
      const result = await client.check(tuple(subject, relation, object), { consistency, ...modelOptions });
      return result.allowed === true;
    },
    async grant(subject: SubjectRef, relation: string, object: ObjectRef) {
      await client.writeTuples([tuple(subject, relation, object)], { ...modelOptions,
        conflict: { onDuplicateWrites: ClientWriteRequestOnDuplicateWrites.Ignore },
      });
    },
    async revoke(subject: SubjectRef, relation: string, object: ObjectRef, { preserveOwner }: { preserveOwner: boolean }) {
      if (!preserveOwner && relation !== "owner") return remove(subject, relation, object);
      const { ownerLock } = options;
      if (!ownerLock) throw new Error("Owner revocation requires a shared owner lock");
      return ownerLock(object, async () => {
        const target = subjectKey(subject);
        let ownsDirectly = false;
        let anotherOwner = false;
        for await (const { key } of read(object, relation)) {
          if (key.user === target) ownsDirectly = true;
          else if (!key.condition && parseSubjectKey(key.user)) anotherOwner = true;
        }
        if (!ownsDirectly) return "revoked";
        if (!anotherOwner) return "last-owner";
        return remove(subject, relation, object);
      });
    },
    async listDirectGrants(object: ObjectRef) {
      const result = [];
      for await (const { key } of read(object)) {
        const subject = parseSubjectKey(key.user);
        if (subject) result.push({ subject, relation: key.relation });
      }
      return result;
    },
    async listSubjects(object: ObjectRef, relation: string, types: readonly string[]) {
      const results = await Promise.all([...new Set(types)].map(async (value) => {
        const [type, filterRelation] = value.split("#");
        return client.listUsers({
          object, relation,
          user_filters: [filterRelation ? { type, relation: filterRelation } : { type }],
        }, { consistency, ...modelOptions });
      }));
      const users = results.flatMap(({ users }) => users);
      const subjects = [];
      for (const value of users) {
        const ref = value.object ?? value.userset;
        if (ref && parseSubjectKey(subjectKey(ref))) subjects.push(ref);
      }
      const known = options.listUsers;
      const incomplete = !known || users.length !== subjects.length ||
        (known.maxResults > 0 && results.some(({ users }) => users.length >= known.maxResults));
      return { subjects, incomplete };
    },
  };
}

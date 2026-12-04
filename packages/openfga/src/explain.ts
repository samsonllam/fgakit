import { ConsistencyPreference, type OpenFgaClient, type TypeDefinition, type Userset } from "@openfga/sdk";
import { objectKey, parseSubjectKey, subjectKey, type AccessExplanation, type AccessStep, type ObjectRef, type SubjectRef } from "@fgakit/core";

type State = { object: ObjectRef; relation: string };
const limits = { work: 128, pages: 24, depth: 16, paths: 5 };
const consistency = ConsistencyPreference.HigherConsistency;

export function createExplain(client: OpenFgaClient, authorizationModelId: string) {
  let definitions: Promise<Map<string, TypeDefinition>> | undefined;
  function loadModel() {
    return definitions ??= client.readAuthorizationModel({ authorizationModelId }).then(({ authorization_model }) => {
      if (!authorization_model) throw new Error("OpenFGA did not return the requested model");
      return new Map(authorization_model.type_definitions.map((type) => [type.type, type]));
    }).catch((error: unknown) => {
      definitions = undefined;
      throw error;
    });
  }

  return async (subject: SubjectRef, relation: string, object: ObjectRef): Promise<AccessExplanation> => {
    const user = subjectKey(subject);
    const { allowed } = await client.check({ user, object: objectKey(object), relation }, {
      authorizationModelId, consistency,
    });
    if (!allowed) return { allowed: false, paths: [], incomplete: false };

    const model = await loadModel();
    const paths: AccessStep[][] = [];
    const uniquePaths = new Set<string>();
    const active = new Set<string>();
    let incomplete = false;
    let work = limits.work;
    let pages = limits.pages;
    let stopped = false;

    function addPath(path: AccessStep[]) {
      const ordered = [...path].reverse();
      const key = JSON.stringify(ordered);
      if (uniquePaths.has(key)) return;
      if (paths.length === limits.paths) {
        incomplete = stopped = true;
        return;
      }
      uniquePaths.add(key);
      paths.push(ordered);
    }

    async function follow(state: State, tail: AccessStep[]) {
      if (stopped) return;
      if (tail.length >= limits.depth) {
        incomplete = true;
        return;
      }
      const key = `${objectKey(state.object)}#${state.relation}`;
      if (active.has(key)) return;
      active.add(key);
      try {
        const type = model.get(state.object.type);
        const rewrite = type?.relations && Object.hasOwn(type.relations, state.relation) ? type.relations[state.relation] : undefined;
        if (rewrite) await trace(state, rewrite, tail);
        else incomplete = true;
      } finally {
        active.delete(key);
      }
    }

    async function* read(state: State, relation: string) {
      const types = model.get(state.object.type)?.metadata?.relations?.[relation]?.directly_related_user_types ?? [];
      let continuationToken: string | undefined;
      do {
        if (stopped || pages-- <= 0) {
          incomplete = stopped = true;
          return;
        }
        const page = await client.read({ object: objectKey(state.object), relation }, { consistency, continuationToken, pageSize: 50 });
        for (const { key } of page.tuples) {
          if (stopped) return;
          const ref = parseSubjectKey(key.user);
          if (!ref || key.condition) {
            incomplete = true;
            continue;
          }
          if (types.some((type) => type.type === ref.type && (type.relation || undefined) === ref.relation &&
              !type.condition && !type.wildcard)) yield ref;
        }
        continuationToken = page.continuation_token;
      } while (continuationToken);
    }

    async function trace(state: State, rewrite: Userset, tail: AccessStep[]) {
      if (stopped) return;
      if (work-- <= 0) {
        incomplete = stopped = true;
        return;
      }
      if (rewrite.union) {
        for (const child of rewrite.union.child) await trace(state, child, tail);
      } else if (rewrite.this) {
        const next: AccessStep[] = [...tail, { ...state, kind: "direct" }];
        for await (const ref of read(state, state.relation)) {
          if (subjectKey(ref) === user) addPath(next);
          else if (ref.relation) await follow({ object: { type: ref.type, id: ref.id }, relation: ref.relation }, next);
        }
      } else if (rewrite.computedUserset?.relation) {
        await follow({ object: state.object, relation: rewrite.computedUserset.relation }, [...tail, { ...state, kind: "computed" }]);
      } else if (rewrite.tupleToUserset) {
        const { tupleset, computedUserset } = rewrite.tupleToUserset;
        if (!tupleset.relation || !computedUserset.relation) {
          incomplete = true;
          return;
        }
        const next: AccessStep[] = [...tail, { ...state, kind: "inherited", viaRelation: tupleset.relation }];
        for await (const ref of read(state, tupleset.relation)) {
          if (!ref.relation) await follow({ object: ref, relation: computedUserset.relation }, next);
        }
      } else {
        // A linear path is not proof of an intersection, exclusion, or unknown rewrite.
        incomplete = true;
      }
    }

    await follow({ object, relation }, []);
    return { allowed: true, paths, incomplete: incomplete || paths.length === 0 };
  };
}

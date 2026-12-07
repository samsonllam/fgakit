import {
  isRefPart, objectKey, parseObject, parseSubjectKey, subjectKey, subjectType,
  type AccessExplanation, type AccessResult, type DirectGrant, type ObjectRef, type ShareConfig, type Subject, type SubjectRef,
} from "@fgakit/core";

export type { ObjectRef, SubjectRef } from "@fgakit/core";

export type AuthzAdapter = {
  check(subject: SubjectRef, relation: string, object: ObjectRef): Promise<boolean>;
  grant(subject: SubjectRef, relation: string, object: ObjectRef): Promise<void>;
  /**
   * Remove a direct tuple only. With preserveOwner, protect the last direct owner atomically. Return
   * "conflict" after giving up on a removal that kept conflicting with concurrent writes, with nothing changed.
   */
  revoke(
    subject: SubjectRef, relation: string, object: ObjectRef, options: { preserveOwner: boolean },
  ): Promise<"revoked" | "last-owner" | "conflict">;
  /**
   * Optional. Atomically replace the subject's direct `from` role with `to`. With preserveOwner,
   * refuse (and change nothing) when `from` is the last direct owner. Return "conflict" after giving up
   * on a change that kept conflicting with concurrent writes, with nothing changed. Without this method
   * the handler falls back to ordered grant and revoke calls with compensation.
   */
  changeRole?(
    subject: SubjectRef, from: string, to: string, object: ObjectRef, options: { preserveOwner: boolean },
  ): Promise<"changed" | "last-owner" | "conflict">;
  listDirectGrants?(object: ObjectRef): Promise<DirectGrant[]>;
  listSubjects?(object: ObjectRef, relation: string, types: readonly string[]):
    Promise<{ subjects: SubjectRef[]; incomplete: boolean }>;
  explain?(subject: SubjectRef, relation: string, object: ObjectRef): Promise<AccessExplanation>;
};

type Scope = { actor: SubjectRef; object: ObjectRef };
export type Directory = {
  resolve(subjects: readonly SubjectRef[], scope: Scope): Promise<Subject[]>;
  search(query: string, types: readonly string[], scope: Scope): Promise<Subject[]>;
};

type Parent = ObjectRef & { name?: string };
export type ShareHandlerOptions = {
  config: ShareConfig;
  getActor(request: Request): Promise<SubjectRef | null>;
  adapter: AuthzAdapter;
  directory?: Directory;
  /** Models and tenancy are host-defined. Return only ancestors that convey this exact role. */
  inheritedFrom?(object: ObjectRef, relation: string): Promise<Parent[]>;
  /** Labels for objects already present in an authorized explanation. */
  resolveExplanationObjects?(objects: readonly ObjectRef[], scope: Scope): Promise<Parent[]>;
  allowGrantTarget?(target: SubjectRef, scope: Scope): Promise<boolean>;
  basePath?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseSubject(value: unknown): SubjectRef | null {
  if (!isRecord(value)) return null;
  const { type, id, relation } = value;
  if (!isRefPart(type) || !isRefPart(id)) return null;
  if (relation === undefined) return { type, id };
  return isRefPart(relation) ? { type, id, relation } : null;
}

function send(status: number, body?: object) {
  const headers = { "cache-control": "no-store" };
  return body ? Response.json(body, { status, headers }) : new Response(null, { status, headers });
}

async function listAccess(options: ShareHandlerOptions, scope: Scope, types: readonly string[], roles: readonly string[]) {
  const { adapter, directory, inheritedFrom } = options;
  if (!adapter.listDirectGrants || !adapter.listSubjects) return send(501);
  const grantsByObject = new Map<string, Promise<DirectGrant[]>>();
  function readDirect(object: ObjectRef) {
    const key = objectKey(object);
    const existing = grantsByObject.get(key);
    if (existing) return existing;
    const grants = adapter.listDirectGrants!(object);
    grantsByObject.set(key, grants);
    return grants;
  }
  const direct = (await readDirect(scope.object))
    .filter(({ subject, relation }) => roles.includes(relation) && types.includes(subjectType(subject)));
  const rows = new Map<string, DirectGrant & { source: "direct" | "inherited"; via?: Parent }>();
  const keyFor = ({ subject, relation }: DirectGrant) => `${subjectKey(subject)}:${relation}`;
  for (const grant of direct) rows.set(`direct:${keyFor(grant)}`, { ...grant, source: "direct" });

  // OpenFGA does not expose provenance for an effective result. Only attach a named path
  // when the host declares that inheritance edge and we observe its matching direct tuple.
  const perRole = await Promise.all(roles.map(async (relation) => {
    const [effective, parents] = await Promise.all([
      adapter.listSubjects!(scope.object, relation, types),
      inheritedFrom?.(scope.object, relation) ?? [],
    ]);
    const candidates = new Map<string, Parent[]>();
    for (const via of new Map(parents.map((parent) => [objectKey(parent), parent])).values()) {
      if (objectKey(via) === objectKey(scope.object)) continue;
      for (const grant of await readDirect(via)) {
        if (grant.relation !== relation) continue;
        const key = subjectKey(grant.subject);
        const paths = candidates.get(key) ?? [];
        paths.push(via);
        candidates.set(key, paths);
      }
    }
    for (const subject of effective.subjects) {
      if (!types.includes(subjectType(subject))) continue;
      const grant = { subject, relation };
      const key = keyFor(grant);
      const paths = candidates.get(subjectKey(subject));
      if (paths?.length) {
        for (const via of paths) rows.set(`inherited:${key}:${objectKey(via)}`, { ...grant, source: "inherited", via });
      } else if (!rows.has(`direct:${key}`)) {
        rows.set(`inherited:${key}`, { ...grant, source: "inherited" });
      }
    }
    return effective.incomplete;
  }));
  const ordered = [...rows.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, row]) => row);
  const unique = [...new Map(ordered.map(({ subject }) => [subjectKey(subject), subject])).values()];
  const resolved = new Map((await directory?.resolve(unique, scope) ?? []).map((subject) => [subjectKey(subject), subject]));
  const result: AccessResult = {
    incomplete: perRole.some(Boolean),
    grants: ordered.map(({ subject, source, relation, via }) => {
      const label = resolved.get(subjectKey(subject)) ?? { ...subject, name: subjectKey(subject) };
      return source === "direct" ? { subject: label, source, relation } : { subject: label, source, relation, via };
    }),
  };
  return send(200, result);
}

/** The owner relation is guarded against removing its last direct holder. */
const ownerRelation = "owner";
/** The error code sent with 409 when an adapter refuses a removal or a role change. */
const refusals = { "last-owner": "last_owner", conflict: "conflict" } as const;
/** Any other result counts as done, as it did before adapters could return "conflict". */
const refused = (result: unknown): result is keyof typeof refusals => typeof result === "string" && Object.hasOwn(refusals, result);

async function changeRole(adapter: AuthzAdapter, subject: SubjectRef, from: string, to: string, object: ObjectRef) {
  const preserveOwner = from === ownerRelation;
  if (adapter.changeRole) return adapter.changeRole(subject, from, to, object, { preserveOwner });

  // Without an atomic adapter, never re-create a role the subject did not hold before this request.
  if (adapter.listDirectGrants) {
    const target = subjectKey(subject);
    const holds = (await adapter.listDirectGrants(object))
      .some((grant) => grant.relation === from && subjectKey(grant.subject) === target);
    if (!holds) {
      await adapter.grant(subject, to, object);
      return "changed" as const;
    }
  }
  if (preserveOwner) {
    // The guarded revoke changes nothing when it refuses. Restore ownership if the grant fails.
    const result = await adapter.revoke(subject, from, object, { preserveOwner });
    if (refused(result)) return result;
    try {
      await adapter.grant(subject, to, object);
    } catch (error) {
      try {
        await adapter.grant(subject, from, object);
      } catch (restoreError) {
        throw new AggregateError([error, restoreError], "Role change failed and the previous role was not restored");
      }
      throw error;
    }
    return "changed" as const;
  }
  // Grant first so a failed revoke leaves the subject with more access, never none.
  await adapter.grant(subject, to, object);
  // A revoke that refuses leaves the subject with both roles; say so instead of reporting the change as done.
  const result = await adapter.revoke(subject, from, object, { preserveOwner });
  return refused(result) ? result : "changed" as const;
}

export function createShareHandler(options: ShareHandlerOptions) {
  const { adapter, config, getActor, directory, allowGrantTarget } = options;
  const basePath = (options.basePath ?? "").replace(/\/$/, "");
  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(`${basePath}/`)) return send(404);
    const action = url.pathname.slice(basePath.length);
    const read = request.method === "GET" && ["/access", "/search", "/can", "/explain"].includes(action);
    const write = request.method === "POST" && ["/grant", "/revoke", "/change"].includes(action);
    if (!read && !write) return send(404);

    const actor = await getActor(request);
    if (!actor) return send(401);

    const input: unknown = write ? await request.json().catch(() => null) : null;
    const body = isRecord(input) ? input : null;
    const object = parseObject(write ? body?.object : url.searchParams.get("object"));
    if (!object || !Object.hasOwn(config, object.type)) return send(400);
    const policy = config[object.type];
    const roles = policy.roles.map(({ relation }) => relation);
    const scope = { actor, object };

    if (action === "/can") {
      const relation = url.searchParams.get("relation");
      if (!relation || ![...roles, policy.manageRelation, ...(policy.checkRelations ?? [])].includes(relation)) return send(400);
      return send(200, { allowed: await adapter.check(actor, relation, object) });
    }
    if (!(await adapter.check(actor, policy.manageRelation, object))) return send(403);
    if (action === "/explain") {
      if (!policy.explainRelations?.length || !adapter.explain) return send(501);
      const relation = url.searchParams.get("relation");
      const raw = url.searchParams.get("subject") ?? "";
      const subject = raw.length <= 512 ? parseSubjectKey(raw) : null;
      if (!relation || !policy.explainRelations.includes(relation) ||
          !subject || !policy.subjectTypes.includes(subjectType(subject))) return send(400);

      const result = await adapter.explain(subject, relation, object);
      const paths = result.allowed ? result.paths : [];
      if (!options.resolveExplanationObjects || !paths.length) return send(200, { ...result, paths });
      const refs = [...new Map(paths.flat().map(({ object: ref }) => [objectKey(ref), ref])).values()];
      const labels = new Map((await options.resolveExplanationObjects(refs, scope))
        .map((ref) => [objectKey(ref), ref.name]));
      return send(200, {
        ...result,
        paths: paths.map((path) => path.map((step) => ({
          ...step, object: { ...step.object, name: labels.get(objectKey(step.object)) ?? step.object.name },
        }))),
      });
    }
    if (action === "/access") return listAccess(options, scope, policy.subjectTypes, roles);
    if (action === "/search") {
      if (!directory) return send(501);
      const query = url.searchParams.get("q")?.trim() ?? "";
      if (query.length > 100) return send(400);
      const subjects = await directory.search(query, policy.subjectTypes, scope);
      return send(200, { subjects: subjects.filter((subject) => policy.subjectTypes.includes(subjectType(subject))).slice(0, 25) });
    }

    const subject = parseSubject(body?.subject);
    if (!subject || !policy.subjectTypes.includes(subjectType(subject))) return send(400);

    // By default an actor may only hand out, alter or remove roles up to the highest role they hold.
    // Checks are effective, so inherited roles count, and removing your own direct grant passes.
    const withinCeiling = async (roleIndex: number) => {
      if (policy.roleCeiling === false) return true;
      const checks = await Promise.all(roles.slice(roleIndex).map((role) =>
        role === policy.manageRelation || adapter.check(actor, role, object),
      ));
      return checks.some(Boolean);
    };

    if (action === "/change") {
      const from = body?.from;
      const to = body?.to;
      if (typeof from !== "string" || typeof to !== "string") return send(400);
      const fromIndex = roles.indexOf(from);
      const toIndex = roles.indexOf(to);
      if (fromIndex < 0 || toIndex < 0) return send(400);
      if (allowGrantTarget && !(await allowGrantTarget(subject, scope))) return send(403);
      if (!(await withinCeiling(Math.max(fromIndex, toIndex)))) return send(403);
      if (from === to) return send(204);
      const result = await changeRole(adapter, subject, from, to, object);
      return refused(result) ? send(409, { error: refusals[result] }) : send(204);
    }

    const relation = body?.relation;
    if (typeof relation !== "string") return send(400);
    const roleIndex = roles.indexOf(relation);
    if (roleIndex < 0) return send(400);
    if (action === "/revoke") {
      if (!(await withinCeiling(roleIndex))) return send(403);
      const result = await adapter.revoke(subject, relation, object, { preserveOwner: relation === ownerRelation });
      return refused(result) ? send(409, { error: refusals[result] }) : send(204);
    }

    if (allowGrantTarget && !(await allowGrantTarget(subject, scope))) return send(403);
    if (!(await withinCeiling(roleIndex))) return send(403);

    await adapter.grant(subject, relation, object);
    return send(204);
  };
}

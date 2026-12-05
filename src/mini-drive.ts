import { objectKey, subjectKey, subjectType, type Subject, type SubjectRef } from "@fgakit/core";
import { createShareHandler, type AuthzAdapter } from "@fgakit/server";

export const workspace = { type: "workspace", id: "studio" };
export const folder = { type: "folder", id: "marketing" };
export const document = { type: "doc", id: "brief" };
export const engineering = { type: "group", id: "eng", relation: "member" };
export const assistant = { type: "agent", id: "brief-assistant" };
export const roles = ["viewer", "editor", "owner"] as const;

/** Alice owns Studio, Marketing is in Studio, Launch brief is in Marketing, and Bob is in Engineering. */
export function seedTuples(aliceId: string, bobId: string) {
  return [
    { user: `user:${aliceId}`, relation: "owner", object: objectKey(workspace) },
    { user: objectKey(workspace), relation: "parent", object: objectKey(folder) },
    { user: objectKey(folder), relation: "parent", object: objectKey(document) },
    { user: `user:${bobId}`, relation: "member", object: objectKey(engineering) },
  ];
}

export const policy = { manageRelation: "owner", roles: roles.map((relation) => ({ relation })), subjectTypes: ["user", "group#member", "agent"], checkRelations: ["can_read"], explainRelations: roles };
const studio = { ...workspace, name: "Studio" };
const marketing = { ...folder, name: "Marketing" };
const demoObjects = new Set([workspace, folder, document].map(objectKey));

export function send(status: number, body?: object) {
  const headers = { "cache-control": "no-store" };
  return body ? Response.json(body, { status, headers }) : new Response(null, { status, headers });
}

/**
 * Mini Drive's routes under /api/demo: the share handler and the locked document. The server demo and the
 * browser preview both use this wiring and differ only in the engine and in how they know who is asking.
 */
export function createMiniDrive({ adapter, getActor, userIds }: {
  adapter: AuthzAdapter;
  getActor(request: Request): Promise<SubjectRef | null>;
  userIds: { alice: string; bob: string };
}) {
  const subjects: Subject[] = [
    { type: "user", id: userIds.alice, name: "Alice" },
    { type: "user", id: userIds.bob, name: "Bob" },
    { ...engineering, name: "Engineering", memberCount: 1 },
    { ...assistant, name: "Brief Assistant" },
  ];
  const directory = new Map(subjects.map((subject) => [subjectKey(subject), subject]));
  const share = createShareHandler({
    adapter,
    basePath: "/api/demo",
    config: { workspace: policy, folder: policy, doc: policy },
    getActor,
    directory: {
      async resolve(refs) {
        return refs.flatMap((ref) => directory.get(subjectKey(ref)) ?? []);
      },
      async search(query, types) {
        return subjects.filter((subject) =>
          types.includes(subjectType(subject)) && subject.name.toLowerCase().includes(query.toLowerCase()));
      },
    },
    async resolveExplanationObjects(refs) {
      const named = [studio, marketing, { ...document, name: "Launch brief" }, { ...engineering, name: "Engineering" }];
      return refs.flatMap((ref) => {
        const name = named.find((entry) => objectKey(entry) === objectKey(ref))?.name;
        return name ? [{ ...ref, name }] : [];
      });
    },
    async inheritedFrom(object) {
      if (objectKey(object) === objectKey(document)) return [marketing, studio];
      if (objectKey(object) === objectKey(folder)) return [studio];
      return [];
    },
    async allowGrantTarget(subject, { object }) {
      return demoObjects.has(objectKey(object)) && directory.has(subjectKey(subject));
    },
  });

  return async function handle(request: Request) {
    const { pathname } = new URL(request.url);
    if (request.method === "GET" && pathname === "/api/demo/document") {
      const actor = await getActor(request);
      if (!actor) return send(401);
      if (!(await adapter.check(actor, "can_read", document))) return send(403);
      return send(200, { content: "Lead with the customer story." });
    }
    return share(request);
  };
}

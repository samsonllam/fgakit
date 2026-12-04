import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { objectKey, subjectKey, subjectType, type Subject } from "@fgakit/core";
import { createShareHandler } from "@fgakit/server";
import { assistant, createDemoOpenFga, document, engineering, folder, roles, workspace } from "./openfga.ts";

const people = {
  alice: { name: "Alice", email: "alice@example.test" },
  bob: { name: "Bob", email: "bob@example.test" },
  agent: { name: "Brief Assistant", email: "brief-assistant@example.test" },
};

const policy = { manageRelation: "owner", roles: roles.map((relation) => ({ relation })), subjectTypes: ["user", "group#member", "agent"], checkRelations: ["can_read"], explainRelations: roles };
const studio = { ...workspace, name: "Studio" };
const marketing = { ...folder, name: "Marketing" };
const demoObjects = new Set([workspace, folder, document].map(objectKey));

function send(status: number, body?: object) {
  const headers = { "cache-control": "no-store" };
  return body ? Response.json(body, { status, headers }) : new Response(null, { status, headers });
}

export async function createDemo(origin: string) {
  const database = new DatabaseSync(":memory:");
  const password = randomBytes(32).toString("hex");
  const auth = betterAuth({
    database,
    baseURL: origin,
    secret: randomBytes(32).toString("hex"),
    emailAndPassword: { enabled: true },
    rateLimit: { enabled: false },
  });

  try {
    const migrations = await getMigrations(auth.options);
    await migrations.runMigrations();
    const [alice, bob, agent] = await Promise.all([
      auth.api.signUpEmail({ body: { ...people.alice, password } }),
      auth.api.signUpEmail({ body: { ...people.bob, password } }),
      auth.api.signUpEmail({ body: { ...people.agent, password } }),
    ]);
    const actorFor = async (request: Request) => {
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session) return null;
      return session.user.id === agent.user.id ? assistant : { type: "user", id: session.user.id };
    };
    const subjects: Subject[] = [
      { type: "user", id: alice.user.id, name: "Alice" },
      { type: "user", id: bob.user.id, name: "Bob" },
      { ...engineering, name: "Engineering", memberCount: 1 },
      { ...assistant, name: people.agent.name },
    ];
    const directory = new Map(subjects.map((subject) => [subjectKey(subject), subject]));
    const { adapter, close } = await createDemoOpenFga(alice.user.id, bob.user.id);
    const share = createShareHandler({
      adapter,
      basePath: "/api/demo",
      config: { workspace: policy, folder: policy, doc: policy },
      getActor: actorFor,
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

    return {
      async close() {
        try {
          await close();
        } finally {
          database.close();
        }
      },
      async handle(request: Request) {
        const { pathname } = new URL(request.url);
        const { method, headers } = request;
        if (method === "POST" && headers.get("origin") !== origin) return send(403);

        if (method === "POST" && pathname === "/api/demo/session") {
          const input = await request.json().catch(() => null);
          const as: unknown = input?.as;
          if (as !== "alice" && as !== "bob" && as !== "agent") return send(400);
          const response = await auth.api.signInEmail({
            body: { email: people[as].email, password },
            headers,
            asResponse: true,
          });
          if (!response.ok) return send(500);
          const result = send(204);
          for (const cookie of response.headers.getSetCookie()) result.headers.append("set-cookie", cookie);
          return result;
        }

        if (method === "GET" && pathname === "/api/demo/document") {
          const actor = await actorFor(request);
          if (!actor) return send(401);
          if (!(await adapter.check(actor, "can_read", document))) return send(403);
          return send(200, { content: "Lead with the customer story." });
        }

        return share(request);
      },
    };
  } catch (error) {
    database.close();
    throw error;
  }
}

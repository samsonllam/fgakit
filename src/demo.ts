import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { assistant, createMiniDrive, send } from "./mini-drive.ts";
import { createDemoOpenFga } from "./openfga.ts";

const people = {
  alice: { name: "Alice", email: "alice@example.test" },
  bob: { name: "Bob", email: "bob@example.test" },
  agent: { name: "Brief Assistant", email: "brief-assistant@example.test" },
};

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
    const { adapter, close } = await createDemoOpenFga(alice.user.id, bob.user.id);
    const drive = createMiniDrive({ adapter, getActor: actorFor, userIds: { alice: alice.user.id, bob: bob.user.id } });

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

        return drive(request);
      },
    };
  } catch (error) {
    database.close();
    throw error;
  }
}

import { randomBytes } from "node:crypto";
import { createDemo } from "./demo.ts";

const cookieName = "fgakit_demo";
const lifetimeSeconds = 30 * 60;

type Demo = Awaited<ReturnType<typeof createDemo>>;
type Session = { demo: Promise<Demo>; expires: number; requests: number; retired: boolean };

export function createDemoSessions(origin: string, capacity = 24) {
  const sessions = new Map<string, Session>();
  const secure = new URL(origin).protocol === "https:";
  let allocated = 0;

  function release(session: Session) {
    void session.demo.then((demo) => demo.close()).catch((error: unknown) => {
      console.error("Could not dispose Mini Drive session", error);
    }).finally(() => { allocated--; });
  }

  function retire(id: string, session: Session) {
    sessions.delete(id);
    session.retired = true;
    if (session.requests === 0) release(session);
  }

  function sweep() {
    const now = Date.now();
    for (const [id, session] of sessions) {
      if (session.expires <= now) retire(id, session);
    }
  }

  const cleanup = setInterval(sweep, 60_000);
  cleanup.unref();

  function cookie(id: string, maxAge: number) {
    return `${cookieName}=${id}; Path=/api/demo; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
  }

  function send(status: number, headers: Record<string, string> = {}) {
    return new Response(null, { status, headers: { "cache-control": "no-store", ...headers } });
  }

  return async function handle(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    const writing = request.method === "POST";
    if (writing && request.headers.get("origin") !== origin) return send(403);
    const cookies = request.headers.get("cookie") ?? "";
    const token = cookies.match(/(?:^|;\s*)fgakit_demo=([\w-]{43})(?:;|$)/)?.[1];
    sweep();
    let session = token ? sessions.get(token) : undefined;

    if (writing && pathname === "/api/demo/reset") {
      if (token && session) retire(token, session);
      return send(204, { "set-cookie": cookie("", 0) });
    }

    let issued: string | undefined;
    if (!session) {
      if (!writing || pathname !== "/api/demo/session") return send(401);
      const input = await request.clone().json().catch(() => null);
      if (input?.as !== "alice" && input?.as !== "bob" && input?.as !== "agent") return send(400);
      if (allocated >= capacity) return send(503, { "retry-after": "60" });
      issued = randomBytes(32).toString("base64url");
      allocated++;
      session = { demo: createDemo(origin), expires: Date.now() + lifetimeSeconds * 1000, requests: 0, retired: false };
      sessions.set(issued, session);
    }

    session.requests++;
    try {
      const response = await (await session.demo).handle(request);
      if (issued) {
        if (response.ok) response.headers.append("set-cookie", cookie(issued, lifetimeSeconds));
        else retire(issued, session);
      }
      return response;
    } catch (error) {
      if (issued) retire(issued, session);
      throw error;
    } finally {
      session.requests--;
      if (session.retired && session.requests === 0) release(session);
    }
  };
}

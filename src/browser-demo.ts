import type { SubjectRef } from "@fgakit/core";
import { createMemoryEngine } from "./memory-engine.ts";
import { assistant, createMiniDrive, seedTuples, send } from "./mini-drive.ts";

const actors: Record<string, SubjectRef> = { alice: { type: "user", id: "alice" }, bob: { type: "user", id: "bob" }, agent: assistant };
// Requests are answered in this tab and never sent, so they only need some base URL to parse against.
const base = "https://mini-drive.invalid";

/**
 * Mini Drive's /api/demo routes for the browser preview, as a drop-in for `fetch`. It answers with the server
 * demo's share handler and wiring on the in-memory engine. The chosen identity takes the place of the session
 * cookie, and it and every change live in this closure, so a reload starts fresh.
 */
export function createBrowserDemo(): typeof fetch {
  let person: string | null = null;
  // The identity when a request was sent, as a cookie would carry it.
  const sessions = new WeakMap<Request, SubjectRef>();
  const open = () => createMiniDrive({
    adapter: createMemoryEngine(seedTuples("alice", "bob")),
    getActor: async (request) => sessions.get(request) ?? null,
    userIds: { alice: "alice", bob: "bob" },
  });
  let drive = open();

  async function handle(request: Request) {
    const { pathname } = new URL(request.url);
    if (request.method === "POST" && pathname === "/api/demo/session") {
      const as: unknown = (await request.json().catch(() => null))?.as;
      if (typeof as !== "string" || !Object.hasOwn(actors, as)) return send(400);
      person = as;
      return send(204);
    }
    if (request.method === "POST" && pathname === "/api/demo/reset") {
      person = null;
      drive = open();
      return send(204);
    }
    return drive(request);
  }

  return async (input, init) => {
    const request = input instanceof Request ? new Request(input, init) : new Request(new URL(input, base), init);
    if (person) sessions.set(request, actors[person]);
    try {
      return await handle(request);
    } catch (error) {
      console.error("Mini Drive request failed", error);
      return send(503, { error: "Mini Drive unavailable" });
    }
  };
}

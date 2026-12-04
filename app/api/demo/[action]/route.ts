import { createDemoSessions } from "../../../../src/demo-sessions.ts";

export const runtime = "nodejs";

const origin = process.env.DEMO_ORIGIN ?? "http://127.0.0.1:3000";
// Simultaneous sandboxes per app instance. Each one holds an in-memory OpenFGA store and user database.
const capacity = Number.parseInt(process.env.DEMO_CAPACITY ?? "", 10);
const handleSession = createDemoSessions(origin, Number.isSafeInteger(capacity) && capacity > 0 ? capacity : 24);

async function handle(request: Request) {
  try {
    return await handleSession(request);
  } catch (error) {
    console.error("Mini Drive request failed", error);
    return Response.json({ error: "Mini Drive unavailable" }, {
      status: 503,
      headers: { "cache-control": "no-store" },
    });
  }
}

export { handle as GET, handle as POST };

import { createDemoSessions } from "../../../../src/demo-sessions.ts";

export const runtime = "nodejs";

const origin = process.env.DEMO_ORIGIN ?? "http://127.0.0.1:3000";
const handleSession = createDemoSessions(origin);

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

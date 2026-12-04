import assert from "node:assert/strict";
import { test } from "node:test";
import { OpenFgaClient } from "@openfga/sdk";
import { createOpenFgaAdapter } from "@fgakit/openfga";

test("OpenFGA explanations never present one half of an intersection as a sufficient path", async (t) => {
  const apiUrl = process.env.FGA_API_URL ?? "http://127.0.0.1:8080";
  const { id: storeId } = await new OpenFgaClient({ apiUrl }).createStore({ name: "fgakit-explain" });
  const client = new OpenFgaClient({ apiUrl, storeId });
  t.after(() => client.deleteStore());
  const computed = (relation: string) => ({ computedUserset: { relation } });
  const { authorization_model_id: authorizationModelId } = await client.writeAuthorizationModel({
    schema_version: "1.1",
    type_definitions: [
      { type: "user" },
      { type: "doc",
        relations: {
          invite: { this: {} }, employee: { this: {} }, emergency: { this: {} },
          qualified: { intersection: { child: [computed("invite"), computed("employee")] } },
          viewer: { union: { child: [computed("qualified"), computed("emergency")] } },
        },
        metadata: { relations: Object.fromEntries(["invite", "employee", "emergency"]
          .map((relation) => [relation, { directly_related_user_types: [{ type: "user" }] }])) },
      },
    ],
  });
  const adapter = createOpenFgaAdapter(client, { explanations: { authorizationModelId } });
  const bob = { type: "user", id: "bob" };
  const object = { type: "doc", id: "brief" };
  assert.ok(adapter.explain);
  await adapter.grant(bob, "invite", object);
  assert.deepEqual(await adapter.explain(bob, "viewer", object), { allowed: false, paths: [], incomplete: false });
  await adapter.grant(bob, "emergency", object);
  assert.deepEqual(await adapter.explain(bob, "viewer", object), {
    allowed: true, incomplete: true, paths: [[
      { kind: "direct", object, relation: "emergency" },
      { kind: "computed", object, relation: "viewer" },
    ]],
  });
});

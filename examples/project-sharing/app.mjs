import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { OpenFgaClient } from "@openfga/sdk";
import { objectKey } from "@fgakit/core";
import { createOpenFgaAdapter } from "@fgakit/openfga";
import { createShareHandler } from "@fgakit/server";

export const project = { type: "project", id: "website" };
const members = [{ type: "user", id: "alex", name: "Alex" }, { type: "user", id: "jo", name: "Jo" }];
const actor = members[0];
const model = {
  schema_version: "1.1",
  type_definitions: [
    { type: "user" },
    {
      type: "project",
      relations: { manager: { this: {} }, viewer: { this: {} } },
      metadata: { relations: {
        manager: { directly_related_user_types: [{ type: "user" }] },
        viewer: { directly_related_user_types: [{ type: "user" }] },
      } },
    },
  ],
};

export async function startExample(port = 3200) {
  const apiUrl = process.env.FGA_API_URL ?? "http://127.0.0.1:8080";
  const { id: storeId } = await new OpenFgaClient({ apiUrl }).createStore({ name: "fgakit-example-project" });
  const store = new OpenFgaClient({ apiUrl, storeId });
  try {
    const { authorization_model_id: authorizationModelId } = await store.writeAuthorizationModel(model);
    const client = new OpenFgaClient({ apiUrl, storeId, authorizationModelId });
    await client.writeTuples([{ user: "user:alex", relation: "manager", object: objectKey(project) }]);
    const handle = createShareHandler({
      basePath: "/sharing",
      adapter: createOpenFgaAdapter(client),
      // This local-only sample has one fixed actor. Replace it with your verified session.
      getActor: async () => actor,
      config: { project: { roles: [{ relation: "viewer" }], manageRelation: "manager", roleCeiling: false, subjectTypes: ["user"] } },
      directory: {
        async search(query) { return members.filter(({ name }) => name.toLowerCase().includes(query.toLowerCase())); },
        async resolve(refs) { return members.filter(({ id }) => refs.some((ref) => ref.id === id)); },
      },
      async allowGrantTarget(target, { object }) {
        return objectKey(object) === objectKey(project) && members.some(({ id }) => id === target.id);
      },
    });

    const server = createServer(async (incoming, outgoing) => {
      try {
        const method = incoming.method ?? "GET";
        const body = method === "POST" ? await Array.fromAsync(incoming) : [];
        const url = new URL(incoming.url ?? "/", origin);
        const result = await handle(new Request(url, {
          method, headers: incoming.headers, ...(method === "POST" ? { body: Buffer.concat(body) } : {}),
        }));
        outgoing.writeHead(result.status, Object.fromEntries(result.headers));
        outgoing.end(Buffer.from(await result.arrayBuffer()));
      } catch {
        outgoing.writeHead(500).end();
      }
    });
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", resolve);
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    return {
      origin,
      async close() {
        await new Promise((resolve) => server.close(resolve));
        await store.deleteStore();
      },
    };
  } catch (error) {
    await store.deleteStore();
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const example = await startExample();
  console.log(`Example running at ${example.origin}/sharing/access?object=project:website`);
  process.once("SIGINT", () => void example.close());
}

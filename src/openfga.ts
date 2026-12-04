import { OpenFgaClient, type WriteAuthorizationModelRequest } from "@openfga/sdk";
import { createInProcessOwnerLock, createOpenFgaAdapter } from "@fgakit/openfga";

export const workspace = { type: "workspace", id: "studio" };
export const folder = { type: "folder", id: "marketing" };
export const document = { type: "doc", id: "brief" };
export const engineering = { type: "group", id: "eng", relation: "member" };
export const assistant = { type: "agent", id: "brief-assistant" };
export const roles = ["viewer", "editor", "owner"] as const;

const self = () => ({ this: {} });
const computed = (relation: string) => ({ computedUserset: { relation } });
const fromParent = (relation: string) => ({
  tupleToUserset: { tupleset: { relation: "parent" }, computedUserset: { relation } },
});
const direct = (type: string) => ({ directly_related_user_types: [{ type }] });
const principals = { directly_related_user_types: [{ type: "user" }, { type: "group", relation: "member" }, { type: "agent" }] };

const model: WriteAuthorizationModelRequest = {
  schema_version: "1.1",
  type_definitions: [
    { type: "user" },
    { type: "agent" },
    { type: "group", relations: { member: self() }, metadata: { relations: { member: direct("user") } } },
    ...([["workspace", null], ["folder", "workspace"], ["doc", "folder"]] as const).map(([type, parent]) => ({
      type,
      relations: {
        ...Object.fromEntries(roles.map((role) => [role, parent
          ? { union: { child: [self(), fromParent(role)] } }
          : self()])),
        ...(parent ? { parent: self() } : {}),
        can_read: { union: { child: roles.map(computed) } },
      },
      metadata: { relations: {
        ...Object.fromEntries(roles.map((role) => [role, principals])),
        ...(parent ? { parent: direct(parent) } : {}),
      } },
    })),
  ],
};

export async function createDemoOpenFga(ownerId: string, bobId: string) {
  const apiUrl = process.env.FGA_API_URL ?? "http://127.0.0.1:8080";
  const { id: storeId } = await new OpenFgaClient({ apiUrl }).createStore({ name: "fgakit-mini-drive" });
  const store = new OpenFgaClient({ apiUrl, storeId });

  try {
    const { authorization_model_id: authorizationModelId } = await store.writeAuthorizationModel(model);
    const client = new OpenFgaClient({ apiUrl, storeId, authorizationModelId });
    await client.writeTuples([
      { user: `user:${ownerId}`, relation: "owner", object: "workspace:studio" },
      { user: "workspace:studio", relation: "parent", object: "folder:marketing" },
      { user: "folder:marketing", relation: "parent", object: "doc:brief" },
      { user: `user:${bobId}`, relation: "member", object: "group:eng" },
    ]);

    return {
      adapter: createOpenFgaAdapter(client, {
        ownerLock: createInProcessOwnerLock(), explanations: { authorizationModelId },
        // Matches the OpenFGA settings in compose.yaml. Change both together.
        listUsers: { deadlineDisabled: true, maxResults: 1000 },
      }),
      close: () => store.deleteStore(),
    };
  } catch (error) {
    await store.deleteStore().catch(() => {});
    throw error;
  }
}

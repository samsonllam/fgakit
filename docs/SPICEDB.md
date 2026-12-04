# Use fgakit with SpiceDB

```sh
npm install @fgakit/core @fgakit/server @fgakit/spicedb @authzed/authzed-node
```

The adapter translates your share roles into two different SpiceDB names: a relation the server can write, and a permission it can check or list. The resource and subject IDs stay under your app's control.

```zed
definition user {}
definition agent {}
definition group {
  relation member: user
}
definition folder {
  relation direct_viewer: user | group#member | agent
  relation direct_owner: user
  permission viewer = direct_viewer
  permission owner = direct_owner
}
definition document {
  relation parent: folder
  relation direct_viewer: user | group#member | agent
  relation direct_owner: user
  permission viewer = direct_viewer + parent->viewer
  permission owner = direct_owner + parent->owner
}
```

In your authenticated server route:

```ts
import { v1 } from "@authzed/authzed-node";
import { createShareHandler } from "@fgakit/server";
import { createSpiceDbAdapter } from "@fgakit/spicedb";

const client = v1.NewClient(token, endpoint); // TLS by default
const roles = {
  viewer: { relation: "direct_viewer", permission: "viewer" },
  owner: { relation: "direct_owner", permission: "owner" },
};
const adapter = createSpiceDbAdapter(client.promises, {
  roles: { folder: roles, document: roles },
});
const policy = {
  roles: [{ relation: "viewer" }, { relation: "owner" }],
  manageRelation: "owner",
  subjectTypes: ["user", "group#member", "agent"],
};
export const share = createShareHandler({
  adapter,
  config: { document: policy, folder: policy },
  getActor, directory, allowGrantTarget, // host-owned implementations
  basePath: "/api/share",
});
```

Mount the handler behind your auth and same-origin checks. Provision the first owner out of band and write the parent and group membership relations through your application. See the [integration guide](INTEGRATION.md) for host duties. If a process creates a long-lived Authzed client, call `client.close()` when it shuts down.

- Writes are direct and idempotent. A duplicate does not change an existing caveat or expiration. Keep managed roles unconditional, with no caveats or expiration for owners. Every owner removal must use the guard, including out-of-band maintenance.
- A role change (`POST /change`) creates the new relation and deletes the old one in a single write. Demoting an owner adds a precondition that another unconditional owner still exists, so the last owner is never demoted. If the subject already holds the new relation, it is kept as is.
- Checks and lists request fully consistent reads. Wildcards and unresolved caveats cannot be shown as named effective subjects, so the adapter marks those lists incomplete. The direct list omits caveated rows. A conditional check never returns `true`.
- Like OpenFGA, the effective list does not prove the inheritance source. Supply the handler's optional `inheritedFrom` to label relationships known to your app. The built-in `WhyAccess` path tracer is OpenFGA-only in v0.3.
- Applications should bound requested schema and tenant scope and keep client credentials on the server.

Test against the disposable local SpiceDB service:

```sh
docker compose --profile spicedb up -d spicedb
npm run test:spicedb
docker compose stop spicedb
```

The tests write a schema and synthetic tuples. Do not run them against an existing application store.

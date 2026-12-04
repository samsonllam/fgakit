# @fgakit/spicedb

Server-side SpiceDB adapter for fgakit. Works with `@fgakit/server` and the official Authzed Node client. Checks and effective access listings use SpiceDB permissions, while grants and revocations write SpiceDB relations.

```ts
import { v1 } from "@authzed/authzed-node";
import { createSpiceDbAdapter } from "@fgakit/spicedb";

const client = v1.NewClient(token, endpoint); // TLS by default
const adapter = createSpiceDbAdapter(client.promises, {
  roles: {
    document: {
      viewer: { relation: "direct_viewer", permission: "viewer" },
      owner: { relation: "direct_owner", permission: "owner" },
    },
  },
});
```

Pass the adapter to `createShareHandler` on your server. Use unconditional, non-expiring direct ownership relations and route owner removals and demotions through the adapter so its transactional precondition can protect the last direct owner. Role changes create and delete in one write. The adapter does not enumerate wildcard members or claim conditional permission results. It does not implement access-path explanation in v0.3.

See the [SpiceDB guide](https://github.com/samsonllam/fgakit/blob/main/docs/SPICEDB.md) for a schema, setup and tested limits.

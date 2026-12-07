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
- A role change (`POST /change`) creates the new relation and deletes the old one in a single write. Demoting an owner adds a precondition that another unconditional owner still exists, so the last owner is not demoted, as long as writes are serializable (see the next point). If the subject already holds the new relation, it is kept as is.
- The last-owner guard needs serializable writes. The guard is a precondition that SpiceDB reads inside the write's transaction. It is not a lock. When two owners are removed or demoted at the same time, each write requiring that the other owner still exists, one of them is stopped only because SpiceDB writes under serializable isolation. Every datastore writes that way by default. The two setups below do not, and there both writes can commit and leave the resource with no owner:
  - Postgres with the hidden `--datastore-relaxed-isolation-level` flag, which lowers writes to repeatable read. In a test on SpiceDB 1.56.2, 485 of 500 pairs of overlapping removals left no owner with the flag, and none of 500 without it.
  - CockroachDB where the default isolation level is changed to `READ COMMITTED` while SpiceDB is running. SpiceDB sets no isolation level on CockroachDB, so each new connection writes under the new default. In a test on SpiceDB 1.56.2 and CockroachDB 25.2.4, 200 of 200 pairs left no owner once the write connections were new. A SpiceDB 1.56.2 started under that default exits at startup, and one that is already running fails its reads once its read connections are new as well.
- When an owner removal or demotion conflicts with a concurrent write, the adapter reads the owners again and retries. A conflict is a failed write precondition, or the `ABORTED` that SpiceDB returns when it runs out of its own retries: on Postgres for a serialization failure and, going by its source, on MySQL for a deadlock or lock wait timeout. A write that fails either way changes nothing. After three conflicts the adapter refuses with `409 last_owner`, even if another owner remains, and the request can be sent again. A role change that removes no owner is retried the same way, but after three conflicts the error is thrown. Any other error is thrown at once, including a read-only datastore and the `UNAVAILABLE` that SpiceDB returns on CockroachDB when its retries run out. Grants and removals of other roles are not retried.
- Checks and lists request fully consistent reads. On CockroachDB, `fully_consistent` does not guarantee that a read sees a write that has just committed. The [SpiceDB documentation](https://authzed.com/docs/spicedb/concepts/consistency#fully-consistent) says to use a ZedToken with `at_least_as_fresh` for that, and the adapter does not send one. Wildcards and unresolved caveats cannot be shown as named effective subjects, so the adapter marks those lists incomplete. The direct list omits caveated rows. A conditional check never returns `true`.
- Like OpenFGA, the effective list does not prove the inheritance source. Supply the handler's optional `inheritedFrom` to label relationships known to your app. The built-in `WhyAccess` path tracer is OpenFGA-only in v0.3.
- Applications should bound requested schema and tenant scope and keep client credentials on the server.

Test against the disposable local SpiceDB service:

```sh
docker compose --profile spicedb up -d spicedb
npm run test:spicedb
docker compose stop spicedb
```

The tests write a schema and synthetic tuples. Do not run them against an existing application store.

# @fgakit/server

A Fetch API handler for resource sharing. Mount `createShareHandler` behind your app's authenticated routes and pass a per-resource policy, a directory, and an authorization adapter (`@fgakit/openfga`, `@fgakit/spicedb`, or your own).

It serves access lists, subject search, permission checks and opt-in access explanations, and it grants, changes and revokes direct roles. Every write checks the caller's manage permission and, by default, the role ceiling, so nobody can grant, change or remove a role above their own; removing or demoting the last owner returns `409`, as does a change the adapter gave up on after repeated write conflicts. Adapters can implement the optional `changeRole` to change a role atomically.

See [the integration guide](https://github.com/samsonllam/fgakit/blob/main/docs/INTEGRATION.md).

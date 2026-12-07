# Integrate fgakit

The browser only calls your application's share endpoints. The application resolves the actor from its own verified session. It supplies the share handler with an authorization adapter, a directory, and a policy. fgakit does not issue sessions or change your authorization model. The example uses OpenFGA. See the [SpiceDB guide](SPICEDB.md) for the alternative adapter.

## Mount on the server

The example assumes a model with `doc` resources, increasing `viewer`, `editor`, and `owner` roles, and a `can_share` relation. Replace the application imports with your own session, same-origin/CSRF, directory, and tenant logic.

```ts
import { OpenFgaClient } from "@openfga/sdk";
import { createOpenFgaAdapter } from "@fgakit/openfga";
import { createShareHandler } from "@fgakit/server";
import { trustedActor, directory, canShareWith, sharingAncestors, ownerLock } from "./app-auth";

const openfga = new OpenFgaClient({
  apiUrl: process.env.FGA_API_URL!,
  storeId: process.env.FGA_STORE_ID!,
  authorizationModelId: process.env.FGA_MODEL_ID!,
  // Supply SDK credentials here if your OpenFGA service requires them.
});

const handle = createShareHandler({
  basePath: "/api/share",
  getActor: trustedActor, // Reads a verified session; returns a SubjectRef or null.
  adapter: createOpenFgaAdapter(openfga, { ownerLock }),
  directory, // Scopes search and name resolution to the actor and resource.
  allowGrantTarget: canShareWith, // Checks the actual submitted target, not just search results.
  inheritedFrom: sharingAncestors, // Trusted {type,id,name} ancestors for an exact role.
  config: {
    doc: {
      roles: [{ relation: "viewer" }, { relation: "editor" }, { relation: "owner" }],
      subjectTypes: ["user", "group#member"],
      manageRelation: "can_share",
      checkRelations: ["can_read"],
    },
  },
});

// In a Fetch API-compatible route, return handle(request) after your host checks.
// A Next.js app can mount both GET and POST in app/api/share/[action]/route.ts.
```

Serve the route same-origin. Verify the origin or another CSRF token before handling writes. Narrow tenant access before calling the handler if IDs are not globally tenant-qualified by your model. Resolve the actor from the request, never from JSON. Add your app's rate limiting and error handling. For a concrete route and session implementation, see [Mini Drive](../src/demo.ts).

| Method | URL relative to the mount | Behavior |
|---|---|---|
| GET | `/can?object=doc:brief&relation=can_read` | Checks the verified actor and returns `{ allowed }`. Only configured relations may be checked. |
| GET | `/access?object=doc:brief` | Management-only. Returns `{ grants, incomplete }`. |
| GET | `/search?object=doc:brief&q=eng` | Management-only. Returns up to 25 configured subjects. |
| GET | `/explain?object=doc:brief&subject=user:bob&relation=viewer` | Management-only and opt-in. Returns `{ allowed, paths, incomplete }`. |
| POST | `/grant` | Management-only. Checks the role ceiling by default, then writes a direct tuple. |
| POST | `/change` | Management-only. Replaces one direct role with another for the same subject. |
| POST | `/revoke` | Management-only. Checks the role ceiling by default, then deletes only the addressed direct tuple, never an inherited grant. |

Grant and revoke input is `{ "object": "doc:brief", "subject": { "type": "group", "id": "eng", "relation": "member" }, "relation": "viewer" }`. Change input is `{ "object": "doc:brief", "subject": { "type": "user", "id": "bob" }, "from": "viewer", "to": "editor" }`. Success is `204`. No session is `401`, invalid input is `400`, and a denied policy is `403`. Removing or demoting the last direct owner returns `409` with `{ "error": "last_owner" }` and changes nothing. A removal or role change that the adapter gave up on, because it kept conflicting with concurrent writes, returns `409` with `{ "error": "conflict" }` and can be sent again. Of the built-in adapters only SpiceDB returns it, and there nothing has changed; see the [SpiceDB guide](SPICEDB.md).

The role ceiling applies to every write. By default an actor may grant, change or remove only roles up to the highest role they hold, checked against effective access, so roles inherited from a parent count. Where `manageRelation` is not the top role, as with `can_share` above, a manager who holds only `editor` can remove viewers and editors but gets `403` when removing an owner. Removing your own direct grant passes, because you hold that role. Revoke does not call `allowGrantTarget`, so access can always be removed from a subject your policy no longer accepts. Set `roleCeiling: false` on a resource policy to let anyone with the manage relation grant, change and remove every role; the last-owner guard still applies. The registry components do not know the actor's role, so they offer every action and show a refusal as an error.

### Change a role in place

`/change` checks everything a grant checks before it writes: the caller's manage permission, `allowGrantTarget` for the subject, and, unless `roleCeiling: false`, the role ceiling for both the current and the new role, so nobody can promote above their own role or demote someone above it. Changing to the same role is a no-op.

Both built-in adapters implement the optional `changeRole` adapter method and change the role atomically. OpenFGA writes the new tuple and deletes the old one in one transaction; demoting an owner happens under the owner lock after checking that another unconditional direct owner remains. SpiceDB creates and deletes in one `WriteRelationships` call, guarded by a precondition that another owner still exists. If the target relationship already exists, it is kept unchanged, including any caveat.

A custom adapter without `changeRole` gets ordered calls. Demoting an owner revokes first through the guarded revoke (which changes nothing when it refuses), then grants, and re-grants ownership if the grant fails. Other changes grant first and then revoke, so a failure leaves the subject with more access rather than none. If the adapter has `listDirectGrants`, the handler only grants when the subject did not hold the old role, so it never restores a role the subject never had. A custom `revoke` or `changeRole` may return `"conflict"` when it gives up on a contended change, and the handler answers `409` with `{ "error": "conflict" }`. If the revoke that follows a grant returns it, the subject holds both roles until the request is sent again and goes through. The repeated request grants the new role once more before it revokes, so a custom `grant` must accept a role the subject already holds.

### OpenFGA behavior

- **Names and groups.** `Directory.search(query, types, scope)` and `Directory.resolve(subjects, scope)` return subject refs with a display name, optional `memberCount`, and optional `avatarUrl` (an http(s) URL or a same-origin path; the components ignore other schemes and show initials when the picture is absent or fails). `group#member` is a userset, not a person.
- **Inheritance.** Only return model edges that convey the exact role from `inheritedFrom`. fgakit matches effective subjects against direct tuples on those ancestors. If it cannot identify a path, it displays “Inherited · source not listed.” This is not a proof engine for intersections, exclusions, or arbitrary model graphs.
- **Incomplete results.** By default the adapter marks effective lists as possibly incomplete because OpenFGA can stop at a result/deadline cap. Only set `listUsers: { deadlineDisabled: true, maxResults }` if it matches your server: `OPENFGA_LIST_USERS_DEADLINE=0s`, `OPENFGA_REQUEST_TIMEOUT=0s`, and `maxResults` equal to `OPENFGA_LIST_USERS_MAX_RESULTS`. When either timeout is reached, ListUsers returns a partial list without an error. Turning off the request timeout affects every gRPC call; over HTTP, the upstream timeout still fails a slow request with an error. Mini Drive's [compose.yaml](../compose.yaml) runs this setup. An exact cap hit or wildcard still marks the result incomplete. Never use this list in place of a live `check`. See [OpenFGA configuration](https://github.com/openfga/openfga.dev/blob/docs-next/docs-site/getting-started/setup-openfga/configuration.mdx).
- **Last owner.** The adapter guards the last unconditional direct owner tuple with a lock held from the higher-consistency tuple read through deletion. Provide an owner lock shared by every writer that could remove an owner in the same store. The included in-process lock is only for a single process. On multiple replicas, use a shared lock keyed by store and resource, or avoid offering owner revocation. Out-of-band tuple writes and external group membership changes are not covered. Revoke also refuses to count a conditional or wildcard grant as a replacement owner.
- **Model scope.** fgakit does not accept runtime OpenFGA condition context, create models on behalf of hosts, or manage tenancy. The demo creates a model because it is a standalone local example.

### Explain access on OpenFGA

Enable `explanations: { authorizationModelId }` when creating the OpenFGA adapter and set `explainRelations: ["viewer"]` (or another intentional allowlist) on the resource policy. The handler checks the caller's manage permission before tracing another subject's access. Explanations can reveal intermediate IDs and memberships in the model. Enable them only where sharing managers can see the participating objects and usersets. To display names, implement `resolveExplanationObjects(objects, scope)` to return labeled references scoped to the same tenant.

`allowed` is a live engine check. Paths describe direct tuples, computed relations, group membership, and parent inheritance in positive, unconditional model branches. The tracer limits work and skips intersections, exclusions, conditional tuples, and wildcards. `incomplete: true` means there may be other reasons for access, or the adapter could not produce any path. A denied check never returns a path. Reads are not a historical or transactionally consistent audit. Use a separate server-side authorization check for every protected action.

### Share with AI agents

Add `agent` to `subjectTypes`, allow it in the model's writable relations, and return only agents that the verified actor can share with from your directory. In `allowGrantTarget`, validate the submitted agent belongs to the intended tenant and is eligible for that resource. Your server must authenticate an agent credential and map it to a trusted `{ type: "agent", id }` when the agent acts. Never accept the acting agent ID from a browser field or tool arguments. fgakit does not provision agents, issue agent credentials, or run an MCP server.

## Add the React UI

In a shadcn-configured app, add the registry items from GitHub Pages. That URL always serves the registry of the latest release:

```sh
npx shadcn@latest add https://samsonllam.github.io/fgakit/r/share-dialog.json
npx shadcn@latest add https://samsonllam.github.io/fgakit/r/access-list.json
npx shadcn@latest add https://samsonllam.github.io/fgakit/r/why-access.json
```

To pin a version, add the JSON attached to that [GitHub release](https://github.com/samsonllam/fgakit/releases), for example `https://github.com/samsonllam/fgakit/releases/download/v0.3.1/share-dialog.json`. Each item installs the matching `@fgakit` packages and, through `registryDependencies`, your style's own `dialog`, `button`, `input`, `avatar`, `badge` and `native-select`. The files land in `components/fgakit/`.

The components have no stylesheet of their own. They use your primitives and theme tokens (`bg-popover`, `text-muted-foreground`, `bg-primary` and so on), so they follow your theme in light and dark mode. Icons are inline SVG, so no icon library is required. They use only primitive APIs shared by the Base UI and Radix bases. The registry install check (`npm run verify:registry`) adds them to fresh shadcn 4.24 apps on both bases, then type-checks, builds and exercises them. Roles use a native select for the same reason.

- **ShareDialog** searches as you type (a debounced ARIA combobox: arrow keys move, Enter picks, Escape closes the suggestions before the dialog), changes direct roles in place, removes access, and shows people, groups and AI agents with distinct avatars. Pass `url` to show a **Copy link** button; it copies the address and does not change access. Pass `defaultRole` to preselect a role for new grants.
- **AccessList** lists direct and inherited access. With `roles` and `onRoleChange`, direct rows get a role picker. Inherited rows link to where they are granted through `onManageSource`.
- **WhyAccess** shows the access paths from `useExplanation`.

```tsx
"use client";

import { useState } from "react";
import { Can, ShareProvider, createShareClient } from "@fgakit/react";
import { Button } from "@/components/ui/button";
import { ShareDialog } from "@/components/fgakit/share-dialog";

const client = createShareClient({ basePath: "/api/share" });
const doc = { type: "doc", id: "brief" };
const roles = [
  { relation: "viewer", label: "Viewer" }, { relation: "editor", label: "Editor" }, { relation: "owner", label: "Owner" },
];

export function DocumentSharing() {
  const [open, setOpen] = useState(false);
  return <ShareProvider client={client}>
    <Can object={doc} relation="can_share">
      <Button onClick={() => setOpen(true)}>Share Launch brief</Button>
      {open ? <ShareDialog object={doc} name="Launch brief" roles={roles} url="https://app.example/docs/brief"
        onClose={() => setOpen(false)} /> : null}
    </Can>
  </ShareProvider>;
}
```

`createShareClient` also accepts `fetcher`, a function with the signature of `fetch`, for tests or hosts that answer the share routes another way. Mini Drive's browser preview passes one that runs the share handler in the page.

Use `onManageSource` to navigate to the ancestor's sharing settings, and `onChange` to refresh lists elsewhere. `Can` accepts a render function if you want a disabled control rather than hiding it. Mount the provider under the current authenticated account and remount it on an identity switch. For custom UI, `useChangeRole` and `client.changeRole` call the `/change` route. While a hook refreshes, it keeps returning the previous data with `loading: true`, so lists stay in place.

To show an explanation, render `<WhyAccess object={doc} subject={selectedSubject} relation="viewer" />` inside the provider after the user requests it. `useExplanation` and `client.explain` expose the same data for custom UI. See [Mini Drive](../app/page.tsx) for an access list that opens an explanation on demand.

## Not supported yet

These are deliberate gaps, deferred until there is user feedback. Ask in [Discussions](https://github.com/samsonllam/fgakit/discussions) if you need them.

- **"Anyone with the link" access.** It needs wildcard subjects such as `user:*`. A wildcard grant reaches people the access list cannot name, so the list would have to say so on every resource it covers, and the adapters already treat wildcards as unenumerable (OpenFGA marks the list incomplete; SpiceDB skips them). The handler rejects `*` in subject IDs.
- **Inviting people by email who have no account.** It needs a pending identity that is not yet a subject, an invitation delivery flow, and a rule for who may invite outsiders. That is a directory and identity concern, which fgakit leaves to your app.

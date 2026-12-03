# Integrate fgakit

The browser only calls your application's share endpoints. The application resolves the actor from its own verified session. It supplies the share handler with an OpenFGA SDK client, a directory, and a policy. fgakit does not issue sessions or change your authorization model.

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
| POST | `/grant` | Management-only. Checks the role ceiling by default, then writes a direct tuple. |
| POST | `/revoke` | Management-only. Deletes only the addressed direct tuple, never an inherited grant. |

Mutation input is `{ "object": "doc:brief", "subject": { "type": "group", "id": "eng", "relation": "member" }, "relation": "viewer" }`. Success is `204`. No session is `401`, invalid input is `400`, and a denied policy is `403`. Removing the last direct owner returns `409` with `{ "error": "last_owner" }`.

### OpenFGA behavior

- **Names and groups.** `Directory.search(query, types, scope)` and `Directory.resolve(subjects, scope)` return subject refs with a display name and optional `memberCount`. `group#member` is a userset, not a person.
- **Inheritance.** Only return model edges that convey the exact role from `inheritedFrom`. fgakit matches effective subjects against direct tuples on those ancestors. If it cannot identify a path, it displays “Inherited · source not listed.” This is not a proof engine for intersections, exclusions, or arbitrary model graphs.
- **Incomplete results.** By default the adapter marks effective lists as possibly incomplete because OpenFGA can stop at a result/deadline cap. Only set `listUsers: { deadlineDisabled: true, maxResults }` if it matches your server. An exact cap hit or wildcard still marks the result incomplete. Never use this list in place of a live `check`. See [OpenFGA configuration](https://github.com/openfga/openfga.dev/blob/docs-next/docs-site/getting-started/setup-openfga/configuration.mdx).
- **Last owner.** The adapter guards the last unconditional direct owner tuple with a lock held from the higher-consistency tuple read through deletion. Provide an owner lock shared by every writer that could remove an owner in the same store. The included in-process lock is only for a single process. On multiple replicas, use a shared lock keyed by store and resource, or avoid offering owner revocation. Out-of-band tuple writes and external group membership changes are not covered. Revoke also refuses to count a conditional or wildcard grant as a replacement owner.
- **Model scope.** v0.1 does not accept runtime OpenFGA condition context, create models on behalf of hosts, or manage tenancy. The demo creates a model because it is a standalone local example.

## Add the React UI

In a shadcn-configured app, add a registry item by URL. Run `npm run dev` in this repository to try the local registry. For a public distribution, host the files in `public/r` on a static server and use its HTTPS URL.

```sh
npx shadcn@latest add http://127.0.0.1:3000/r/share-dialog.json
```

The registry declares npm dependencies, so use this installation command after the first npm release. Before it, copy the component files from [registry/](../registry/) and install the build tarballs locally. The registry component styles are ordinary CSS and can be customized through the `--fgakit-*` variables.

```tsx
"use client";

import { useState } from "react";
import { Can, ShareProvider, createShareClient } from "@fgakit/react";
import { ShareDialog } from "@/components/fgakit/share-dialog";

const client = createShareClient({ basePath: "/api/share" });
const doc = { type: "doc", id: "brief" };
const roles = [{ relation: "viewer" }, { relation: "editor" }, { relation: "owner" }];

export function DocumentSharing() {
  const [open, setOpen] = useState(false);
  return <ShareProvider client={client}>
    <Can object={doc} relation="can_share">
      <button onClick={() => setOpen(true)}>Share Launch brief</button>
      {open ? <ShareDialog object={doc} name="Launch brief" roles={roles}
        onClose={() => setOpen(false)} /> : null}
    </Can>
  </ShareProvider>;
}
```

Use `onManageSource` to navigate to the ancestor's sharing settings, and `onChange` to refresh lists elsewhere. `Can` accepts a render function if you want a disabled control rather than hiding it. Mount the provider under the current authenticated account and remount it on an identity switch.

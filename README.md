# fgakit

**Google Docs-style sharing for React apps on OpenFGA or SpiceDB.** A share dialog, an access list and "why does this person have access?", installed as shadcn components that match your app, on a server handler that authorizes every change.

[![npm](https://img.shields.io/npm/v/@fgakit/react?label=npm&color=0b7a50)](https://www.npmjs.com/package/@fgakit/react)
[![CI](https://github.com/samsonllam/fgakit/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/samsonllam/fgakit/actions/workflows/ci.yml)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/17564/badge)](https://www.bestpractices.dev/projects/17564)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

![Mini Drive: Bob cannot open Launch brief. Alice searches for Bob and shares the Marketing folder, changes his role to Editor in place, sees why he can edit the brief, and removes the folder grant to lock it again.](docs/assets/mini-drive.gif)

**[Try it in your browser](https://samsonllam.github.io/fgakit/demo/)** with nothing to install. The browser preview runs fgakit's real share handler in the page, but against a small in-memory engine that stands in for OpenFGA, and nothing you do leaves the tab. To see Mini Drive on a real OpenFGA, [run it on your machine](#run-mini-drive).

- **Share with people, groups and AI agents.** Search as you type, change roles in place, remove access, copy a link.
- **See who has access and why.** Direct and inherited access in one list, and on OpenFGA, the path from group membership to the resource.
- **Safe by default.** The browser only talks to your server. Every write is checked again there, nobody can grant, change or remove a role above their own, and the last owner cannot be removed or demoted.
- **Yours to change.** The components are copied into your project and use your shadcn primitives and theme, in light and dark mode. Keep your own authentication, user directory and authorization model.

Try it on your machine in one command: `docker compose --profile demo up --build`, then open [http://127.0.0.1:3000](http://127.0.0.1:3000). See [Run Mini Drive](#run-mini-drive).

## Add sharing to your app

This assumes a Next.js app with [shadcn](https://ui.shadcn.com/docs/installation) set up and an OpenFGA store. Any shadcn base works; the components use only what Base UI and Radix share.

**1. Install.** The registry item brings `@fgakit/core`, `@fgakit/react` and the shadcn primitives it needs.

```sh
npx shadcn@latest add https://samsonllam.github.io/fgakit/r/share-dialog.json
npm install @fgakit/server @fgakit/openfga @openfga/sdk
```

**2. Model.** Your OpenFGA model needs direct roles on the resource type you share, for example:

```
model
  schema 1.1
type user
type doc
  relations
    define owner: [user]
    define editor: [user]
    define viewer: [user]
```

**3. Mount the share routes** in `app/api/share/[action]/route.ts`. Replace `getUser`, `searchUsers` and `findUsers` with your session and user directory.

```ts
import { OpenFgaClient } from "@openfga/sdk";
import { createInProcessOwnerLock, createOpenFgaAdapter } from "@fgakit/openfga";
import { createShareHandler } from "@fgakit/server";
import { findUsers, getUser, searchUsers } from "@/lib/users";

function createShare() {
  const fga = new OpenFgaClient({
    apiUrl: process.env.FGA_API_URL!,
    storeId: process.env.FGA_STORE_ID!,
    authorizationModelId: process.env.FGA_MODEL_ID!,
  });
  return createShareHandler({
    basePath: "/api/share",
    // One process. With several replicas, pass a lock shared by all of them.
    adapter: createOpenFgaAdapter(fga, { ownerLock: createInProcessOwnerLock() }),
    // The acting user always comes from your verified session, never from the request body.
    async getActor(request) {
      const user = await getUser(request);
      return user ? { type: "user", id: user.id } : null;
    },
    // Return { type: "user", id, name, avatarUrl? } for the people the actor may share with.
    directory: { search: (query) => searchUsers(query), resolve: (refs) => findUsers(refs) },
    config: {
      doc: {
        roles: [{ relation: "viewer" }, { relation: "editor" }, { relation: "owner" }],
        manageRelation: "owner",
        subjectTypes: ["user"],
      },
    },
  });
}

// Created on the first request, so `next build` does not need the OpenFGA settings.
let share: ReturnType<typeof createShare> | undefined;

async function handle(request: Request) {
  // Accept writes only from your own pages.
  if (request.method === "POST" && request.headers.get("origin") !== process.env.APP_ORIGIN) {
    return new Response(null, { status: 403 });
  }
  share ??= createShare();
  return share(request);
}

export { handle as GET, handle as POST };
```

**4. Open the dialog** from any client component.

```tsx
"use client";

import { useState } from "react";
import { createShareClient, ShareProvider } from "@fgakit/react";
import { Button } from "@/components/ui/button";
import { ShareDialog } from "@/components/fgakit/share-dialog";

const client = createShareClient({ basePath: "/api/share" });
const roles = [
  { relation: "viewer", label: "Viewer" },
  { relation: "editor", label: "Editor" },
  { relation: "owner", label: "Owner" },
];

export function ShareButton({ id, title }: { id: string; title: string }) {
  const [open, setOpen] = useState(false);
  return <ShareProvider client={client}>
    <Button onClick={() => setOpen(true)}>Share</Button>
    {open ? <ShareDialog object={{ type: "doc", id }} name={title} roles={roles}
      onClose={() => setOpen(false)} /> : null}
  </ShareProvider>;
}
```

Add the access list or the access explanation the same way:

```sh
npx shadcn@latest add https://samsonllam.github.io/fgakit/r/access-list.json
npx shadcn@latest add https://samsonllam.github.io/fgakit/r/why-access.json
```

The registry URL always serves the latest release. To pin a version, use the JSON attached to a [GitHub release](https://github.com/samsonllam/fgakit/releases). The [integration guide](docs/INTEGRATION.md) covers groups, AI agents, inherited access, access explanations, every route and the host's security duties. For SpiceDB, see the [SpiceDB guide](docs/SPICEDB.md).

## Packages

| Package | Use it for |
|---|---|
| [`@fgakit/server`](packages/server) | A Fetch API handler for your authenticated routes: access lists, search, permission checks, grant, change role and revoke. |
| [`@fgakit/openfga`](packages/openfga) | The OpenFGA adapter, with optional access-path explanations. |
| [`@fgakit/spicedb`](packages/spicedb) | The SpiceDB adapter. |
| [`@fgakit/react`](packages/react) | The browser client, hooks, and `<Can>` for showing or disabling UI. Always enforce permissions again on the server. |
| [`@fgakit/core`](packages/core) | Shared types. |
| shadcn registry | `share-dialog`, `access-list` and `why-access`, copied into your project. |

**Not included, on purpose:** "anyone with the link" access and inviting people by email who have no account yet. Public links need wildcard subjects, which change what an access list can prove. Email invites need pending identities and a delivery flow. Both are deferred until users ask for them, so please [open a discussion](https://github.com/samsonllam/fgakit/discussions) if you need one. The copy-link button copies an address; it does not grant access.

## Run Mini Drive

Mini Drive is a small demo of inherited access: a workspace, a folder and a document. Each browser session gets its own synthetic sandbox for 30 minutes. It is a teaching sandbox, not a production identity or tenancy example.

These steps run it against OpenFGA. The [browser preview](https://samsonllam.github.io/fgakit/demo/) shows the same page and runs the same share handler, with a simulated engine in place of OpenFGA.

With [Docker Compose](https://docs.docker.com/compose/) only:

```sh
docker compose --profile demo up --build
```

Or with [Node.js 22.18+](https://nodejs.org/), for development:

```sh
npm ci
docker compose up -d
npm run dev
```

Then open [http://127.0.0.1:3000](http://127.0.0.1:3000):

1. Pick **Bob** and check that **Launch brief** is locked.
2. Pick **Alice**, select **Share Marketing**, type "Bob", pick him and select **Share**.
3. Change Bob's role to **Editor** in the dialog, then close it. The access list shows **Via folder: Marketing**. Select **Why?** to see the path.
4. Switch to Bob and read the brief. Switch back to Alice, select **Manage Marketing**, and remove Bob. The brief locks again.

Also try sharing **Studio** with the **Engineering** group, or **Marketing** with **Brief Assistant**, an AI agent. **Reset demo** clears your changes. Stop the services with `docker compose --profile demo down`. To host it, see [Deploy the public demo](docs/DEPLOYING-DEMO.md).

## Test and contribute

```sh
npm ci
docker compose --profile spicedb up -d
npx playwright install chromium firefox webkit
npm run check
```

`npm run check` runs unit tests and live OpenFGA and SpiceDB tests, builds the app, the registry and the browser preview, runs the browser suite against the app and the preview in four browser profiles each, and installs the packages in an independent consumer. Without Docker, use `npm run test:unit`. `npm run verify:registry` installs the registry items into fresh shadcn apps on the Base UI and Radix bases.

See [Contributing](CONTRIBUTING.md), [what changed](CHANGELOG.md), [compatibility](docs/COMPATIBILITY.md) and the [release runbook](docs/RELEASING.md). Questions and ideas go to [Discussions](https://github.com/samsonllam/fgakit/discussions). Report vulnerabilities privately as described in the [security policy](SECURITY.md).

[MIT License](LICENSE)

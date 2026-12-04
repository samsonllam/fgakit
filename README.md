# fgakit

**Add resource sharing to your React app with OpenFGA or SpiceDB.** Share with people, groups, and AI agents. Show who has access and, on OpenFGA, trace how a grant reaches a resource. Keep your own authentication, directory, and authorization model.

![Mini Drive walkthrough: Bob cannot open Launch brief, Alice shares Marketing as Viewer, the document shows inherited access, and revoking the folder grant locks it again.](docs/assets/mini-drive.gif)

## Try Mini Drive

Requires [Node.js 22.18+](https://nodejs.org/) and [Docker Compose](https://docs.docker.com/compose/). From this repository:

```sh
npm ci
docker compose up -d
npm run dev
```

Docker-only alternative: run `docker compose --profile demo up --build -d`. Then open [http://127.0.0.1:3000](http://127.0.0.1:3000).

1. Pick **Bob** and check that **Launch brief** is locked.
2. Pick **Alice**, open **Share Marketing**, search for Bob, and grant **Viewer**.
3. The access list shows **via folder: Marketing**. Switch to Bob and read the brief.
4. Switch back to Alice, open **Manage Marketing** next to the inherited row, and remove Bob. The brief locks again.

Try sharing **Studio** with **Engineering**, then click **Why?** next to Bob's Viewer entry to see his path through the group, workspace, and folder. Share **Marketing** with **Brief Assistant**, then switch to the assistant to confirm that an agent can read the brief. Each browser session gets its own synthetic workspace for 30 minutes. Use **Reset demo** to clear all changes. Mini Drive is a teaching sandbox, not a production identity or tenancy example. Stop OpenFGA with `docker compose down`.

## Use it in your app

- **`@fgakit/server`** mounts behind your own authentication. It checks permissions before writing grants and serves access lists, subject search, and permission checks.
- **`@fgakit/openfga`** wraps a model-pinned SDK client on the server. It reads direct grants, lists effective subjects, and grants or revokes direct tuples.
- **`@fgakit/spicedb`** wraps the official Authzed client on the server. See the [SpiceDB guide](docs/SPICEDB.md) for a sample schema and role mapping.
- **`@fgakit/react`** provides a share client, hooks, and `<Can>` for UI visibility or disabled states. Always enforce permissions again on the server.
- **`@fgakit/core`** contains the shared types. The **shadcn registry** copies ShareDialog, AccessList, and WhyAccess into your project so you can style or change them.

Install the packages directly from npm. See [GitHub Releases](https://github.com/samsonllam/fgakit/releases) for versioned artifacts:

```sh
npm install @fgakit/core @fgakit/server @fgakit/openfga @fgakit/react @openfga/sdk
```

For SpiceDB, install `@fgakit/spicedb` and `@authzed/authzed-node` instead of the OpenFGA adapter and SDK.

Try the [independent project-sharing example](examples/project-sharing/README.md), or see the [integration guide](docs/INTEGRATION.md) for a complete server mount, React example, registry commands, and the limits of inherited access reporting.

## Test and contribute

```sh
npm ci
docker compose --profile spicedb up -d
npx playwright install chromium firefox webkit
npm run check
```

`npm run check` runs unit and live OpenFGA and SpiceDB integration tests, builds the app and registry, runs cross-browser end-to-end tests, and checks the packages in an independent consumer. To test without Docker, use `npm run test:unit`.

See [what changed](CHANGELOG.md), [compatibility](docs/COMPATIBILITY.md), [Contributing](CONTRIBUTING.md), the [MVP spec](docs/MVP-SPEC.md), and the [release runbook](docs/RELEASING.md). For vulnerabilities, see [Security](SECURITY.md).

[MIT License](LICENSE)

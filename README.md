# fgakit

**Add resource sharing to your React app, backed by OpenFGA.** Give users a share dialog, an access list that distinguishes direct and inherited grants, and permission-aware controls. Keep your own authentication, directory and authorization model.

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

Try sharing **Studio** with **Engineering** to see a group grant flow through the workspace and folder to the document. Bob is an Engineering member. Each browser session gets its own synthetic workspace for 30 minutes. Use **Reset demo** to clear all changes. Mini Drive is a teaching sandbox, not a production identity or tenancy example. Stop OpenFGA with `docker compose down`.

## Use it in your app

- **`@fgakit/server`** mounts behind your own authentication. It checks permissions before writing OpenFGA tuples and serves an access list, subject search, and permission checks.
- **`@fgakit/openfga`** wraps a model-pinned SDK client on the server. It reads direct grants, lists effective subjects, and grants or revokes direct tuples.
- **`@fgakit/react`** provides a share client, hooks, and `<Can>` for UI visibility or disabled states. Always enforce permissions again on the server.
- **`@fgakit/core`** contains the shared types. The **shadcn registry** copies the ShareDialog and AccessList source into your project so you can style or change it.

See [GitHub Releases](https://github.com/samsonllam/fgakit/releases) for versioned artifacts. The first npm publication is separate from the GitHub release. Build the packages from this checkout to try them now with `npm run build` and `npm run verify:packages`. Once published, install the packages with:

```sh
npm install @fgakit/core @fgakit/server @fgakit/openfga @fgakit/react @openfga/sdk
```

Try the [independent project-sharing example](examples/project-sharing/README.md), or see the [integration guide](docs/INTEGRATION.md) for a complete server mount, React example, registry commands, and the limits of inherited access reporting.

## Test and contribute

```sh
npm ci
docker compose up -d
npx playwright install chromium firefox webkit
npm run check
```

`npm run check` runs unit and live OpenFGA integration tests, builds the Next.js app and registry, runs cross-browser end-to-end tests, and exercises an independent app installed from all four npm tarballs. To test without Docker, use `npm run test:unit`.

See [compatibility](docs/COMPATIBILITY.md), [Contributing](CONTRIBUTING.md), the [MVP spec](docs/MVP-SPEC.md), and the [release runbook](docs/RELEASING.md). For vulnerabilities, see [Security](SECURITY.md).

[MIT License](LICENSE)

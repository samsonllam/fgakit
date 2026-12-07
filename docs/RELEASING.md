# Release runbook

The app root is private. Publish the workspaces in dependency order: `@fgakit/core`, `@fgakit/server`, `@fgakit/openfga`, `@fgakit/react`, then `@fgakit/spicedb`. The shadcn registry is static JSON, not an npm package. It is served from GitHub Pages at `https://samsonllam.github.io/fgakit/r/<item>.json` and attached to each GitHub release. The same Pages site serves the browser preview of Mini Drive at `https://samsonllam.github.io/fgakit/demo/`.

## Prepare and run the release

1. Bump the root and all workspace versions together. Align internal dependencies, the `^<version>` peer range of `@fgakit/server` in `@fgakit/spicedb`, the `@fgakit/*@^<version>` ranges in `registry.json`, and the independent example. Regenerate the lockfile with `npm install --package-lock-only` and update the changelog.
2. Run the full check with both engines up. Run `npm run verify:registry` (it needs network access) if the registry or the packages it installs changed. Verify the intended package tarballs using `npm run verify:packages -- v0.3.0` (replace with the release tag) after building.
3. Every published package needs [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) with repository `samsonllam/fgakit`, workflow `publish.yml`, environment `npm`, and direct publish permission. A newly added publisher needs a first successful publish within two days. Keep the GitHub `npm` environment limited to release tags and the repository variable `NPM_TRUSTED_PUBLISHING=true`. No npm token is needed in GitHub.
4. Push the release changes and wait for CI. Push the matching stable tag (for example `v0.3.0`) on the verified commit. The tag workflow reruns CI and package verification, publishes using npm OIDC and provenance, and then deploys the registry to GitHub Pages. It skips existing versions only if their npm integrity matches the verified tarball.
5. New packages need an authorized maintainer to publish their first version with npm 2FA before they can have a trusted publisher. After that first manual publish, bind the trusted publisher before the next release. (For v0.2.0, `@fgakit/spicedb` was bootstrapped this way; from v0.3.0 the workflow publishes it like the others.)
6. Download all five published tarballs from npm. Attach them along with the three generated registry items (`share-dialog.json`, `access-list.json`, and `why-access.json`) to the GitHub Release for the matching tag, for people who want to pin a version. Use the changelog for the release notes.

If a run partially publishes workspaces, confirm which packages reached npm and retry the same verified tag. Never change the contents for an existing npm version. Cut a new coordinated release if the intended contents must change.

## The registry and the browser preview on GitHub Pages

The `Deploy registry to GitHub Pages` workflow (`pages.yml`) runs after the publish job succeeds. It rebuilds the registry from the tag and refuses to deploy unless the tag matches the version and the `@fgakit` packages the registry installs are already on npm, so the Pages URL never points at unpublished packages. It also builds the browser preview from the tag (`npm run build:preview`) and serves it under `demo/`, so the preview always shows the released code. The site root sends visitors to this repository.

Pages must use GitHub Actions as its source, and the `github-pages` environment accepts deployments only from `v*` tags. To redeploy without a new release, run the workflow by hand and select the release tag as the ref.

## Verify the public entry points

Run `npm run verify:public -- samsonllam/fgakit` to verify the GitHub release assets, that GitHub Pages serves exactly the registry attached to the release and serves the browser preview at `demo/` with its scripts, and that the published npm packages install. To click through the deployed preview with the browser suite, run `FGAKIT_PREVIEW_URL=https://samsonllam.github.io/fgakit/demo/ npx playwright test -c playwright.preview.config.ts --project=preview-chromium`. Separately verify npm provenance for the OIDC-published packages. A maintainer's initial manual publication will not have GitHub Actions provenance.

If the [public demo](DEPLOYING-DEMO.md) is deployed, pass its HTTPS origin as an optional second argument to `verify:public` and run the browser suite against it one project at a time, for example `FGAKIT_E2E_ORIGIN=https://demo.example.com npx playwright test --project=chromium`.

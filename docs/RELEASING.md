# Release runbook

The app root is private. Publish the workspaces in dependency order: `@fgakit/core`, `@fgakit/server`, `@fgakit/openfga`, `@fgakit/react`, then `@fgakit/spicedb`. The shadcn registry is static JSON, not an npm package.

## Prepare and run the release

1. Bump the root and all workspace versions together. Align internal dependencies and the independent example. Regenerate the lockfile with `npm install --package-lock-only` and update the changelog.
2. Run the full check with both engines up. Verify the intended package tarballs using `npm run verify:packages -- v0.2.0` (replace with the release tag) after building.
3. For each already bootstrapped npm package, set up [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) with repository `samsonllam/fgakit`, workflow `publish.yml`, environment `npm`, and direct publish permission. A newly added publisher needs a first successful publish within two days. Limit the GitHub `npm` environment to release tags, and set the repository variable `NPM_TRUSTED_PUBLISHING=true` only when ready. No npm token is needed in GitHub.
4. Push the release changes and wait for CI. Push the matching stable tag (for example `v0.2.0`) on the verified commit. The tag workflow reruns CI and package verification, then publishes using npm OIDC and provenance. It skips existing versions only if their npm integrity matches the verified tarball.
5. New packages need an authorized maintainer to publish their first version with npm 2FA before they can have a trusted publisher. For v0.2.0, the workflow skips the new `@fgakit/spicedb` workspace. After the workflow succeeds and `@fgakit/core@0.2.0` is available, bootstrap `@fgakit/spicedb@0.2.0` with `npm publish --workspace @fgakit/spicedb --access public` from the verified tag. Bind its trusted publisher when preparing the next release.
6. Download all five published tarballs from npm. Attach them along with the three generated registry items (`share-dialog.json`, `access-list.json`, and `why-access.json`) to the GitHub Release for the matching tag. Use the changelog for the release notes.

If a run partially publishes workspaces, confirm which packages reached npm and retry the same verified tag. Never change the contents for an existing npm version. Cut a new coordinated release if the intended contents must change.

## Verify the public entry points

Run `npm run verify:public -- samsonllam/fgakit` to verify the public GitHub release assets and install the published npm packages. Separately verify npm provenance for the OIDC-published packages. A maintainer's initial manual publication will not have GitHub Actions provenance.

The Mini Drive is kept local. If you choose to deploy the [demo and registry](DEPLOYING-DEMO.md), also pass its HTTPS origin as an optional second argument to `verify:public` and run the browser suite against it using `FGAKIT_E2E_ORIGIN=https://demo.example.com npm run test:e2e`.

# Release runbook

The app root is private. Publish only the four workspaces, in order: `@fgakit/core`, `@fgakit/server`, `@fgakit/openfga`, `@fgakit/react`. The shadcn registry is static JSON and does not need an npm package.

## First publication

1. Set up the GitHub repository and make sure the npm user or organization owns the `@fgakit` scope. If the actual repository differs, update each workspace's `repository.url` before configuring trusted publishing.
2. Review the release commit and run the complete check. Verify the package tarballs against the intended tag using `npm run verify:packages -- v0.1.0` after building. Do not publish until the intended tarballs are reviewed.
3. Bootstrap new packages from an authorized local npm login with 2FA. npm must know the packages before it can attach trusted publishers. For each workspace in the above order, run `npm publish --workspace @fgakit/<name> --access public`. Do not trigger the tag workflow for versions already published during bootstrap.
4. When the next release is ready, configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) for the exact GitHub owner and repository, workflow filename `publish.yml`, and environment `npm`. Configure the matching GitHub environment and restrict who can create release tags. npm requires a first successful publish within two days of creating each trust configuration. The workflow does not need a stored npm token. Document any environment sign-off required by the repository.

## Later releases

1. Bump the root and all workspace versions together. Update internal dependency versions and regenerate the npm lockfile with `npm install --package-lock-only`.
2. Push the release changes through the normal review and CI process. Push a matching stable tag (for example `v0.1.1`) on the verified commit. The tag workflow uses GitHub-hosted runners and reruns the checks before requesting an npm OIDC token.
3. Verify the package versions and provenance on npm. Deploy the `public/r` files to your chosen static host if you want a public shadcn URL. Do not advertise an install or preview URL before verifying it.

If a run partially publishes workspaces, do not change or overwrite published versions. Confirm which versions reached npm and publish only the remaining, unchanged tarballs as the maintainer or cut a new coordinated release.

The public marketing launch and announcement accounts are separate from package publication.

## Verify the public entry points

Set the repository variable `NPM_TRUSTED_PUBLISHING=true` only after bootstrap and trusted-publisher setup. The first tag can create the GitHub Release without re-publishing the bootstrapped packages. Attach the four verified npm tarballs plus `share-dialog.json` and `access-list.json` from `public/r` as versioned release assets. For regular releases, the workflow reruns CI before publishing. Use `gh release create <tag> --verify-tag --title <tag> --generate-notes` when the matching tag and npm packages are verified.

After deploying the [demo and registry](DEPLOYING-DEMO.md), verify the GitHub Release, public npm install, and live registry with `npm run verify:public -- <owner/repo> <https://demo.example.com>`. Run the end-to-end suite against that origin using `FGAKIT_E2E_ORIGIN=https://demo.example.com npm run test:e2e`.

# Changelog

## 0.4.0

- **SpiceDB: a contended owner removal is answered, not thrown.** When removing or demoting an owner conflicts with a concurrent write, `@fgakit/spicedb` reads the owners again and retries. It now also retries after the `ABORTED` that SpiceDB returns when it runs out of its own retries, for owner removals and for every role change. After three conflicts it gives up with nothing changed and the handler answers `409` with `{ "error": "conflict" }`. Before, the adapter threw: after the third failed precondition, and at once for `ABORTED`. Other errors, such as a read-only datastore or an unknown relation, are thrown at once.
- **New `conflict` result.** An adapter's `revoke` and `changeRole` may return `"conflict"` for a change they gave up on. The share handler answers `409` with `{ "error": "conflict" }`, and `@fgakit/react` reports it as "Access changed at the same time. Try again." `last_owner` still means only that the last direct owner cannot be removed or demoted. Existing adapters need no change. Upgrade `@fgakit/server` together with `@fgakit/spicedb`: the 0.3.1 handler answers `204` for a result it does not know. `@fgakit/spicedb` now names `@fgakit/server` as a peer dependency, so npm stops an install that pairs it with an older `@fgakit/server`. Code that calls the SpiceDB adapter's `revoke` or `changeRole` directly must now handle `"conflict"`, where 0.3.1 threw.
- The [SpiceDB guide](docs/SPICEDB.md) now says that the last-owner guard needs serializable writes, and names two setups where it does not hold: Postgres with the hidden `--datastore-relaxed-isolation-level` flag, and CockroachDB whose default isolation level is changed to `READ COMMITTED` while SpiceDB is running. It also notes that `fully_consistent` does not guarantee read-after-write on CockroachDB.
- The compatibility matrix now tests OpenFGA 1.23.0 alongside 1.19.0 and 1.20.0.

## 0.3.1

- **Try Mini Drive in your browser.** Each release now publishes a static browser preview of Mini Drive to GitHub Pages at https://samsonllam.github.io/fgakit/demo/. It uses the same page and registry components as the server demo and runs `@fgakit/server`'s real share handler in the page, so the manage permission, the role ceiling and the grant-target policy are checked by the released code. A small in-memory engine stands in for OpenFGA, including its atomic role change and owner-preserving revoke, and the page says so. Nothing leaves the tab. A new parity test runs the same scenarios against that engine and a real OpenFGA and requires identical answers. Run the server demo to see Mini Drive on OpenFGA.
- The npm packages have no API changes and are published as 0.3.1 so that every version stays aligned. They are now compiled with TypeScript 7, and their JavaScript output is the same as 0.3.0. The preview reaches the in-page handler through `createShareClient`'s existing `fetcher` option, now described in the [integration guide](docs/INTEGRATION.md#add-the-react-ui).

## 0.3.0

- **Change roles in place.** `POST /change` on the share handler replaces a direct role in one request, after checking the manage permission, the host's grant-target policy, and the role ceiling for both the current and the new role. Demoting the last owner returns `409 last_owner` with nothing changed. The OpenFGA and SpiceDB adapters implement the new optional `changeRole` atomically; other adapters get ordered grant and revoke calls that never leave the subject without access or restore a role it did not hold. `@fgakit/react` adds `client.changeRole` and `useChangeRole`.
- **Behavior change: revoke follows the role ceiling.** `POST /revoke` now checks the role ceiling like `/grant` and `/change`: by default an actor can remove only roles up to the highest role they hold. Where `manageRelation` is not the top role (for example `can_share`), a manager who holds only `editor` now gets `403` when removing an owner instead of removing them. Removing your own grant and acting through an inherited role still work. Set `roleCeiling: false` on the policy for the previous behavior.
- **Registry components on your own shadcn primitives.** `share-dialog`, `access-list` and `why-access` now use your app's dialog, button, input, avatar, badge and native-select through `registryDependencies` and theme tokens, so they follow your theme in light and dark mode. They work on the Base UI and Radix bases and need no icon library. **Breaking:** the `fgakit.css` stylesheet and its `--fgakit-*` variables are gone; style the components with your theme or by editing them. The items install from `https://samsonllam.github.io/fgakit/r/<item>.json`, which always serves the latest release.
- **A better share dialog.** Search as you type in an accessible combobox, a role picker on every direct grant, avatars with an optional `avatarUrl` on `Subject` and distinct treatments for groups and AI agents, and an optional Copy link button (`url`). `ShareDialog` gains `url`, `defaultRole` and `className`; `AccessList` gains `roles`, `onRoleChange` and `className`. **Breaking:** `SubjectSearch` is now a combobox with a `selected` prop instead of a search button and a select.
- The OpenFGA adapter's `listUsers: { deadlineDisabled: true }` also needs `OPENFGA_REQUEST_TIMEOUT=0s` on the server, not only `OPENFGA_LIST_USERS_DEADLINE=0s`: reaching the request timeout also ends ListUsers with a partial list and no error. The [integration guide](docs/INTEGRATION.md) now says so.
- `@fgakit/react` hooks keep their previous data while they refresh, and 401 and 403 errors have readable messages.
- Mini Drive moves to Tailwind CSS v4 and shadcn, uses the registry components the way an app would, and has dark mode, a GitHub link and an install hint. Its OpenFGA runs without a ListUsers deadline or request timeout, so its access lists are complete and say so. A production Compose overlay puts it behind Caddy with automatic HTTPS and rate limits; see [Deploy the public demo](docs/DEPLOYING-DEMO.md).
- Not supported yet, on purpose: "anyone with the link" access and email invitations for people without an account. See the [integration guide](docs/INTEGRATION.md#not-supported-yet).

## 0.2.0

- Explain OpenFGA access through direct grants, group membership, and inherited roles with the `why-access` shadcn component and the server's opt-in `/explain` route.
- Search for, share with, and revoke grants from AI agents alongside people and groups. Try it in Mini Drive with Brief Assistant.
- Add the `@fgakit/spicedb` adapter with direct-versus-effective role mapping, transactional last-owner protection, and live integration tests.
- Mini Drive remains runnable locally. The built-in access-path tracer is OpenFGA-only. Explanations may be partial, and are not an audit log.

## 0.1.0

- Initial release of the ShareDialog and AccessList registry items, React hooks and permission controls, Fetch-compatible share handler, and OpenFGA adapter.
- Added the Mini Drive walkthrough, independent npm consumer example, and compatibility matrix.

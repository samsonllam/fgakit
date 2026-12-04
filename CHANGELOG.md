# Changelog

## 0.2.0

- Explain OpenFGA access through direct grants, group membership, and inherited roles with the `why-access` shadcn component and the server's opt-in `/explain` route.
- Search for, share with, and revoke grants from AI agents alongside people and groups. Try it in Mini Drive with Brief Assistant.
- Add the `@fgakit/spicedb` adapter with direct-versus-effective role mapping, transactional last-owner protection, and live integration tests.
- Mini Drive remains runnable locally. The built-in access-path tracer is OpenFGA-only. Explanations may be partial, and are not an audit log.

## 0.1.0

- Initial release of the ShareDialog and AccessList registry items, React hooks and permission controls, Fetch-compatible share handler, and OpenFGA adapter.
- Added the Mini Drive walkthrough, independent npm consumer example, and compatibility matrix.

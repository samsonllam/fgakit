# Project sharing example

This independent Fetch API app imports only the public npm packages. It creates its own OpenFGA model with a `project` resource and a small directory, without Next.js, Better Auth, or Mini Drive source imports.

After npm publication, copy this folder outside the repository, start OpenFGA, then run `npm install && npm test`. Set `FGA_API_URL` if needed. `npm start` exposes the example endpoints on loopback at port 3200. This local-only example uses a fixed synthetic actor. Use your own authenticated session when adapting it.

Before publication, run `npm run build && npm run verify:example` from the repository root to exercise the same app in a temporary consumer installed from npm tarballs. The test starts a real HTTP server and exercises search, grant, list and revoke with the published React package's client.

# Contributing

Use Node.js 22.18+ and npm. From a fresh checkout, run `npm ci`. Docker Compose and Playwright browsers are needed for the full suite. See [the README](README.md) for setup.

- Run `npm run test:unit` for handler and browser-client contracts without Docker.
- Run `npm run test:integration` with OpenFGA up to test real tuples, identities, and inheritance.
- Run `npm run test:spicedb` with the disposable SpiceDB Compose profile to test that adapter.
- Run `npm run build && npm run test:e2e` to test the user-facing demo.
- Run `npm run check` before sending a pull request. Include a regression test for a bug fix.

Keep the public packages independent of Next.js and Better Auth. The Mini Drive app owns demo identity and model setup. The registry source lives in `registry/`; do not edit generated JSON in `public/r`. This project is [MIT licensed](LICENSE).

If reporting a bug, include Node.js and OpenFGA versions and a small example using fake identities. Use the [security policy](SECURITY.md) for non-public vulnerabilities.

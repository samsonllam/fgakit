# Contributing

Thanks for helping. Questions and ideas are welcome in [Discussions](https://github.com/samsonllam/fgakit/discussions); bugs and concrete feature requests go in [issues](https://github.com/samsonllam/fgakit/issues/new/choose). Report vulnerabilities privately through the [security policy](SECURITY.md). Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

Use Node.js 22.18+ and npm. From a fresh checkout, run `npm ci`. Docker Compose and Playwright browsers are needed for the full suite. See [the README](README.md) for setup.

- Run `npm run test:unit` for handler and browser-client contracts without Docker.
- Run `npm run test:integration` with OpenFGA up to test real tuples, identities, and inheritance.
- Run `npm run test:spicedb` with the disposable SpiceDB Compose profile to test that adapter.
- Run `npm run build && npm run build:preview && npm run test:e2e` to test the user-facing demo and its browser preview. `npm run test:integration` includes `test/preview-parity.test.ts`, which holds the preview's in-memory engine to OpenFGA's answers; extend it when Mini Drive's model or flows change.
- Run `npm run verify:registry` after changing `registry/` or the packages it installs. It needs network access and adds the registry items to fresh shadcn apps on the Base UI and Radix bases.
- Run `npm run check` before sending a pull request. New functionality needs automated tests in the same pull request. Include a regression test for a bug fix, and tests for denial cases of any new server behavior.

Keep the public packages independent of Next.js, Tailwind, shadcn and Better Auth. The Mini Drive app owns demo identity and model setup. Its page is `app/mini-drive.tsx`; `app/page.tsx` serves it with the API route for the server demo, and `preview/` builds it as a static export that answers the same routes in the browser. The registry source lives in `registry/` and may use only shadcn primitive APIs shared by the Base UI and Radix bases (no `asChild` or `render`, controlled `open` with `onOpenChange(open)`, a native select for roles) and inline SVG icons. `components/ui` holds the primitives the shadcn CLI generated for Mini Drive. Do not edit the generated JSON in `public/r`. To refresh the README walkthrough, run `npm run build && npm run demo:gif`; for the repository's social preview image, `npm run demo:social`. This project is [MIT licensed](LICENSE).

If reporting a bug, include Node.js, engine, and shadcn base versions and a small example using fake identities.

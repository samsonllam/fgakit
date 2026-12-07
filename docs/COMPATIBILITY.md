# v0.3 compatibility

This is the tested matrix, not an exhaustive list of environments that might work.

| Layer | Versions or profiles exercised |
|---|---|
| Node.js | 22 and 24. Minimum declared version is 22.18. |
| React | 18.3.1 and 19.3.1 in the installed-package example, including rendering the permission UI before the client check. Mini Drive and the registry install check run on React 19. |
| OpenFGA | 1.19.0, 1.20.0 and 1.23.0 with OpenFGA JS SDK 0.9.8. |
| SpiceDB | 1.56.2 with Authzed Node SDK 1.6.1 (live adapter suite on Node 22). |
| shadcn | Registry items added with shadcn CLI 4.24 to new Next.js apps on the Base UI (`base-nova`) and Radix (`radix-nova`) bases, with Tailwind CSS v4. Each app must type-check, build, and pass a scripted run of the share dialog in Chromium in light and dark mode. |
| Browsers | Chromium, Firefox, WebKit desktop, and a mobile WebKit viewport. |

The CI matrix runs live OpenFGA tests and the independent example with installed npm tarballs on OpenFGA 1.19.0 and 1.23.0. The main check runs on 1.20.0, the version Mini Drive starts by default. The browser suite covers keyboard operation of the dialog and its search, focus return, viewport fit, sharing, in-place role changes including the last-owner refusal, revocation, and isolation across visitor sessions. Chromium also runs automated axe scans of the sharing dialog in light and dark mode. This is not a comprehensive accessibility audit or a test on a physical iPhone.

The registry install check runs in its own workflow, on pull requests that touch the registry or the packages it installs and once a week, because it needs create-next-app, npm and the shadcn registry. It does not gate releases.

Reproduce a matrix entry with:

```sh
OPENFGA_VERSION=v1.19.0 docker compose up -d
npm run test:unit && npm run test:integration
npm run build:registry
FGAKIT_EXAMPLE_REACT=18.3.1 npm run verify:example
FGAKIT_REGISTRY_BASES=radix npm run verify:registry
```

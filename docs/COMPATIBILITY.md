# v0.1 compatibility

This is the tested matrix, not an exhaustive list of environments that might work.

| Layer | Versions or profiles exercised |
|---|---|
| Node.js | 22 and 24. Minimum declared version is 22.18. |
| React | 18.3.1 and 19.3.1 in the installed-package example, including rendering the permission UI before the client check. Mini Drive runs on React 19. |
| OpenFGA | 1.19.0 and 1.20.0 with OpenFGA JS SDK 0.9.8. |
| Browsers | Chromium, Firefox, WebKit desktop, and a mobile WebKit viewport. |

The CI matrix runs live OpenFGA tests and the independent example with installed npm tarballs. The browser suite covers keyboard focus and return, viewport fit, sharing and revocation, and isolation across visitor sessions. Chromium also runs an automated axe scan on the sharing dialog. This is not a comprehensive accessibility audit or a test on a physical iPhone.

Reproduce a matrix entry with:

```sh
OPENFGA_VERSION=v1.19.0 docker compose up -d
npm test
npm run build:registry
FGAKIT_EXAMPLE_REACT=18.3.1 npm run verify:example
```

# Host the public demo and registry

Deploy a single Mini Drive container and a **dedicated, in-memory** OpenFGA container behind an HTTPS reverse proxy. This is synthetic demo data only. No external authentication provider, credentials, or production OpenFGA store is needed.

1. On the chosen host, set the exact public origin without a trailing slash. Keep the runtime ports bound to loopback.
2. Start the two services. Point the HTTPS reverse proxy at the app on port 3000, not OpenFGA on port 8080.

```sh
DEMO_ORIGIN=https://demo.example.com docker compose --profile demo up --build -d
```

3. Open the HTTPS URL as a fresh visitor and verify Alice can share while Bob cannot reshare. Use a second browser context to verify isolation, then use **Reset demo**. The same host serves the static registry at `/r/share-dialog.json` and `/r/access-list.json`.

Sandboxes expire after 30 minutes and are discarded when the application restarts. Reset discards the current sandbox immediately. One application instance admits up to 24 simultaneous sandboxes. Put a host-level rate limit on `POST /api/demo/session` for public hosting and do not cache `/api/demo/*`. Do not scale this in-memory demo to multiple app replicas. Recreate both containers when restarting the demo stack so orphan in-memory stores cannot accumulate.

Once packages are available on npm, test the public entry points as described in [the release runbook](RELEASING.md).

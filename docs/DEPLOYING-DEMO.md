# Deploy the public demo

Mini Drive comes in two forms. The **browser preview** at https://samsonllam.github.io/fgakit/demo/ costs nothing to host: each release publishes it to GitHub Pages as static files, and it runs fgakit's share handler in the visitor's browser with a simulated in-memory engine in place of OpenFGA. The **server demo**, which this page covers, runs the same page against a real OpenFGA, so it needs a host.

Mini Drive runs as three containers on one Docker host: the app, a dedicated in-memory OpenFGA, and Caddy. OpenFGA takes its settings from `compose.yaml`, including the ListUsers limits that keep Mini Drive's access lists complete. Caddy is the only published service. It obtains and renews its own HTTPS certificate, rate-limits new sandboxes, and stops caches from storing sandbox responses. The demo uses synthetic data only. It needs no credentials, external identity provider or production OpenFGA store, and must never get any.

## Go live

You need a Linux host with Docker Engine and Docker Compose 2.24 or later, ports 80 and 443 open to the internet, and a DNS record for the demo host name that points to the host. Then, from a checkout of the release you want to show:

```sh
DEMO_DOMAIN=demo.example.com docker compose -f compose.yaml -f compose.prod.yaml --profile demo up -d --build
```

Open `https://demo.example.com` once the certificate is issued, usually within a minute. `docker compose -f compose.yaml -f compose.prod.yaml logs -f proxy` shows its progress.

## Check it

1. As a fresh visitor, check that Bob cannot open Launch brief, that Alice can share Marketing with him, and that Bob cannot reshare. Use a second browser to check that visitors do not see each other's changes, then use **Reset demo**.
2. `curl -sI https://demo.example.com/api/demo/document` returns `401` with `cache-control: no-store` and a `strict-transport-security` header.
3. Run the browser suite from a checkout, one browser profile at a time because each run creates about eight sandboxes: `FGAKIT_E2E_ORIGIN=https://demo.example.com npx playwright test --project=chromium`.
4. After a release, run `npm run verify:public -- samsonllam/fgakit https://demo.example.com` as described in the [release runbook](RELEASING.md).

## Settings

Set these in the environment of the `docker compose` command.

| Variable | Default | Effect |
|---|---|---|
| `DEMO_DOMAIN` | required | Public host name. Caddy gets a certificate for it, and the app accepts writes only from `https://$DEMO_DOMAIN`. |
| `SANDBOX_RATE_LIMIT` | `10` | New sandboxes per client address per 10 minutes. A `POST /api/demo/session` without a sandbox cookie creates one. |
| `SESSION_RATE_LIMIT` | `60` | `POST /api/demo/session` requests per client address per minute, including identity switches. |
| `DEMO_CAPACITY` | `24` | Simultaneous sandboxes in the app. Each holds an in-memory OpenFGA store and user database. When full, new visitors get `503` with `Retry-After: 60`. |

Over a rate limit, Caddy answers `429` with `Retry-After`. Limits are keyed by the address Caddy sees. If you put a CDN or another proxy in front, configure Caddy's `trusted_proxies` and key on `{client_ip}`, or every visitor shares one limit. The same happens if Docker's userland proxy relays IPv6 clients, so publish the ports with IPv6 enabled in Docker or serve the demo over IPv4.

## Operate

- **Update:** check out the new release and run the `up` command again with `--force-recreate`. Recreating OpenFGA with the app discards stores left by sandboxes that were open during a restart.
- **Restart policy:** both services restart on failure. If only the app restarts, open sandboxes are lost and their OpenFGA stores stay in memory until the next recreate.
- **Stop:** `docker compose -f compose.yaml -f compose.prod.yaml --profile demo down`. Keep the volumes: `down -v` deletes the certificate, and issuing many certificates for one name runs into Let's Encrypt rate limits.
- **Scale:** sandboxes and sessions live in one app process. Do not run more than one app replica.

Sandboxes expire after 30 minutes and are discarded when the app restarts. The same host serves the registry at `/r/<item>.json`, but point users at the stable registry on GitHub Pages instead.

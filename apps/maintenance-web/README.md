# maintenance-web

Stands in for `apps/web` while Apollo is down for maintenance. It has no runtime dependencies and never touches Postgres or Redis, so it can run while everything behind the web app is stopped or mid-migration.

| Path           | Response                                                    |
| -------------- | ----------------------------------------------------------- |
| `/health`      | `200`, the same body as web's healthcheck                   |
| `/favicon.ico` | web's `public/favicon.ico`                                  |
| `/api/*`       | `503` JSON with `Retry-After` and `Cache-Control: no-store` |
| anything else  | `503` maintenance page with the same headers                |

- Take the site down by deploying `apps/maintenance-web/Dockerfile` (built from the repo root) in place of `apps/web/Dockerfile`, and bring it back by swapping again. It reads the same `PORT`.
- The page is `src/page.html`. Its colors copy web's dark palette from `src/styles/shadcn.css` and its logo copies `LogoSVG()`, so update them when those change.
- `turbo dev --filter maintenance-web` serves it on port 3003.

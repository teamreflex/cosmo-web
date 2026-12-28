# web

Apollo's web app, built on TanStack Start: React 19 pages rendered by Bun on the server and hydrated in the browser. It reads its own Postgres database and the indexer's, where it writes only staff edits, serial confirmations and share-data media, caches in Redis, searches objekts through Typesense from the browser, and opens trade chat against [apps/chat](../chat/README.md).

Rules for changing this app are in [CLAUDE.md](CLAUDE.md), and how a request flows through it is in [docs/tanstack.md](../../docs/tanstack.md#request-path).

## Running it

From the repo root, after the setup in the root [README](../../README.md):

| Command                             | Does                                                                         |
| ----------------------------------- | ---------------------------------------------------------------------------- |
| `turbo dev --filter web`            | Vite dev server, plus the Docker services the `DEV_*` flags in `.env` select |
| `turbo db:migrate --filter web`     | Applies `drizzle/` migrations to the web DB                                  |
| `turbo preview --filter web`        | Builds and serves the production server (`main.ts`), CSP included            |
| `turbo i18n`                        | Compiles `messages/*.json` into `src/i18n/`; needed before typecheck         |
| `turbo test --filter web`           | The `tests/` suites                                                          |
| `turbo lint typecheck --filter web` | `bun lint` and `bun check`                                                   |

# Apollo

A platform for exploring objekts & gravities from [MODHAUS](https://www.mod-haus.com/)' **[Cosmo: the Gate](https://play.google.com/store/apps/details?id=com.modhaus.cosmo)** app via blockchain data.

**Apollo is not affiliated with, endorsed by or supported by MODHAUS or its artists.**

## Features

- View other user's collections via blockchain data
- View an index of every released objekt, number of copies and how it's obtained
- Fuzzy search through objekt collection metadata
- Create shareable objekt wishlists
- Calendar to see when monthly COMO drops are coming
- View objekt transfers
- Per member, season and class collection progress breakdowns
- Collection completion leaderboards
- View historical and live gravity results
- Objekt price history tracking via user-aggregated sale listings
- Complete objekt trade listing system with chat, transfer tracking and feedback

## Project

- `apps/web`: Core TanStack Start web app deployed at [apollo.cafe](https://apollo.cafe)
- `apps/indexer`: Subsquid blockchain indexer for cataloging Modhaus objekt collections
- `apps/schedules`: Scheduled tasks and queue workers
- `apps/chat`: Trade chat over Effect RPC on a websocket, with encrypted messages
- `apps/erpc`: eRPC config, the proxy the indexer and schedules reach Base through
- `apps/typesense`: Dockerfile for building Typesense with `curl` available
- `apps/proxy`: mitmproxy addons for intercepting COSMO app traffic
- `packages/auth`: Staff roles and permissions, and the account guards
- `packages/chat`: The chat protocol and access policy
- `packages/cosmo`: COSMO related types and API functions
- `packages/database`: `drizzle-orm` schemas for both databases
- `packages/image`: Mirrors objekt images into R2
- `packages/lint`: Shared lint config
- `packages/mail`: The SES sender and react-email templates shared by the web and schedules apps
- `packages/queue`: Redis-backed job queues between the web and schedules apps
- `packages/serial-estimation`: Estimates serials for objekts minted after COSMO stopped publishing them
- `packages/services`: Effect layers shared by the Effect apps (web database, Redis)
- `packages/trades`: Trade and listing rules shared by the web and schedules apps
- `packages/typescript`: Shared tsconfig.json file
- `packages/util`: Shared utility functions
- `packages/util-server`: Shared server-only utilities

## Requirements

- [Bun](https://bun.sh/) 1.5.0+
- [Postgres](https://www.postgresql.org/)
- [Redis](https://redis.io/) or [Valkey](https://valkey.io/)
- [Typesense](https://typesense.org/)
- [AWS SES](https://aws.amazon.com/ses/) credentials
- [Discord OAuth](https://discord.com/developers/docs/topics/oauth2) credentials
- [Twitter OAuth](https://docs.x.com/resources/fundamentals/authentication/oauth-2-0/overview) credentials
- [Docker](https://www.docker.com/) (local development)

## Setup

```bash
git clone git@github.com:teamreflex/cosmo-web.git
cd cosmo-web
bun install
cp .env.example .env
# fill in the empty variables apps/web/src/lib/env/server.ts requires;
# BETTER_AUTH_SECRET is `openssl rand -hex 32`
turbo i18n
# also starts the Docker services DEV_* in .env selects
turbo dev --filter web
# in another terminal, once Postgres is up
turbo db:migrate --filter web
```

## Tooling

- [Bun](https://bun.sh/)
- [Turborepo](https://turborepo.com/)
- [TanStack Start](https://tanstack.com/start/latest/docs/framework/react/overview)
- [Tailwind v4](https://tailwindcss.com/)
- [shadcn/ui](https://ui.shadcn.com/docs)
- [Drizzle ORM](https://orm.drizzle.team/)
- [Effect](https://effect.website/)
- [Subsquid](https://subsquid.io/)
- [Typesense](https://typesense.org/)

## Contributing

For security reasons, PRs will not be accepted. This project is considered _source available_ for the purpose of scrutiny rather than open source for contributions. If a problem needs reporting, please make an issue or post in Discord.

## Branches

- `main`: Production branch deployed to [apollo.cafe](https://apollo.cafe).
- `polygon`: Last copy of the project compatible with the Ramper-based COSMO API and Polygon blockchain, before Modhaus migrated to privy.io + Abstract on 18/04/2025.
- `abstract-nextjs`: Last copy of the project running on Nextjs, before it was migrated to this current stack on 17/01/2026.

## License

Licensed under the [MIT license](https://github.com/teamreflex/cosmo-web/blob/main/LICENSE.md).

## Contact

- **Discord Server**: [discord.gg/A72VRX8FgK](https://discord.gg/A72VRX8FgK)
- **Email**: kyle at reflex.lol
- **Discord**: kairunz
- **Cosmo ID**: Kairu

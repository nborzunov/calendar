# Weekfold

A local-first weekly planner for the things you intend to do, whether they belong on a particular day or on a separate list.

## Features

- Plan entries by day or keep them in named lists.
- Complete and reorder entries using drag-and-drop.
- Schedule recurring entries, including daily, weekday and weekly repetition.
- Carry unfinished entries forward and archive or restore lists and entries.
- Work with a local replica and synchronize changes with the API.

## Architecture

The monorepo shares TypeScript domain rules between a Svelte/Framework7 progressive web app and a Deno/Hono API. A revision-based synchronization protocol reconciles the local replica with server state. The API supports PostgreSQL and uses embedded PGlite for local development without a separate database server.

| Package | Responsibility |
| --- | --- |
| [domain](packages/domain) | Planner rules, recurrence and replica model |
| [api](packages/api) | Authentication, persistence, synchronization and scheduling |
| [web](packages/web) | Responsive progressive web app and local replica |

**Stack:** TypeScript, Svelte, Framework7, Deno, Hono, PostgreSQL, PGlite and Vite.

## Local development

Requirements: Node.js 20 or later, npm and Deno.

```bash
npm ci
npm run dev:api
```

In another terminal:

```bash
npm run dev:web
```

Open [http://127.0.0.1:5174](http://127.0.0.1:5174). The Vite server proxies API requests to port 8787. Without `DATABASE_URL`, the development server stores data in a local PGlite directory. Sign-in codes are printed to the API console unless an email provider is configured.

## Verification

```bash
npm test
npm run typecheck
npm run build
```

The domain and API test suites cover the replica, recurring entries, carry-over, authentication, lists and synchronization.

## License

[MIT](LICENSE)

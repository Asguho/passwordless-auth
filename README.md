# @asguho/passwordless-auth

A [Svelte CLI community add-on](https://svelte.dev/docs/cli/community) for SvelteKit 3. It turns the RPC helpers created by [agentic guardrails](https://github.com/Asguho/sveltekit-agentic-guardrails) into authenticated remote functions and adds email codes, database sessions and a device list.

The [last standalone demo](https://github.com/Asguho/passwordless-auth/tree/e5c2f78d9036ed77ca8b5ea1b960e9dd0d9380cb) includes the old Bun container and deployment files.

## Install

Start with a TypeScript app in a Vite+ monorepo. Use the default `src/lib`, `src/routes`, `#lib/*` imports and root URL. The generated server uses Node.js crypto. If Vite+ generated `plugins: lazyPlugins(() => [...])` in the app's `vite.config.ts`, change it to `plugins: [...]` and remove the unused `lazyPlugins` import before running the Tailwind add-on. Keep the existing plugin entries.

After both scoped packages are published, run these commands from the app directory. For development, use the [local checkouts](#local-checkouts).

```sh
npx sv add tailwindcss="plugins:none"
npx sv add drizzle="database:sqlite+client:libsql"
npx sv add @asguho/sveltekit-agentic-guardrails
npx sv add @asguho/passwordless-auth
vp install
```

For PostgreSQL, choose `drizzle="database:postgresql+client:postgres.js+docker:yes"` instead and start PostgreSQL. Run the workspace checks from the root after installation.

Check `DATABASE_URL` first. For a fresh, disposable development database, run `vp run db:push` and `vp dev`. For an existing application, review `vp run db:generate` output and apply the migration through your deployment process. The add-on leaves the home page and `.env` intact. It does not import accounts or sessions from the former demo.

1. Visit `/login` and submit an email address. In development with both delivery settings blank, read the code in the server terminal. Use this mode only on a private development machine.
2. Enter the code in the same browser at `/otp`. Successful verification creates the account on first use and starts a session.
3. At `/profile`, review the active sessions, revoke another device or sign out. An anonymous visit to this page redirects to `/login`.

### Local checkouts

Clone [guardrails](https://github.com/Asguho/sveltekit-agentic-guardrails) and [passwordless-auth](https://github.com/Asguho/passwordless-auth) alongside each other. In each checkout, run `pnpm install --frozen-lockfile && pnpm build`. From the SvelteKit app directory, adjust the paths and run the local add-ons together.

```sh
GUARDRAILS="$HOME/Github/sveltekit-agentic-guardrails"
AUTH="$HOME/Github/passwordless-auth"
npx sv add tailwindcss="plugins:none" drizzle="database:sqlite+client:libsql" \
  "file:$GUARDRAILS" "file:$AUTH" --no-install --package-manager pnpm
```

Set `devDependencies["@asguho/sveltekit-agentic-guardrails"]` in the app and root manifests to `file:/absolute/path/to/sveltekit-agentic-guardrails` for local testing. Run `vp install` from the workspace root. Keep absolute paths out of shared commits.

If you use [guardrails at a95044a](https://github.com/Asguho/sveltekit-agentic-guardrails/tree/a95044aad39858c424e3b13c83c3efb2ae750298), its lint rules also apply to the stock Tailwind and Drizzle files. For the minimal SQLite template, make these changes before `vp fmt` and `pnpm ready`.

- In `src/routes/+layout.svelte`, use `import stylesheet from './layout.css?url'` and put `<link rel="stylesheet" href={stylesheet} />` inside `<svelte:head>`.
- In `drizzle.config.ts` and `src/lib/server/db/index.ts`, wrap each missing-database-URL throw in braces.
- In `src/lib/server/db/index.ts`, import the tables by name from `./schema.ts` and pass them to Drizzle as `const schema = { authChallenge, authRateLimit, authSession, authUser, task }`. Include any other tables and relations your own app uses.

## RPC policy

The installer replaces the plain guardrails exports in `src/lib/server/rpc.ts`. Review existing remote functions when adopting the new defaults. It stops before writing if it detects custom RPC logic or a conflicting generated file. Reapplying the add-on to a complete installation leaves your edits in place.

| Helper from `#lib/server/rpc.ts` | Handler without input | Handler with a Standard Schema | Missing session      |
| -------------------------------- | --------------------- | ------------------------------ | -------------------- |
| `query`                          | `(user)`              | `(data, user)`                 | Redirect to `/login` |
| `command`                        | `(user)`              | `(data, user)`                 | HTTP 401             |
| `form`                           | `(user)`              | `(data, issue, user)`          | Redirect to `/login` |

```ts
import { query } from "#lib/server/rpc.ts";

export const myAccount = query(({ id, email }) => ({ id, email }));
```

The user includes `id`, `email` and `sessionId`. Scope database operations to this identity and check authorization for the resource. Use `publicQuery`, `publicCommand` or `publicForm` for explicitly anonymous entry points, such as requesting and verifying a code. `await currentUser()` returns the user or `null`. Keep `prerender` public.

- `src/lib/features/auth/` contains the remote functions and UI. Routes import its `index.ts`.
- `src/lib/server/auth/` holds delivery, cookie and database operations shared across features.
- `src/lib/server/db/passwordless.ts` defines `auth_user`, `auth_session`, `auth_challenge` and `auth_rate_limit`. The existing Drizzle schema re-exports these tables.
- `tests/passwordless-auth.test.ts` checks the RPC policy. Run it with `vp test run tests/passwordless-auth.test.ts` in the app. The installer keeps existing test scripts and sets `test` to `vp test run` if missing.
- `src/env.ts`, `.env.example` and `AGENTS.md` document the new settings and coding conventions. The generated app owns this code.

## Email delivery

Set the following private variables in the server environment. Outside development, missing settings cause delivery to fail. The server never prints a production code.

```dotenv
PASSWORDLESS_EMAIL_URL=https://mail.example.com/send-login-code
PASSWORDLESS_EMAIL_TOKEN=replace-with-a-private-token
```

Supply an HTTPS endpoint that accepts a JSON POST with `Authorization: Bearer <token>` and delivers the code to the specified address. Return a 2xx response within ten seconds. Redirects and failed deliveries invalidate the challenge. Keep codes, headers and request bodies out of email service logs.

```json
{ "email": "person@example.com", "code": "042381", "expiresInSeconds": 300 }
```

Codes are bound to an HttpOnly challenge cookie, expire after five minutes and allow five attempts. A successful verification consumes the challenge in a transaction. The database holds a keyed code digest and hashed session tokens. Sessions expire after 30 days. Production cookies use the `__Host-` prefix and require HTTPS.

The database limits code requests to three per email and fifteen per client address per 15 minutes. Configure your adapter and trusted proxy to provide the correct client address. Review the limits and open account registration policy for your deployment.

## Development

Use Node.js 22.18+ and pnpm. The installer tests use real Svelte CLI project templates and both supported Drizzle clients.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm check
npm pack --dry-run
```

For an integration test, run `vp build` in a freshly generated SQLite app. From this checkout run the following command. It exercises the built SvelteKit server with a disposable database and an in-process email stub.

```sh
pnpm run test:app /absolute/path/to/my-workspace/apps/web
```

The npm name is independent of the GitHub checkout name. To release the add-ons, an authorized publisher for the `@asguho` scope must publish guardrails first, then this package. Review the archive contents and use [npm's scoped public package workflow](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages).

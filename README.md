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

Generate a private `AUTH_SECRET` with `openssl rand -base64 32`. Put the result in the app’s local `.env` and use a separate production secret shared by all replicas. Rotating it invalidates issued tokens and outstanding codes.

Check `DATABASE_URL` first. For a fresh, disposable development database, run `vp run db:push` and `vp dev`. For an existing application, review `vp run db:generate` output and apply the migration through your deployment process. The add-on leaves the home page and `.env` intact. It does not import accounts or sessions from the former demo.

1. Visit `/login` and submit an email address. In development with both delivery settings blank, read the code in the server terminal. Use this mode only on a private development machine.
2. Enter the code in the same browser at `/otp`. Successful verification creates the account on first use and starts a session.
3. At `/profile`, review the active sessions, revoke another device or sign out. An anonymous visit to this page redirects to `/login`.

### Local checkouts

For a fresh test application, run `pnpm run demo` in the sibling `sveltekit-agentic-guardrails` checkout after installing both repositories. It generates an isolated SQLite app from the local add-ons and runs the checks and sign-in flow.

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
- In `src/lib/server/db/index.ts`, import the tables by name from `./schema.ts` and pass them to Drizzle as `const schema = { sessionTable, userTable, task }`. Include any other tables and relations your own app uses.

## RPC policy

The installer adds `src/hooks.server.ts` and stops if a server hook already exists. To keep an existing hook, move it to a separate module before installation and use SvelteKit’s `sequence(handleAuth, existingHandle)` in the generated hook. Import `handleAuth` from `#lib/features/auth/server/index.ts`.

The installer replaces the stock guardrails RPC module in `src/lib/server/rpc.ts`. Review existing remote functions when adopting the new defaults. It stops before writing if it detects custom RPC logic or a conflicting generated file. Reapplying the add-on to a complete installation leaves your edits in place.

| Helper from `#lib/server/rpc.ts` | Handler without input | Handler with a Standard Schema | Missing session      |
| -------------------------------- | --------------------- | ------------------------------ | -------------------- |
| `query`                          | `({ user })`          | `(data, { user })`             | Redirect to `/login` |
| `command`                        | `({ user })`          | `(data, { user })`             | HTTP 401             |
| `form`                           | `({ user })`          | `(data, issue, { user })`      | Redirect to `/login` |

```ts
import { query } from "#lib/server/rpc.ts";

export const myAccount = query(({ user }) => ({ id: user.id, email: user.email }));
export const welcome = query({ authorized: false }, () => "Welcome");
export const staffEmail = query(
  { authorized: (user) => user.email.endsWith("@example.org") },
  ({ user }) => user.email,
);
```

The final argument also includes `cookies`, `request`, `locals`, `getClientAddress` and `fetch`. Only forms and commands can set or delete cookies. Pass required fields to helpers. The RPC implementation calls `getRequestEvent()` before awaiting authorization. Existing handlers that took a user directly should destructure `{ user }` instead.

The user includes `id`, `email` and `sessionId`. Scope database operations to this identity and check authorization for the resource. Pass options immediately before the handler, after any schema. Omitted options and `{ authorized: true }` require a user. A synchronous or asynchronous predicate runs after sign-in and returns HTTP 403 on denial. Use `{ authorized: false }` for anonymous entry points such as requesting and verifying a code. Their context includes `user` as a user or `null`. Keep `prerender` public.

- `src/lib/features/auth/` contains the remote functions and UI. Routes import its `index.ts`.
- `src/lib/server/auth/` holds JWT, TOTP, delivery and cookie helpers. Feature database access lives in `src/lib/features/auth/queries/users.ts` and `sessions.ts`. Call `Users.getByEmail(email)` or `Sessions.getByUserId(user.id)`. Forms and JWT payloads use Zod 4 schemas.
- `src/lib/server/db/passwordless.ts` defines the original `user` and `session` tables with integer IDs. The existing Drizzle schema re-exports these tables.
- `tests/passwordless-auth.test.ts` checks the RPC policy. Run it with `vp test run tests/passwordless-auth.test.ts` in the app. The installer keeps existing test scripts and sets `test` to `vp test run` if missing.
- `src/env.ts`, `.env.example` and `AGENTS.md` document the new settings and coding conventions. The generated app owns this code.

## Email delivery

Set the following private variables in the server environment. Outside development, missing settings cause delivery to fail. The server never prints a production code.

```dotenv
PASSWORDLESS_EMAIL_URL=https://mail.example.com/send-login-code
PASSWORDLESS_EMAIL_TOKEN=replace-with-a-private-token
```

Supply an HTTPS endpoint that accepts a JSON POST with `Authorization: Bearer <token>` and delivers the code to the specified address. Return a 2xx response within ten seconds. A failed delivery or redirect leaves the browser’s previous verification cookie unchanged. Keep codes, headers and request bodies out of email service logs.

```json
{ "email": "person@example.com", "code": "042381", "expiresInSeconds": 300 }
```

The browser gets a signed `verification` cookie with the email and a fresh nonce. The six-digit TOTP uses both values. The cookie expires after five minutes. Production cookies use the `__Host-` prefix and require HTTPS.

The in-memory limiter allows ten combined send and verify attempts per email and client address in a rolling 15-minute window. Used and replaced nonces are tracked in memory for five minutes. Restarting a process clears both protections. For multiple workers, use shared storage for rate limits and atomic nonce consumption.

## JWT cookies

Define each cookie’s name, Zod schema and lifetime in seconds in `src/lib/server/auth/session.ts`. The JWT helper returns the arguments for SvelteKit’s cookie API. Forms and the server hook handle the actual reads and writes.

```ts
const user = await userCookie.verify(cookies.get(userCookie.name));
cookies.set(...(await userCookie.create(identity)));
cookies.delete(userCookie.name, userCookie.options);
```

Verification returns `null` for missing, expired, malformed or mismatched tokens. Signing validates the payload and strips fields outside the configured object schema.

## Session renewal

Sign-in sets a five-minute `user` JWT and a 30-day `session` JWT. When both match, the hook reads the identity without a database query. When the user JWT expires, the hook looks up the user, updates the session’s `issuedAt` and renews both cookies, including on GET. Revocation can take up to five minutes to affect cached access. The device list shows stored sessions, including expired ones until removed.

The previous add-on used `auth_user` and `auth_session` with UUIDs. Review the migration and account mapping before switching an existing database. Reapplying the installer does not migrate data or upgrade app-owned source files.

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

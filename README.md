# @asguho/passwordless-auth

A [Svelte CLI community add-on](https://svelte.dev/docs/cli/community) for SvelteKit 3. It turns the RPC helpers created by [agentic guardrails](https://github.com/Asguho/sveltekit-agentic-guardrails) into authenticated remote functions and adds email verification, first-time registration and database sessions. The install is headless. Reference pages and components live in [demo/src](demo/src).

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

### Registration and sign-in

Build your pages with the forms and queries exported by `#lib/features/auth/index.ts`. Customize the default redirect destinations in `src/lib/server/auth-routes/index.ts`. The installer leaves existing routes and components untouched.

| Demo page   | RPC                                                            | Behavior                                                                                                                                                        |
| ----------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/login`    | `requestCode`                                                  | Submit `email` and read the development code in the terminal.                                                                                                   |
| `/otp`      | `verifyCode`                                                   | Submit `_code`. Returning users go straight to their profile. New users receive a signed 15-minute registration cookie containing the verified email.           |
| `/register` | `register`                                                     | Submit `name`. The server trims it, requires 1–100 characters, and takes the email only from the cookie. Only then does it create the user and start a session. |
| `/profile`  | `getUserOrLogin`, `getAllSessions`, `deleteSession`, `signOut` | Show the user and manage sessions. Use `getUser` on public pages where anonymous access is allowed.                                                             |

An abandoned registration leaves no account or session. A duplicate registration cannot overwrite an existing account or sign in as its owner.

To add a field such as age, add the Drizzle column, validate the input in the `register` Zod schema and add the field to your form. The insert receives the validated fields. Keep server-managed fields out of that schema. `User` is the entire Drizzle select row and `SessionUser` adds the session ID. Update the cached user schema in `cookies.ts` to match. The user JWT and user queries are visible to the client, so keep private data in a separate table or define a narrower session identity before adding private columns.

For existing users, backfill real names before applying the non-null constraint. The installer does not migrate existing data.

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

The installer adds `src/hooks.server.ts` and stops if a server hook already exists. To keep an existing hook, move it to a separate module before installation and use SvelteKit’s `sequence(handleAuth, existingHandle)` in the generated hook. The hook calls `authenticate(event.cookies)` and sets `event.locals.user` before the next handler runs.

The installer replaces the stock guardrails RPC module in `src/lib/server/rpc.ts`. Set `access` on every existing query, command and form. It stops before writing if it detects custom RPC logic or a conflicting generated file. Reapplying the add-on to a complete installation leaves your edits in place.

| Helper from `#lib/server/rpc.ts` | Handler without input | Handler with a Standard Schema | Missing session      |
| -------------------------------- | --------------------- | ------------------------------ | -------------------- |
| `query`                          | `({ user })`          | `(data, { user })`             | Redirect to `/login` |
| `command`                        | `({ user })`          | `(data, { user })`             | HTTP 401             |
| `form`                           | `({ user })`          | `(data, { user, issue })`      | Redirect to `/login` |

```ts
import { query } from "#lib/server/rpc.ts";

export const myAccount = query({ access: "authenticated" }, ({ user }) => ({
  id: user.id,
  email: user.email,
}));
export const welcome = query({ access: "public" }, () => "Welcome");
export const staffEmail = query(
  { access: (user) => user.email.endsWith("@example.org") },
  ({ user }) => user.email,
);
```

The final argument also includes `cookies`, `request`, `locals`, `getClientAddress` and `fetch`. Only forms and commands can set or delete cookies. Pass required fields to helpers. The RPC implementation calls `getRequestEvent()` before awaiting authorization. When migrating, move the positional schema into `input`, replace `authorized` with `access`, and destructure `issue` from the form event. Without input, pass `{ access: "authenticated" }` or another explicit policy before the handler.

The user includes `id`, `email`, `name` and `sessionId`. Scope database operations to this identity and check authorization for the resource. Use `form({ input: schema, access: "public" }, handler)` for anonymous entry points. Public handlers receive a user or `null`. Use `access: "authenticated"` to require sign-in. A synchronous or asynchronous predicate runs after sign-in and returns HTTP 403 on denial. Keep `prerender` public.

- `src/lib/features/auth/` contains the remote functions and server logic. Routes import its `index.ts`.
- `src/lib/features/auth/server/` owns sign-in, OTP delivery and verification, the authenticated identity and cookie policy. The installer extends `App.Locals.user` in `src/app.d.ts`. Its type combines the full user row with the session ID. Zod validates the cookie payload at runtime.
- `src/lib/server/jwt/index.ts` and `src/lib/server/rate-limit/index.ts` expose reusable JWT and rate-limiting functions.
- Feature database access lives in `src/lib/features/auth/queries/users.ts` and `sessions.ts`. Call `Users.getByEmail(email)` or `Sessions.getByUserId(user.id)`. Forms and JWT payloads use Zod 4 schemas.
- `src/lib/server/db/passwordless.ts` defines the original `user` and `session` tables with integer IDs. The existing Drizzle schema re-exports these tables. The installer appends named exports for both tables and the helpers in `results.ts` to `src/lib/server/db/index.ts`. Queries import everything from this entry point.
- `tests/passwordless-auth.test.ts` checks the RPC policy. Run it with `vp test run tests/passwordless-auth.test.ts` in the app. The installer keeps existing test scripts and sets `test` to `vp test run` if missing.
- `src/env.ts`, `.env.example` and `AGENTS.md` document the new settings and coding conventions. The generated app owns this code.

## Email delivery

In development, the server prints the sign-in code to the terminal. Production sign-in stops with “No email provider configured.” Implement `sendOTPCode` in `src/lib/features/auth/server/otp.ts` with your email provider before deploying. For asynchronous delivery, make the function async and await it in `requestCode` before setting cookies. Keep codes out of production logs.

The browser gets a signed `verification` cookie with the email and a fresh nonce. The six-digit TOTP uses both values. The cookie expires after five minutes. Production cookies use the `__Host-` prefix and require HTTPS.

Signing in clears the verification cookie in the browser. Resending replaces it. The server does not track consumed nonces, so anyone retaining a code and its matching cookie can create additional sessions until expiry, even after sign-out.

The in-memory limiter allows ten combined send and verify attempts per email and client address in a rolling 15-minute window. Restarting a process resets the limits. For multiple workers, use shared storage for rate limits.

## JWT cookies

Configure cookies and their lifetimes in seconds in `src/lib/features/auth/server/cookies.ts`. The verification cookie and OTP share the same lifetime. The JWT helper returns the arguments for SvelteKit’s cookie API. Forms and the server hook handle the actual reads and writes.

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

For an integration test, use the built SQLite app with reference pages generated by `pnpm run demo` in Guardrails. From this checkout run the following command. It verifies that the production build refuses sign-in without a provider, then exercises the complete flow with terminal delivery in a disposable copy and a temporary database.

```sh
pnpm run test:app /absolute/path/to/my-workspace/apps/web
```

The npm name is independent of the GitHub checkout name. To release the add-ons, an authorized publisher for the `@asguho` scope must publish guardrails first, then this package. Review the archive contents and use [npm's scoped public package workflow](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages).

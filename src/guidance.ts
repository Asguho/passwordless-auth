export const heading = "## Passwordless authentication";

export const authGuidance = `${heading}

- The add-on installs no pages. Import \`requestCode\`, \`verifyCode\` and \`register\` from \`#lib/features/auth/index.ts\`. The form fields are \`email\`, \`_code\` and \`name\` respectively. Set the four redirect destinations in \`src/lib/server/auth-routes/index.ts\`.
- After email verification, existing users sign in immediately. New users receive a 15-minute registration cookie. Only \`register\` creates the user, using the email from that cookie. Never accept an email or privileged fields from the registration form.
- To extend registration, update the Drizzle user table, the Zod schema in \`register\` and your form. \`User\` is the full select row. Review the cached user schema in \`cookies.ts\` and both user queries before exposing more fields. Keep private data out of JWTs and RPC responses.
- Use \`getUser\` for optional access and \`getUserOrLogin\` for required access. Manage sessions with \`getAllSessions\`, \`deleteSession\` and \`signOut\`.
- Import \`query\`, \`command\` and \`form\` from \`#lib/server/rpc.ts\`. Every call requires an explicit \`access\` option. Use \`query({ access: "authenticated" }, ({ user }) => …)\` or \`query({ access: "authenticated", input: schema }, (data, { user }) => …)\`. Validated forms receive \`(data, { user, issue })\`.
- Use \`access: "authenticated"\` to require sign-in explicitly. Use \`{ access: "public" }\` only for anonymous entry points. These handlers receive \`user\` as a user or \`null\` in the same context. Only prerender public data.
- Use \`{ access: (user) => canAccess(user.id) }\` for extra checks. Return a boolean or a promise of one. Scope each read and write to the authenticated user in the feature’s \`queries/\` directory.
- Keep sign-in, cookie policy, OTP verification and delivery in \`features/auth/server/\`. Reuse \`#lib/server/jwt/index.ts\` and \`#lib/server/rate-limit/index.ts\` for the underlying operations. Import tables, result helpers and the client together from \`#lib/server/db/index.ts\` in feature queries.
- Development prints codes to the server terminal. Implement \`sendOTPCode\` in \`features/auth/server/otp.ts\` before deploying. Production has no default provider.
- Keep \`handleAuth\` in the server hook sequence before handlers that read \`event.locals.user\`. The user fields come from Drizzle select types. The hook renews the user and session JWTs before rendering or running remote functions. Revocation can take up to five minutes to affect cached access. Recheck live permissions for sensitive operations.
- A code and its matching verification cookie can be reused until expiry. Rate limits live in process memory and need shared storage across workers.
- Keep \`AUTH_SECRET\`, codes and tokens private. Compose UI through \`#lib/features/auth/index.ts\`. Run \`vp test run tests/passwordless-auth.test.ts\` after changing authorization.
`;

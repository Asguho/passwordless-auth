export const heading = "## Passwordless authentication";

export const authGuidance = `${heading}

- Import \`query\`, \`command\` and \`form\` from \`#lib/server/rpc.ts\`. By default they require a user. Use \`query(({ user }) => …)\` or \`query(schema, (data, { user }) => …)\`. Validated forms receive \`(data, issue, { user })\`.
- Put options immediately before the handler. Use \`{ authorized: false }\` only for anonymous entry points. These handlers receive \`user\` as a user or \`null\` in the same context. Only prerender public data.
- Use \`{ authorized: (user) => canAccess(user.id) }\` for extra checks. Return a boolean or a promise of one. Scope each read and write to the authenticated user in the feature’s \`queries/\` directory.
- Keep \`handleAuth\` in the server hook. It renews the user and session JWTs before rendering or running remote functions. Revocation can take up to five minutes to affect cached access. Recheck live permissions for sensitive operations.
- Rate limits and used verification nonces live in process memory. Multi-worker deployments need shared state for both.
- Keep \`AUTH_SECRET\`, codes and tokens private. Compose UI through \`#lib/features/auth/index.ts\`. Run \`vp test run tests/passwordless-auth.test.ts\` after changing authorization.
`;

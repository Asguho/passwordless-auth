export const heading = "## Passwordless authentication";

export const authGuidance = `${heading}

- In feature \`*.remote.ts\` files, import helpers from \`#lib/server/rpc.ts\`. The default \`query\`, \`command\` and \`form\` check a database session before calling your handler.
- With no input, use \`query((user) => …)\`. With a Standard Schema, use \`query(schema, (data, user) => …)\`, \`command(schema, (data, user) => …)\` or \`form(schema, (data, issue, user) => …)\`. Scope each read and write to the authenticated user and check resource permissions on the server.
- Review every use of \`publicQuery\`, \`publicCommand\` and \`publicForm\`. Anyone can invoke them. Use \`currentUser()\` for optional identity. Only prerender public data.
- Compose auth UI through \`#lib/features/auth/index.ts\` in routes. Keep auth shared by all features in \`src/lib/server/auth/\`. Never expose codes, cookie tokens or token hashes in responses.
- Run \`vp test run tests/passwordless-auth.test.ts\` in this app after changing RPC policy. Check anonymous access, invalid and reused codes, sign-in, session revocation and sign-out using a disposable database and local delivery.
`;

import { createHash } from "node:crypto";
import { existsSync, globSync, readFileSync } from "node:fs";
import path from "node:path";

import { coerceVersion, js, loadFile, parse, transforms } from "@sveltejs/sv-utils";
import { defineAddon, defineAddonOptions } from "sv";

import { authGuidance, heading } from "./guidance.ts";

const guardrails = "@asguho/sveltekit-agentic-guardrails";
const rpc = "src/lib/server/rpc.ts";
const database = "src/lib/server/db";
const schema = `${database}/schema.ts`;
const dbEntry = `${database}/index.ts`;
const tables = `${database}/passwordless.ts`;
const rpcTest = "tests/passwordless-auth.test.ts";
const templates = path.resolve(import.meta.dirname, "../templates");
const authExports = 'export { sessionTable, userTable } from "./passwordless.ts";';

type AppManifest = {
  imports?: Record<string, unknown>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

// Only replace the unmodified guardrails context template or the legacy re-export.
const guardrailsContextHashes = new Set([
  "2b9d8f80192b8da3649e9bcf48caa9da4a4fb9f3b419b57d19ed6b9f1a9ad114",
  "930a037c03661b33206e3db11da3a4d3a296910e3573ffc1dcbc20661331cc8d",
]);

function isGuardrailsRpc(source: string) {
  const digest = createHash("sha256").update(source.replaceAll("\r\n", "\n").trim()).digest("hex");
  if (guardrailsContextHashes.has(digest)) return true;
  const { ast, comments } = parse.script(source);
  const [statement] = ast.body;
  if (
    ast.body.length !== 1 ||
    comments.list().length > 0 ||
    statement?.type !== "ExportNamedDeclaration" ||
    statement.source?.value !== "$app/server"
  )
    return false;
  const names = new Set<string>();
  for (const { local, exported } of statement.specifiers) {
    if (
      local.type !== "Identifier" ||
      exported.type !== "Identifier" ||
      local.name !== exported.name
    )
      return false;
    names.add(local.name);
  }
  names.delete("getRequestEvent");
  return (
    names.size === 4 && ["query", "command", "form", "prerender"].every((name) => names.has(name))
  );
}

function driver(source: string) {
  const { ast } = parse.script(source);
  const exportsDb = ast.body.some(
    (statement) =>
      statement.type === "ExportNamedDeclaration" &&
      statement.declaration?.type === "VariableDeclaration" &&
      statement.declaration.declarations.some(
        ({ id }) => id.type === "Identifier" && id.name === "db",
      ),
  );
  if (!exportsDb) return undefined;
  for (const client of ["libsql", "postgres-js"] as const) {
    if (js.imports.find(ast, { from: `drizzle-orm/${client}`, name: "drizzle" }).statement)
      return client;
  }
  return undefined;
}

function tableSource(source: string, client: "libsql" | "postgres-js") {
  if (client === "postgres-js") return source;
  return source
    .replace(
      'import { pgTable, serial, integer, varchar, timestamp } from "drizzle-orm/pg-core";',
      'import { sql } from "drizzle-orm";\nimport { sqliteTable, integer, text } from "drizzle-orm/sqlite-core";',
    )
    .replaceAll("pgTable", "sqliteTable")
    .replaceAll("serial(", "integer(")
    .replaceAll(".primaryKey()", ".primaryKey({ autoIncrement: true })")
    .replaceAll("varchar", "text")
    .replace(/timestamp\(([^)]+)\)/u, 'integer($1, { mode: "timestamp" })')
    .replace(".defaultNow()", ".default(sql`(unixepoch())`)");
}

function appLocals(source: string) {
  const script = parse.script(source);
  const locals = js.kit.addGlobalAppInterface(script.ast, { name: "Locals" });
  if (locals.body.body.some((member) => js.common.hasTypeProperty(member, { name: "user" })))
    return;
  locals.body.body.push(
    js.common.createTypeProperty(
      "user",
      'import("#lib/features/auth/server/index.ts").SessionUser | null',
    ),
  );
  return script.generateCode();
}

function privateEnvironment(source: string) {
  const script = parse.script(source);
  for (const statement of script.ast.body) {
    if (
      statement.type !== "ExportNamedDeclaration" ||
      statement.declaration?.type !== "VariableDeclaration"
    )
      continue;
    const [declaration] = statement.declaration.declarations;
    const call = declaration?.init;
    if (
      declaration?.id.type !== "Identifier" ||
      declaration.id.name !== "variables" ||
      call?.type !== "CallExpression" ||
      call.callee.type !== "Identifier" ||
      call.callee.name !== "defineEnvVars"
    )
      continue;
    const [variables] = call.arguments;
    if (variables?.type !== "ObjectExpression") return;
    if (js.object.findProperty(variables, { name: "AUTH_SECRET" })) return;
    js.object.property(variables, {
      name: "AUTH_SECRET",
      fallback: js.common.parseExpression('({ description: "32 random bytes in base64" })'),
    });
    return script.generateCode();
  }
}

function exampleEnvironment(source: string) {
  if (/^\s*AUTH_SECRET\s*=/mu.test(source)) return false;
  return [
    source.trimEnd(),
    "# Generate AUTH_SECRET with openssl rand -base64 32.",
    "AUTH_SECRET=\n",
  ].join("\n");
}

export default defineAddon({
  id: "passwordless-auth",
  shortDescription: "email codes and session-aware remote functions for SvelteKit",
  homepage: "https://github.com/Asguho/passwordless-auth",
  options: defineAddonOptions().build(),

  setup: ({ isKit, language, unsupported, runsAfter }) => {
    if (!isKit || language !== "ts") unsupported("Requires SvelteKit with TypeScript");
    runsAfter("tailwindcss");
    runsAfter("drizzle");
    runsAfter("sveltekit-agentic-guardrails");
  },

  run: ({ cwd, directory, dependencyVersion, sv, cancel }) => {
    const kit = coerceVersion(dependencyVersion("@sveltejs/kit") ?? "");
    if (kit.major !== undefined && kit.major !== 3) {
      return cancel("Passwordless auth requires SvelteKit 3.");
    }
    const manifest = JSON.parse(loadFile(cwd, "package.json")) as AppManifest;
    if (directory.lib !== "src/lib" || manifest.imports?.["#lib/*"] !== "./src/lib/*") {
      return cancel("Passwordless auth expects src/lib and the default #lib/* import mapping.");
    }
    const source = loadFile(cwd, rpc);
    if (!dependencyVersion(guardrails) || !source) {
      return cancel(`Run sv add ${guardrails} first to create ${rpc}.`);
    }
    const config = loadFile(cwd, schema);
    const dbSource = loadFile(cwd, dbEntry);
    const client = driver(dbSource);
    if (!dependencyVersion("drizzle-orm") || !client || !config) {
      return cancel("Requires sv add drizzle with SQLite (libsql) or PostgreSQL (postgres.js).");
    }
    const files = globSync("**/*.ts", { cwd: templates }).map((file) => ({
      output: file.split(path.sep).join("/"),
      content: readFileSync(path.join(templates, file), "utf8"),
    }));
    const outputs = files.map(({ output }) => output);
    const exists = (file: string) => existsSync(path.join(cwd, file));
    if (
      source.includes("locals.user") &&
      dbSource.includes("./results.ts") &&
      config.includes("./passwordless.ts") &&
      outputs.every(exists)
    )
      return;
    if (!isGuardrailsRpc(source)) {
      return cancel(
        `Found a custom ${rpc}. Merge the passwordless RPC helpers manually to keep your policy.`,
      );
    }
    const conflict =
      (exists("src/hooks.server.js") && "src/hooks.server.js") ||
      outputs.find((file) => file !== rpc && exists(file));
    if (conflict)
      return cancel(`Refusing to overwrite ${conflict}. Resolve the conflict and retry.`);
    if (
      /\b(?:userTable|sessionTable|authUser|authSession|authChallenge|authRateLimit|auth_user|auth_session|auth_challenge|auth_rate_limit)\b/u.test(
        config,
      ) ||
      /\b(?:pgTable|sqliteTable)\s*\(\s*["'](?:user|session)["']/u.test(config)
    ) {
      return cancel(`Found existing auth tables in ${schema}. Resolve the conflict and retry.`);
    }

    if (/\b(?:sessionTable|userTable|getFirstOrNull|getFirstOrThrow)\b/u.test(dbSource)) {
      return cancel(
        `Found conflicting auth exports in ${dbEntry}. Resolve the conflict and retry.`,
      );
    }
    const locals = appLocals(loadFile(cwd, "src/app.d.ts"));
    if (!locals)
      return cancel(
        "Expected an App namespace in src/app.d.ts without an existing App.Locals.user.",
      );
    const env = privateEnvironment(loadFile(cwd, "src/env.ts"));
    if (!env) {
      return cancel(
        "Expected SvelteKit 3 defineEnvVars in src/env.ts with no existing AUTH_SECRET.",
      );
    }
    const tsconfig = transforms.json<{ include?: string[] }>(({ data }) => {
      if (!data.include || data.include.some((entry) => entry === "tests" || entry === rpcTest)) {
        return false;
      }
      data.include.push(rpcTest);
    })(loadFile(cwd, "tsconfig.json"));
    for (const { output, content } of files) {
      sv.file(output, () => (output === tables ? tableSource(content, client) : content));
    }
    sv.file("src/app.d.ts", () => locals);
    sv.file("src/env.ts", () => env);
    if (tsconfig) sv.file("tsconfig.json", () => tsconfig);
    if (!manifest.scripts?.test) {
      sv.file(
        "package.json",
        transforms.json<AppManifest>(({ data }) => {
          data.scripts ??= {};
          data.scripts.test = "vp test run";
        }),
      );
    }
    sv.file(
      dbEntry,
      (content) => `${content.trimEnd()}

export { sessionTable, userTable } from "./schema.ts";
export { getFirstOrNull, getFirstOrThrow } from "./results.ts";
`,
    );
    sv.file(schema, (content) => `${content.trimEnd()}\n\n${authExports}\n`);
    sv.file(".env.example", exampleEnvironment);
    sv.file("AGENTS.md", (content) =>
      content.includes(heading)
        ? false
        : [content.trimEnd(), authGuidance].filter(Boolean).join("\n\n"),
    );
    const declared = (pkg: string) =>
      manifest.dependencies?.[pkg] ?? manifest.devDependencies?.[pkg];
    if (!declared("@oslojs/jwt")) sv.dependency("@oslojs/jwt", "^0.3.0");
    if (!declared("@oslojs/otp")) sv.dependency("@oslojs/otp", "^1.1.0");
    if (!declared("better-result")) sv.dependency("better-result", "^3.0.1");
    if (!declared("zod")) sv.dependency("zod", "^4.0.0");
    if (!declared("@standard-schema/spec")) sv.devDependency("@standard-schema/spec", "^1.1.0");
  },

  nextSteps: () => [
    "Set AUTH_SECRET to the output of openssl rand -base64 32 in your private environment.",
    "Check DATABASE_URL and run the app's db:push script on a fresh development database.",
    "Build your login, OTP, registration and profile pages. Set destinations in src/lib/server/auth-routes/index.ts.",
    "Implement sendOTPCode in src/lib/features/auth/server/otp.ts before deployment.",
    "Review existing remote functions. query, form and command now require a session.",
  ],
});

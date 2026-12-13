import { existsSync, globSync, readFileSync } from "node:fs";
import path from "node:path";

import { coerceVersion, js, loadFile, parse, transforms } from "@sveltejs/sv-utils";
import { defineAddon, defineAddonOptions } from "sv";

import { authGuidance, heading } from "./guidance.ts";

const guardrails = "@asguho/sveltekit-agentic-guardrails";
const rpc = "src/lib/server/rpc.ts";
const database = "src/lib/server/db";
const schema = `${database}/schema.ts`;
const tables = `${database}/passwordless.ts`;
const rpcTest = "tests/passwordless-auth.test.ts";
const templates = path.resolve(import.meta.dirname, "../templates");
const authExports =
  'export { authChallenge, authRateLimit, authSession, authUser } from "./passwordless.ts";';
const routes = new Set(["login", "otp", "profile"]);

const emailVariables = ["PASSWORDLESS_EMAIL_URL", "PASSWORDLESS_EMAIL_TOKEN"];

type AppManifest = {
  imports?: Record<string, unknown>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

function isGuardrailsRpc(source: string) {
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
  if (client === "libsql") return source;
  return source
    .replace("drizzle-orm/sqlite-core", "drizzle-orm/pg-core")
    .replaceAll("sqliteTable", "pgTable")
    .replace("import {", "import { bigint,")
    .replace("=> integer(name)", '=> bigint(name, { mode: "number" })');
}

function conflictingRoute(cwd: string) {
  return globSync("src/routes/**/+{page,server}*", { cwd }).find((file) => {
    const route = path
      .dirname(file)
      .split(path.sep)
      .slice(2)
      .filter((segment) => !segment.startsWith("("))
      .join("/");
    return routes.has(route);
  });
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
    for (const name of emailVariables) {
      if (js.object.findProperty(variables, { name })) return;
      js.object.property(variables, {
        name,
        fallback: js.common.parseExpression('({ schema: (value) => value ?? "" })'),
      });
    }
    return script.generateCode();
  }
}

function exampleEnvironment(source: string) {
  const missing = emailVariables
    .filter((name) => !new RegExp(`^\\s*${name}\\s*=`, "mu").test(source))
    .map((name) => `${name}=\n`);
  if (missing.length === 0) return false;
  return [
    source.trimEnd(),
    "# Passwordless email delivery (required outside development)",
    missing.join(""),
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
    if (
      directory.lib !== "src/lib" ||
      directory.kitRoutes !== "src/routes" ||
      manifest.imports?.["#lib/*"] !== "./src/lib/*"
    ) {
      return cancel(
        "Passwordless auth expects src/lib, src/routes and the default #lib/* import mapping.",
      );
    }
    const source = loadFile(cwd, rpc);
    if (!dependencyVersion(guardrails) || !source) {
      return cancel(`Run sv add ${guardrails} first to create ${rpc}.`);
    }
    const config = loadFile(cwd, schema);
    const client = driver(loadFile(cwd, `${database}/index.ts`));
    if (!dependencyVersion("drizzle-orm") || !client || !config) {
      return cancel("Requires sv add drizzle with SQLite (libsql) or PostgreSQL (postgres.js).");
    }
    const files = globSync("**/*.{ts,svelte}", { cwd: templates }).map((file) => ({
      output: file.split(path.sep).join("/"),
      content: readFileSync(path.join(templates, file), "utf8"),
    }));
    const outputs = files.map(({ output }) => output);
    const exists = (file: string) => existsSync(path.join(cwd, file));
    if (
      source.includes("./auth/session.ts") &&
      config.includes("./passwordless.ts") &&
      outputs.every(exists)
    )
      return;
    if (!isGuardrailsRpc(source)) {
      return cancel(
        `Found a custom ${rpc}. Merge the passwordless RPC helpers manually to keep your policy.`,
      );
    }
    const conflict = conflictingRoute(cwd) ?? outputs.find((file) => file !== rpc && exists(file));
    if (conflict)
      return cancel(`Refusing to overwrite ${conflict}. Resolve the conflict and retry.`);
    if (
      /\b(?:authUser|authSession|authChallenge|authRateLimit|auth_user|auth_session|auth_challenge|auth_rate_limit)\b/u.test(
        config,
      )
    ) {
      return cancel(`Found existing auth tables in ${schema}. Resolve the conflict and retry.`);
    }

    const env = privateEnvironment(loadFile(cwd, "src/env.ts"));
    if (!env) {
      return cancel(
        "Expected SvelteKit 3 defineEnvVars in src/env.ts with no existing PASSWORDLESS_EMAIL_URL or PASSWORDLESS_EMAIL_TOKEN.",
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
    sv.file(schema, (content) => `${content.trimEnd()}\n\n${authExports}\n`);
    sv.file(".env.example", exampleEnvironment);
    sv.file("AGENTS.md", (content) =>
      content.includes(heading)
        ? false
        : [content.trimEnd(), authGuidance].filter(Boolean).join("\n\n"),
    );
    const declared = (pkg: string) =>
      manifest.dependencies?.[pkg] ?? manifest.devDependencies?.[pkg];
    if (!declared("valibot")) sv.dependency("valibot", "^1.2.0");
    if (!declared("@standard-schema/spec")) sv.devDependency("@standard-schema/spec", "^1.1.0");
  },

  nextSteps: () => [
    "Check DATABASE_URL and run the app's db:push script on a fresh development database.",
    "Start the dev server and open /login. With local delivery, read the code in your terminal.",
    "Configure PASSWORDLESS_EMAIL_URL and PASSWORDLESS_EMAIL_TOKEN before deployment.",
    "Review existing remote functions. query, form and command now require a session.",
  ],
});

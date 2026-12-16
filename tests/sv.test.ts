import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { add, create, officialAddons } from "sv";
import { afterEach, expect, test } from "vite-plus/test";

import auth from "../src/sv.ts";

const roots: string[] = [];
const rpc = "src/lib/server/rpc.ts";
const schema = "src/lib/server/db/schema.ts";
const tables = "src/lib/server/db/passwordless.ts";

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

async function project(client: "libsql" | "postgres.js" | "mysql2" = "libsql") {
  const cwd = mkdtempSync(join(tmpdir(), "passwordless-auth-"));
  roots.push(cwd);
  create({ cwd, name: "test-app", template: "minimal", types: "typescript" });

  const read = (file: string) => readFileSync(join(cwd, file), "utf8");
  function write(file: string, value: string) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), value);
  }

  const { drizzle, tailwindcss } = officialAddons;
  const database = client === "libsql" ? "sqlite" : client === "mysql2" ? "mysql" : "postgresql";
  await add({
    cwd,
    addons: { drizzle, tailwindcss },
    options: {
      drizzle: { database, [database]: client, docker: false },
      tailwindcss: { plugins: [] },
    },
  });

  const install = async () => {
    const { status } = await add({
      cwd,
      addons: { auth },
      options: { "passwordless-auth": {} },
    });
    return status["passwordless-auth"];
  };
  const manifest = JSON.parse(read("package.json")) as { devDependencies: Record<string, string> };
  manifest.devDependencies["@asguho/sveltekit-agentic-guardrails"] = "^0.1.0";
  write("package.json", JSON.stringify(manifest, null, 2));
  write(rpc, "export { command, form, prerender, query } from '$app/server';\n");
  write("AGENTS.md", "# Keep project decisions here\n");
  return { install, read, write, exists: (file: string) => existsSync(join(cwd, file)) };
}

test.each(["libsql", "postgres.js"] as const)(
  "extends the official %s setup exactly once",
  async (client) => {
    const { install, read, write, exists } = await project(client);
    const originalSchema = read(schema);
    const originalEnv = read(".env");
    const originalPage = read("src/routes/+page.svelte");
    const originalClient = read("src/lib/server/db/index.ts");
    expect(await install()).toBe("success");
    expect(read(tables)).not.toContain("user_email_lowercase");
    expect(read(tables)).toContain(client === "libsql" ? "sqlite-core" : "pg-core");
    expect(read(tables)).toContain(
      client === "libsql" ? 'mode: "timestamp"' : 'timestamp("issued_at")',
    );
    expect(read(schema)).toContain(originalSchema.trim());
    const dbEntry = read("src/lib/server/db/index.ts");
    expect(dbEntry).toContain(originalClient.trim());
    expect(dbEntry).toContain('export { getFirstOrNull, getFirstOrThrow } from "./results.ts"');
    expect(dbEntry).toContain('export { sessionTable, userTable } from "./schema.ts"');
    expect(read(rpc)).toContain('NonNullable<App.Locals["user"]>');
    expect(read("src/lib/features/auth/server/cookies.ts")).toContain("#lib/server/jwt/index.ts");
    expect(read("src/lib/features/auth/server/otp.ts")).toContain(
      "#lib/server/rate-limit/index.ts",
    );
    expect(read("src/env.ts")).toContain("DATABASE_URL");
    expect(read("src/env.ts")).not.toContain("PASSWORDLESS_EMAIL_");
    expect(read(".env")).toBe(originalEnv);
    expect(read("src/routes/+page.svelte")).toBe(originalPage);
    for (const route of ["login", "otp", "register", "profile"]) {
      expect(exists(`src/routes/${route}`)).toBe(false);
    }
    expect(exists("src/lib/features/auth/components")).toBe(false);
    expect(read("src/lib/features/auth/index.ts")).toContain("register");
    expect(read(tables)).toContain(
      client === "libsql" ? "name: text().notNull()" : "name: varchar().notNull()",
    );
    expect(read(rpc)).toContain("requireUser");
    expect(read(rpc)).not.toContain("publicQuery");
    expect(read("src/hooks.server.ts")).toContain("sequence(handleAuth)");
    for (const name of ["users", "sessions"]) {
      expect(read(`src/lib/features/auth/queries/${name}.ts`)).toContain("#lib/server/db/index.ts");
    }
    expect(exists("src/lib/features/auth/queries/auth.ts")).toBe(false);
    expect(exists("src/lib/features/auth/server/delivery.ts")).toBe(false);
    expect(exists("src/lib/features/auth/server/sign-in.ts")).toBe(false);
    expect(exists("src/lib/features/auth/server/lifetimes.ts")).toBe(false);
    expect(read("src/lib/features/auth/auth.remote.ts")).toContain("Users.getByEmail(email)");
    expect(read("src/lib/features/auth/server/authenticate.ts")).toContain("Sessions.refresh(");
    expect(exists("src/lib/features/auth/server/identity.ts")).toBe(false);
    expect(read("src/app.d.ts")).toContain("#lib/features/auth/server/index.ts");
    expect(read("src/lib/features/auth/queries/users.ts")).toContain("userTable.$inferSelect");
    expect(read("package.json")).not.toContain("valibot");
    expect(read("src/env.ts")).toContain("AUTH_SECRET");
    expect(read(".env.example").match(/AUTH_SECRET=/gu)).toHaveLength(1);
    for (const dependency of ["@oslojs/jwt", "@oslojs/otp", "better-result"]) {
      expect(read("package.json")).toContain(dependency);
    }
    expect(read("src/lib/features/auth/auth.remote.ts")).toContain("#lib/server/rpc.ts");
    expect(read("tests/passwordless-auth.test.ts")).toContain("#lib/server/rpc.ts");
    expect(read("tsconfig.json")).toContain("tests/passwordless-auth.test.ts");
    expect(read("package.json")).toContain("vp test run");
    expect(read("package.json")).toContain("zod");
    expect(read("AGENTS.md")).toContain("# Keep project decisions here");

    write("src/routes/login/+page.svelte", "<h1>My custom login</h1>");
    const customized = read(rpc) + "\nexport const policy = true;\n";
    write(rpc, customized);
    expect(await install()).toBe("success");
    expect(read(rpc)).toBe(customized);
    expect(read("src/lib/server/db/index.ts")).toBe(dbEntry);
    expect(read("src/routes/login/+page.svelte")).toBe("<h1>My custom login</h1>");
    expect(read(schema).match(/passwordless\.ts/gu)).toHaveLength(1);
    expect(read("AGENTS.md").match(/## Passwordless authentication/gu)).toHaveLength(1);
    expect(read(".env.example")).not.toContain("PASSWORDLESS_EMAIL_");
  },
);

test("leaves application-owned login and registration pages alone", async () => {
  const { install, read, write } = await project();
  const login = "src/routes/(staff)/login/+page.svelte";
  const registration = "src/routes/register/+page.svelte";
  write(login, "<h1>Sign in</h1>");
  write(registration, "<h1>Join</h1>");
  expect(await install()).toBe("success");
  expect(read(login)).toBe("<h1>Sign in</h1>");
  expect(read(registration)).toBe("<h1>Join</h1>");
});

test("keeps existing database exports intact on a name conflict", async () => {
  const { install, read, write, exists } = await project();
  const entry = "src/lib/server/db/index.ts";
  const original = read(entry) + "\nexport const getFirstOrNull = () => null;\n";
  write(entry, original);
  expect(await install()).toEqual([expect.stringContaining("conflicting auth exports")]);
  expect(read(entry)).toBe(original);
  expect(exists(tables)).toBe(false);
});

test("extends existing request locals once", async () => {
  const { install, read, write } = await project();
  write(
    "src/app.d.ts",
    "declare global { namespace App { interface Locals { requestId: string; } } } export {};",
  );
  expect(await install()).toBe("success");
  expect(await install()).toBe("success");
  expect(read("src/app.d.ts")).toContain("requestId: string");
  expect(read("src/app.d.ts").match(/user:/gu)).toHaveLength(1);
});

test.each([
  [
    "src/app.d.ts",
    "declare global { namespace App { interface Locals { user: string; } } } export {};",
    "App.Locals.user",
  ],
  ["src/lib/server/db/results.ts", "export const custom = true;", "overwrite"],
  ["src/lib/server/jwt/index.ts", "export const custom = true;", "overwrite"],
  ["src/hooks.server.ts", "export const handle = custom;", "overwrite"],
  ["src/hooks.server.js", "export const handle = custom;", "overwrite"],
  [rpc, "", "guardrails"],
  [rpc, "export const auth = true;", "custom"],
  [schema, 'export const accounts = sqliteTable("user", {});', "auth tables"],
  [schema, 'export const sessionTable = "existing";', "auth tables"],
  [schema, 'export const authUser = "existing";', "auth tables"],
  ["src/lib/server/db/index.ts", 'import { drizzle } from "drizzle-orm/libsql";', "drizzle"],
  ["src/lib/features/auth/index.ts", "export const auth = true;", "overwrite"],
  ["tests/passwordless-auth.test.ts", "export const custom = true;", "overwrite"],
  ["src/env.ts", "export const variables = otherConfig();", "defineEnvVars"],
])("does not partially install when %s conflicts", async (file, value, reason) => {
  const { install, read, write, exists } = await project();
  write(file, value);
  const protectedFiles = [
    rpc,
    schema,
    "package.json",
    "tsconfig.json",
    "src/app.d.ts",
    "src/env.ts",
    ".env.example",
    "AGENTS.md",
    file,
  ];
  const before = protectedFiles.map(read);
  expect(await install()).toEqual([expect.stringContaining(reason)]);
  expect(protectedFiles.map(read)).toEqual(before);
  expect(exists(tables)).toBe(false);
  expect(exists("src/routes/otp/+page.svelte")).toBe(false);
});

test("preserves test commands and dependencies while removing legacy request access", async () => {
  const { install, read, write } = await project();
  const manifest = JSON.parse(read("package.json")) as {
    scripts: Record<string, string>;
    devDependencies: Record<string, string>;
  };
  manifest.scripts.test = "vp test run --coverage";
  manifest.devDependencies.zod = "catalog:";
  manifest.devDependencies["@standard-schema/spec"] = "catalog:";
  manifest.devDependencies["@asguho/sveltekit-agentic-guardrails"] =
    "file:../../vendor/guardrails.tgz";
  write("package.json", JSON.stringify(manifest));
  write(rpc, 'export { command, form, getRequestEvent, prerender, query } from "$app/server";');
  expect(await install()).toBe("success");
  expect(read("package.json")).toContain("vp test run --coverage");
  expect(read("package.json").match(/"catalog:"/gu)).toHaveLength(2);
  expect(read("package.json").match(/"zod"/gu)).toHaveLength(1);
  expect(read("package.json")).toContain("file:../../vendor/guardrails.tgz");
  expect(read(rpc)).not.toMatch(/export \{[^}]*getRequestEvent/u);
});

test("reports an incompatible import map before generating broken imports", async () => {
  const { install, read, write, exists } = await project();
  write("package.json", read("package.json").replace("#lib/*", "#custom/*"));
  const original = read(rpc);
  expect(await install()).toEqual([expect.stringContaining("#lib/*")]);
  expect(read(rpc)).toBe(original);
  expect(exists(tables)).toBe(false);
});

test("rejects an unsupported driver before changing the project", async () => {
  const { install, read, exists } = await project("mysql2");
  const before = read(schema);
  expect(await install()).toEqual([expect.stringContaining("postgres.js")]);
  expect(read(schema)).toBe(before);
  expect(exists(tables)).toBe(false);
});

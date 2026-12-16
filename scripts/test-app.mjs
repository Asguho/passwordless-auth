import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { mock } from "node:test";
import { pathToFileURL } from "node:url";

assert(process.argv[2], "Pass the location of a built SQLite app");
const app = resolve(process.argv[2]);
const output = pathToFileURL(join(app, ".svelte-kit/output/server/"));
const { create_server } = await import(new URL("index.js", output));
const { manifest } = await import(new URL("manifest-full.js", output));
const server = create_server(manifest);
const origin = "https://app.example.invalid";
const directory = mkdtempSync(join(tmpdir(), "passwordless-test-"));
const databaseFile = join(directory, "test.db");
const db = new DatabaseSync(databaseFile);
const env = {
  AUTH_SECRET: Buffer.alloc(32, 42).toString("base64"),
  DATABASE_URL: pathToFileURL(databaseFile).href,
  PASSWORDLESS_EMAIL_URL: "https://mail.example.invalid/deliver",
  PASSWORDLESS_EMAIL_TOKEN: "test",
};
let clientAddress = "192.0.2.1";
const mail = [];
let deliveryStatus = 204;
const originalFetch = globalThis.fetch;

async function start() {
  const file = join(directory, "schema.sql");
  const output = openSync(file, "wx");
  try {
    execFileSync(
      process.execPath,
      [join(app, "node_modules/drizzle-kit/bin.cjs"), "export", "--config", "drizzle.config.ts"],
      {
        cwd: app,
        stdio: ["ignore", output, "pipe"],
        env: { ...process.env, ...env },
      },
    );
  } finally {
    closeSync(output);
  }
  const sql = readFileSync(file, "utf8");
  assert.match(sql, /CREATE TABLE .session/u);
  db.exec(sql);
  globalThis.fetch = async (url, options) => {
    assert.equal(url, env.PASSWORDLESS_EMAIL_URL);
    assert.equal(options.method, "POST");
    assert.equal(options.headers.authorization, "Bearer test");
    assert.equal(options.redirect, "error");
    mail.push(JSON.parse(options.body));
    return new Response(null, { status: deliveryStatus });
  };
  await server.init({ env });
}

async function request(path, cookie = "", fields) {
  const response = await server.respond(
    new Request(origin + path, {
      method: fields ? "POST" : "GET",
      headers: { origin, accept: "text/html", cookie, "user-agent": "Test device" },
      body: fields ? new URLSearchParams(fields) : undefined,
    }),
    { getClientAddress: () => clientAddress },
  );
  const html = await response.text();
  assert.ok(response.status < 500, path + " returned " + response.status);
  return { path, status: response.status, headers: response.headers, html };
}

function form(page, name) {
  const forms = [...page.html.matchAll(/<form\b[^>]*action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/gu)];
  const target = forms.find(([, url]) => url.includes("/" + name));
  assert.ok(target, "Missing form for " + name);
  const [, url, content] = target;
  const inputs = [...content.matchAll(/<input\b[^>]*name="([^"]+)"[^>]*>/gu)];
  return (cookie, values = {}) => {
    const fields = inputs.map(([tag, key]) => {
      const field = key.split("/")[0];
      const value = values[field] ?? tag.match(/value="([^"]*)"/u)?.[1];
      assert.notEqual(value, undefined, "Missing value for " + field);
      return [key, value];
    });
    return request(page.path + url, cookie, fields);
  };
}

function redirected(response, path) {
  assert.equal(response.status, 303, "Expected redirect to " + path);
  assert.equal(new URL(response.headers.get("location"), origin).pathname, path);
}

function readCookie(response, name) {
  const raw = response.headers
    .getSetCookie()
    .find((item) => item.startsWith("__Host-" + name + "="));
  assert.ok(raw, "Missing " + name + " cookie");
  for (const setting of ["HttpOnly", "SameSite=Lax", "Secure", "Path=/"])
    assert.ok(raw.includes(setting));
  return raw.split(";")[0];
}

function count(table) {
  return db.prepare("SELECT count(*) AS total FROM " + table).get().total;
}

async function testFlow() {
  redirected(await request("/profile"), "/login");
  const login = form(await request("/login"), "loginWithEmail");
  const otp = await request("/otp");
  const verify = form(otp, "verifyOTPForm");
  assert.match(otp.html, /pattern="\[0-9\]\{6\}"/u);
  assert.match(otp.html, /name="_code\//u);

  const send = (email, cookie = "") => login(cookie, { email });
  async function challenge(email, cookie) {
    const response = await send(email, cookie);
    redirected(response, "/otp");
    const { code, expiresInSeconds, email: recipient } = mail.at(-1);
    assert.match(code, /^[0-9]{6}$/u);
    assert.equal(expiresInSeconds, 300);
    assert.equal(recipient, email.trim().toLowerCase());
    const token = readCookie(response, "verification");
    const check = (input = code) => verify(token, { _code: input });
    const wrong = code === "000000" ? "000001" : "000000";
    return { token, check, wrong };
  }
  const access = new Map();
  async function signIn(loginAttempt) {
    const response = await loginAttempt.check();
    redirected(response, "/profile");
    assert.match(readCookie(response, "verification"), /=$/u);
    const session = readCookie(response, "session");
    const cached = readCookie(response, "user");
    for (const [cookie, lifetime] of [
      [session, 2592000],
      [cached, 300],
    ]) {
      const [, payload] = cookie.split(".");
      const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
      assert.equal(claims.exp - claims.iat, lifetime);
    }
    access.set(session, cached);
    return session;
  }

  assert.match((await send("invalid")).html, /Enter a valid email address/u);
  assert.equal(mail.length, 0);
  deliveryStatus = 503;
  assert.match((await send("delivery@example.com")).html, /send a code/u);
  deliveryStatus = 204;

  const first = await challenge("  Account@Example.COM  ");
  const rejected = await first.check(first.wrong);
  assert.match(rejected.html, /OTP not valid/u);
  assert.ok(!rejected.html.includes('value="' + first.wrong + '"'));
  assert.equal(count("user"), 0);
  assert.equal(count("session"), 0);
  const primary = await signIn(first);
  assert.equal(db.prepare('SELECT email FROM "user"').get().email, "account@example.com");
  assert.match((await first.check()).html, /OTP not valid/u);
  assert.equal(count("session"), 1);

  const secondary = await signIn(await challenge("account@example.com"));
  const stranger = await signIn(await challenge("someone@example.com"));
  assert.equal(count("user"), 2);
  const profile = await request("/profile", primary);
  const renewed = readCookie(profile, "user");
  const cached = await request("/profile", primary + "; " + renewed);
  assert.equal(cached.status, 200);
  assert.equal(cached.headers.getSetCookie().length, 0);
  redirected(await request("/profile", renewed), "/login");
  redirected(await request("/profile", primary + "x; " + renewed), "/login");
  redirected(await request("/profile", renewed.replace("__Host-user", "__Host-session")), "/login");
  const mixed = await request("/profile", stranger + "; " + renewed);
  assert.match(mixed.html, /someone@example\.com/u);
  readCookie(mixed, "user");
  readCookie(await request("/profile", primary + "; " + renewed + "x"), "user");
  assert.match(profile.html, /account@example\.com/u);
  assert.ok(!profile.html.includes("someone@example.com"));
  const revoke = form(profile, "deleteSession");
  redirected(await revoke(""), "/login");
  await revoke(stranger);
  assert.equal(count("session"), 3);
  await revoke(primary);
  assert.equal(count("session"), 2);
  const revoked = secondary + "; " + access.get(secondary);
  assert.equal((await request("/profile", revoked)).status, 200);
  mock.timers.enable({ apis: ["Date"], now: Date.now() + 301_000 });
  try {
    redirected(await request("/profile", revoked), "/login");
    const refreshed = await request("/profile", primary + "; " + renewed);
    assert.equal(refreshed.status, 200);
    assert.notEqual(readCookie(refreshed, "user"), renewed);
  } finally {
    mock.timers.reset();
  }
  redirected(await request("/profile", secondary), "/login");
  const logout = form(profile, "signOut");
  const signedOut = await logout(primary + "; " + renewed);
  redirected(signedOut, "/login");
  assert.match(readCookie(signedOut, "user"), /=$/u);
  assert.match(readCookie(signedOut, "session"), /=$/u);
  redirected(await request("/profile", primary), "/login");
  assert.equal(count("session"), 1);
  mock.timers.enable({ apis: ["Date"], now: Date.now() + 31 * 86400_000 });
  try {
    redirected(await request("/profile", stranger), "/login");
  } finally {
    mock.timers.reset();
  }

  clientAddress = "192.0.2.2";

  const concurrent = await challenge("concurrent@example.com");
  const results = await Promise.all([concurrent.check(), concurrent.check()]);
  assert.deepEqual(
    results.map(({ status }) => status).sort((a, b) => a - b),
    [200, 303],
  );
  assert.equal(count("session"), 2);
  assert.match(results.find(({ status }) => status === 200).html, /OTP not valid/u);
  const expired = await challenge("expired@example.com");
  mock.timers.enable({ apis: ["Date"], now: Date.now() + 301_000 });
  try {
    redirected(await expired.check(), "/login");
  } finally {
    mock.timers.reset();
  }
  const email = "resend@example.com";
  const old = await challenge(email);
  const replacement = await challenge(email, old.token);
  assert.match((await old.check()).html, /OTP not valid/u);
  await signIn(replacement);

  clientAddress = "192.0.2.3";
  const exhausted = await challenge("attempts@example.com");
  for (let i = 0; i < 9; i++) {
    assert.match((await exhausted.check(exhausted.wrong)).html, /OTP not valid/u);
  }
  assert.equal((await exhausted.check()).status, 429);
  const before = mail.length;
  assert.equal((await send("other@example.com")).status, 429);
  clientAddress = "192.0.2.4";
  assert.equal((await send("attempts@example.com")).status, 429);
  assert.equal(mail.length, before);
  mock.timers.enable({ apis: ["Date"], now: Date.now() + 901_000 });
  try {
    await challenge("attempts@example.com");
  } finally {
    mock.timers.reset();
  }
}

try {
  await start();
  await testFlow();
  console.log(
    "Passed sign-in, JWT refresh and binding, delivery failure, retries, expiry, replay, revocation and sign-out.",
  );
} finally {
  globalThis.fetch = originalFetch;
  db.close();
  rmSync(directory, { force: true, recursive: true });
}

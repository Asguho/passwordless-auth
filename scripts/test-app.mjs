import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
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
  DATABASE_URL: pathToFileURL(databaseFile).href,
  PASSWORDLESS_EMAIL_URL: "https://mail.example.invalid/deliver",
  PASSWORDLESS_EMAIL_TOKEN: "test",
};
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
  assert.match(sql, /CREATE TABLE .auth_challenge/u);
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
    { getClientAddress: () => "192.0.2.1" },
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
    .find((item) => item.startsWith("__Host-auth-" + name + "="));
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
    assert.equal(recipient, email.toLowerCase());
    const token = readCookie(response, "challenge");
    const check = (input = code) => verify(token, { _code: input });
    const wrong = code === "000000" ? "000001" : "000000";
    return { token, check, wrong };
  }
  async function signIn(loginAttempt) {
    const response = await loginAttempt.check();
    redirected(response, "/profile");
    assert.match(readCookie(response, "challenge"), /=$/u);
    return readCookie(response, "session");
  }

  assert.match((await send("invalid")).html, /Enter a valid email address/u);
  assert.equal(mail.length, 0);
  deliveryStatus = 503;
  assert.match((await send("delivery@example.com")).html, /send a code/u);
  assert.equal(count("auth_challenge"), 0);
  deliveryStatus = 204;

  const first = await challenge("Account@example.com");
  const rejected = await first.check(first.wrong);
  assert.match(rejected.html, /invalid or expired/u);
  assert.ok(!rejected.html.includes('value="' + first.wrong + '"'));
  assert.equal(count("auth_user"), 0);
  assert.equal(count("auth_session"), 0);
  const primary = await signIn(first);
  assert.equal(count("auth_challenge"), 0);
  assert.match((await first.check()).html, /invalid or expired/u);
  assert.equal(count("auth_session"), 1);

  const secondary = await signIn(await challenge("account@example.com"));
  const stranger = await signIn(await challenge("someone@example.com"));
  assert.equal(count("auth_user"), 2);
  const profile = await request("/profile", primary);
  assert.match(profile.html, /account@example\.com/u);
  assert.ok(!profile.html.includes("someone@example.com"));
  const revoke = form(profile, "deleteSession");
  redirected(await revoke(""), "/login");
  await revoke(stranger);
  assert.equal(count("auth_session"), 3);
  await revoke(primary);
  assert.equal(count("auth_session"), 2);
  redirected(await request("/profile", secondary), "/login");
  const logout = form(profile, "signOut");
  redirected(await logout(primary), "/login");
  redirected(await request("/profile", primary), "/login");
  assert.equal(count("auth_session"), 1);
  db.exec("UPDATE auth_session SET expires_at = 0");
  redirected(await request("/profile", stranger), "/login");

  const concurrent = await challenge("concurrent@example.com");
  const results = await Promise.all([concurrent.check(), concurrent.check()]);
  assert.deepEqual(
    results.map(({ status }) => status).sort((a, b) => a - b),
    [200, 303],
  );
  assert.equal(count("auth_session"), 1);
  assert.match(results.find(({ status }) => status === 200).html, /invalid or expired/u);
  db.exec("UPDATE auth_session SET expires_at = 0");

  const expired = await challenge("expired@example.com");
  db.exec("UPDATE auth_challenge SET expires_at = 0");
  assert.match((await expired.check()).html, /invalid or expired/u);
  const exhausted = await challenge("attempts@example.com");
  for (let i = 0; i < 5; i++) await exhausted.check(exhausted.wrong);
  assert.match((await exhausted.check()).html, /invalid or expired/u);

  const email = "resend@example.com";
  const old = await challenge(email);
  const replacement = await challenge(email, old.token);
  assert.match((await old.check()).html, /invalid or expired/u);
  await challenge(email, replacement.token);
  const before = mail.length;
  assert.match((await send(email)).html, /Too many requests/u);
  assert.equal(mail.length, before);
  assert.equal(count("auth_session"), 0);

  db.exec("DELETE FROM auth_rate_limit");
  for (let i = 0; i < 15; i++) await challenge("client" + i + "@example.com");
  assert.match((await send("limit@example.com")).html, /Too many requests/u);
  db.exec("UPDATE auth_rate_limit SET expires_at = 0");
  await challenge("limit@example.com");
}

try {
  await start();
  await testFlow();
  console.log(
    "Passed sign-in, delivery failure, retries, expiry, replay, revocation and sign-out.",
  );
} finally {
  globalThis.fetch = originalFetch;
  db.close();
  rmSync(directory, { force: true, recursive: true });
}

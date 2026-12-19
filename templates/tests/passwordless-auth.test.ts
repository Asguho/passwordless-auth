import { z } from "zod";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { jwtCookies } from "#lib/server/jwt/index.ts";
import { command, form, query } from "#lib/server/rpc.ts";

const event = vi.hoisted(() => ({
  locals: { user: null as typeof user | null },
  cookies: { get: vi.fn(), set: vi.fn() },
  request: new Request("https://example.com"),
  getClientAddress: () => "192.0.2.1",
  fetch: vi.fn(),
}));
const define = vi.hoisted(
  () =>
    (...args: ReadonlyArray<unknown>) =>
      args.at(-1),
);
vi.mock("$app/server", () => {
  return {
    query: define,
    command: define,
    form: (...args: ReadonlyArray<unknown>) => ({ submit: define(...args) }),
    getRequestEvent: () => event,
    prerender: define,
  };
});

const user = { id: 1, email: "person@example.com", name: "Ada", sessionId: 2 };
const input = z.object({ name: z.string() });

beforeEach(() => {
  event.locals.user = null;
});

test("rejects missing access when defining an RPC", () => {
  for (const rpc of [query, command, form]) {
    const run = vi.fn();
    for (const args of [[run], [{}, run], [{ input }, run]]) {
      expect(() => Reflect.apply(rpc, undefined, args)).toThrow("RPC access");
    }
  }
});

test("rejects anonymous calls before running a protected handler", async () => {
  const run = vi.fn();
  const login = { status: 303, location: "/login" };
  await expect(query({ access: "authenticated" }, run)()).rejects.toMatchObject(login);
  await expect(command({ access: "authenticated" }, run)()).rejects.toMatchObject({ status: 401 });
  await expect(form({ access: "authenticated" }, run).submit()).rejects.toMatchObject(login);
  expect(run).not.toHaveBeenCalled();
});

test("reads the session on each call and passes the user after validated input", async () => {
  const request = command({ access: "authenticated", input }, (data, { user: account }) => [
    data.name,
    account.id,
  ]);
  const data = { name: "Ada" };
  event.locals.user = user;
  await expect(request(data)).resolves.toEqual(["Ada", user.id]);
  event.locals.user = null;
  await expect(request(data)).rejects.toMatchObject({ status: 401 });
  event.locals.user = user;
  await expect(
    query({ access: "authenticated", input }, (value, { user: account }) => [value, account])(data),
  ).resolves.toEqual([data, user]);
  const run = vi.fn();
  await form({ access: "authenticated" }, run).submit();
  expect(run).toHaveBeenCalledWith({ ...event, user });
});

test("allows anonymous access through an explicit policy", async () => {
  const request = query({ access: "public" }, () => Promise.resolve("public"));
  await expect(request()).resolves.toBe("public");
});

test("checks permissions before calling handlers", async () => {
  const run = vi.fn();
  const authorized = vi.fn(async (account: typeof user) => account.id === 99);
  const guarded = command({ input, access: authorized }, run);
  await expect(guarded({ name: "Ada" })).rejects.toMatchObject({ status: 401 });
  expect(authorized).not.toHaveBeenCalled();
  event.locals.user = user;
  await expect(guarded({ name: "Ada" })).rejects.toMatchObject({ status: 403 });
  expect(authorized).toHaveBeenCalledWith(user);
  expect(run).not.toHaveBeenCalled();
  await expect(
    query({ access: (account) => account.id === user.id }, ({ user: account }) => account.email)(),
  ).resolves.toBe(user.email);
  await expect(
    command({ access: "authenticated" }, ({ user: account }) => account.id)(),
  ).resolves.toBe(user.id);
});

test("forms check access before exposing a signed-in user and field issues", async () => {
  const submitted = vi.fn();
  const guarded = form(
    { input, access: (account) => account.id === user.id },
    ({ name }, { user: account, issue }) => submitted(name, account.id, issue),
  );
  const issue = vi.fn();
  const submit = () => Reflect.apply(guarded.submit, undefined, [{ name: "Ada" }, issue]);
  await expect(submit()).rejects.toMatchObject({ status: 303 });
  event.locals.user = { ...user, id: 99 };
  await expect(submit()).rejects.toMatchObject({ status: 403 });
  expect(submitted).not.toHaveBeenCalled();
  event.locals.user = user;
  await submit();
  expect(submitted).toHaveBeenCalledWith("Ada", user.id, issue);
});

test("queries expose only cookie reads", async () => {
  event.locals.user = user;
  const read = query({ access: "authenticated" }, ({ cookies }) => {
    type Writes = Extract<keyof typeof cookies, "set" | "delete">;
    const noWrites: [Writes] extends [never] ? true : false = true;
    return noWrites && cookies.get("theme");
  });
  event.cookies.get.mockReturnValueOnce("dark");
  await expect(read()).resolves.toBe("dark");
});

test("passes request context last, including optional identity for public handlers", async () => {
  const run = vi.fn();
  await form({ access: "public" }, run).submit();
  await command({ input, access: "public" }, run)({ name: "Ada" });
  const context = { ...event, user: null };
  expect(run.mock.calls).toEqual([[context], [{ name: "Ada" }, context]]);
  event.locals.user = user;
  await expect(query({ access: "public" }, ({ user: account }) => account)()).resolves.toBe(user);
});

test("passes the original cookie jar and issue helper to validated forms", async () => {
  const run = vi.fn();
  const issue = vi.fn();
  event.locals.user = user;
  const submit = form({ access: "authenticated", input }, run).submit;
  await Reflect.apply(submit, undefined, [{ name: "Ada" }, issue]);
  expect(run).toHaveBeenCalledWith({ name: "Ada" }, { ...event, user, issue });
  expect(run.mock.calls[0]?.[1].cookies).toBe(event.cookies);
});

test("JWT cookies set, verify and delete only their own payloads", async () => {
  const createJwtCookie = await jwtCookies(Buffer.alloc(32, 1).toString("base64"), true);
  const schema = z.object({ id: z.number() });
  const session = createJwtCookie({ name: "session", schema, expiration: 300 });
  const other = createJwtCookie({ name: "other", schema, expiration: 300 });
  const record = { id: 1, userAgent: "private" };
  const cookies = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };
  await session.set(cookies, record);
  const [name, token, options] = cookies.set.mock.calls[0];
  expect(name).toBe("__Host-session");
  expect(options).toMatchObject({ path: "/", httpOnly: true, secure: true, sameSite: "lax" });
  const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
  expect(claims.value).toEqual({ id: 1 });
  expect(options.expires.getTime()).toBe(claims.exp * 1000);
  cookies.get.mockReturnValue(token);
  expect(await session.get(cookies)).toEqual({ id: 1 });
  expect(cookies.get).toHaveBeenCalledWith(name);
  expect(await other.get(cookies)).toBeNull();
  cookies.get.mockReturnValue(undefined);
  expect(await session.get(cookies)).toBeNull();
  cookies.get.mockReturnValue("invalid");
  expect(await session.get(cookies)).toBeNull();
  session.delete(cookies);
  expect(cookies.delete).toHaveBeenCalledWith(name, {
    path: "/",
    httpOnly: true,
    secure: true,
    sameSite: "lax",
  });
});

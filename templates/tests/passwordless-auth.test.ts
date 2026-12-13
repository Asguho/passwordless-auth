import { object, string } from "valibot";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { command, currentUser, form, publicQuery, query } from "#lib/server/rpc.ts";

vi.mock("#lib/server/auth/session.ts", () => ({ currentUser: vi.fn() }));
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
    getRequestEvent: vi.fn(),
    prerender: define,
  };
});

const user = { id: "account", email: "person@example.com", sessionId: "session" };
const input = object({ name: string() });

beforeEach(() => {
  vi.mocked(currentUser).mockReturnValue(null);
});

test("rejects anonymous calls before running a protected handler", async () => {
  const run = vi.fn();
  const login = { status: 303, location: "/login" };
  await expect(query(run)()).rejects.toMatchObject(login);
  await expect(command(run)()).rejects.toMatchObject({ status: 401 });
  await expect(form(run).submit()).rejects.toMatchObject(login);
  expect(run).not.toHaveBeenCalled();
});

test("reads the session on each call and passes the user after validated input", async () => {
  const request = command(input, (data, account) => [data.name, account.id]);
  const data = { name: "Ada" };
  vi.mocked(currentUser).mockResolvedValueOnce(user);
  await expect(request(data)).resolves.toEqual(["Ada", user.id]);
  await expect(request(data)).rejects.toMatchObject({ status: 401 });
  vi.mocked(currentUser).mockResolvedValue(user);
  await expect(query(input, (value, account) => [value, account])(data)).resolves.toEqual([
    data,
    user,
  ]);
  const run = vi.fn();
  await form(run).submit();
  expect(run).toHaveBeenCalledWith(user);
});

test("allows anonymous access through an explicit public helper", async () => {
  const request = publicQuery(() => Promise.resolve("public"));
  await expect(request()).resolves.toBe("public");
});

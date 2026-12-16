import {
  getRequestEvent,
  command as kitCommand,
  form as kitForm,
  query as kitQuery,
} from "$app/server";
import type {
  RemoteCommand,
  RemoteForm,
  RemoteFormInput,
  RemoteFormInvalidField,
  RemoteQueryFunction,
} from "$app/server";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { Cookies, RequestEvent } from "@sveltejs/kit";
import { authRoutes } from "./auth-routes/index.ts";
import { error, redirect } from "@sveltejs/kit";

export type SessionUser = NonNullable<App.Locals["user"]>;

export { prerender } from "$app/server";

type Result<T> = T | Promise<T>;
type Context = {
  readonly request: Request;
  readonly locals: App.Locals;
  readonly getClientAddress: RequestEvent["getClientAddress"];
  readonly fetch: RequestEvent["fetch"];
  readonly cookies: Readonly<Cookies>;
};
type QueryContext = Omit<Context, "cookies"> & {
  readonly cookies: Readonly<Pick<Cookies, "get" | "getAll">>;
};

type FormSchema = StandardSchemaV1<RemoteFormInput, object>;
const validatedForm: <S extends FormSchema, T>(
  schema: S,
  run: (
    data: StandardSchemaV1.InferOutput<S>,
    issue: RemoteFormInvalidField<StandardSchemaV1.InferInput<S>>,
  ) => Result<T>,
) => RemoteForm<StandardSchemaV1.InferInput<S>, T> = kitForm;

type Protected = { readonly access: "authenticated" | ((user: SessionUser) => Result<boolean>) };
type Public = { readonly access: "public" };
type Input<S> = { readonly input: S };
type FormFields<S extends FormSchema> = {
  readonly issue: RemoteFormInvalidField<StandardSchemaV1.InferInput<S>>;
};
type Action = "query" | "command" | "form";
type Handler<A extends readonly unknown[], C, T, U = SessionUser> = (
  ...args: readonly [...A, C & { readonly user: U }]
) => Result<T>;

async function requireUser(action: Action, access: Protected["access"], user: SessionUser | null) {
  if (!user) {
    if (action === "command") {
      error(401, "Please sign in");
    }
    redirect(303, authRoutes.login);
  }
  if (typeof access === "function" && !(await access(user))) {
    error(403, "Forbidden");
  }
  return user;
}

type Call<A extends readonly unknown[], C, T, O = unknown> =
  | readonly [O & Protected, Handler<A, C, T>]
  | readonly [O & Public, Handler<A, C, T, SessionUser | null>];

function isPublic<A extends readonly unknown[], C, T>(
  call: Call<A, C, T>,
): call is readonly [Public, Handler<A, C, T, SessionUser | null>] {
  return call[0].access === "public";
}

async function invoke<A extends readonly unknown[], E, T>(
  action: Action,
  call: Call<A, Context & E, T>,
  args: A,
  extra: E,
) {
  const { request, cookies, locals, getClientAddress, fetch } = getRequestEvent();
  const context = { request, cookies, locals, getClientAddress, fetch, ...extra };
  if (isPublic(call)) {
    return call[1](...args, { ...context, user: locals.user });
  }
  const user = await requireUser(action, call[0].access, locals.user);
  return call[1](...args, { ...context, user });
}

type Options<S extends StandardSchemaV1, C, T> =
  | Call<[], Context, T>
  | Call<[StandardSchemaV1.InferOutput<S>], C, T, Input<S>>;

function hasInput<S extends StandardSchemaV1, C, T>(
  args: Options<S, C, T>,
): args is Call<[StandardSchemaV1.InferOutput<S>], C, T, Input<S>> {
  const access = args[0]?.access;
  if (access !== "public" && access !== "authenticated" && typeof access !== "function") {
    throw new TypeError("RPC access must be public, authenticated, or a predicate");
  }
  return "input" in args[0];
}

export function query<S extends StandardSchemaV1, T>(
  options: Input<S> & Protected,
  run: Handler<[StandardSchemaV1.InferOutput<S>], QueryContext, T>,
): RemoteQueryFunction<StandardSchemaV1.InferInput<S>, T, StandardSchemaV1.InferOutput<S>>;
export function query<S extends StandardSchemaV1, T>(
  options: Input<S> & Public,
  run: Handler<[StandardSchemaV1.InferOutput<S>], QueryContext, T, SessionUser | null>,
): RemoteQueryFunction<StandardSchemaV1.InferInput<S>, T, StandardSchemaV1.InferOutput<S>>;
export function query<T>(
  options: Protected,
  run: Handler<[], QueryContext, T>,
): RemoteQueryFunction<void, T>;
export function query<T>(
  options: Public,
  run: Handler<[], QueryContext, T, SessionUser | null>,
): RemoteQueryFunction<void, T>;
export function query<S extends StandardSchemaV1, T>(...args: Options<S, Context, T>) {
  if (hasInput(args)) {
    return kitQuery(args[0].input, (data) => invoke("query", args, [data], {}));
  }
  return kitQuery(() => invoke("query", args, [], {}));
}

export function command<S extends StandardSchemaV1, T>(
  options: Input<S> & Protected,
  run: Handler<[StandardSchemaV1.InferOutput<S>], Context, T>,
): RemoteCommand<StandardSchemaV1.InferInput<S>, T>;
export function command<S extends StandardSchemaV1, T>(
  options: Input<S> & Public,
  run: Handler<[StandardSchemaV1.InferOutput<S>], Context, T, SessionUser | null>,
): RemoteCommand<StandardSchemaV1.InferInput<S>, T>;
export function command<T>(
  options: Protected,
  run: Handler<[], Context, T>,
): RemoteCommand<void, T>;
export function command<T>(
  options: Public,
  run: Handler<[], Context, T, SessionUser | null>,
): RemoteCommand<void, T>;
export function command<S extends StandardSchemaV1, T>(...args: Options<S, Context, T>) {
  if (hasInput(args)) {
    return kitCommand(args[0].input, (data) => invoke("command", args, [data], {}));
  }
  return kitCommand(() => invoke("command", args, [], {}));
}

export function form<S extends FormSchema, T>(
  options: Input<S> & Protected,
  run: Handler<[StandardSchemaV1.InferOutput<S>], Context & FormFields<S>, T>,
): RemoteForm<StandardSchemaV1.InferInput<S>, T>;
export function form<S extends FormSchema, T>(
  options: Input<S> & Public,
  run: Handler<[StandardSchemaV1.InferOutput<S>], Context & FormFields<S>, T, SessionUser | null>,
): RemoteForm<StandardSchemaV1.InferInput<S>, T>;
export function form<T>(options: Protected, run: Handler<[], Context, T>): RemoteForm<void, T>;
export function form<T>(
  options: Public,
  run: Handler<[], Context, T, SessionUser | null>,
): RemoteForm<void, T>;
export function form<S extends FormSchema, T>(...args: Options<S, Context & FormFields<S>, T>) {
  if (hasInput(args)) {
    return validatedForm(args[0].input, (data, issue) => invoke("form", args, [data], { issue }));
  }
  return kitForm(() => invoke("form", args, [], {}));
}

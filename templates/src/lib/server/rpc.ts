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

type Auth<C, U = SessionUser> = C & { readonly user: U };
type Protected = { readonly authorized: true | ((user: SessionUser) => Result<boolean>) };
type Anonymous = { readonly authorized: false };
type Action = "query" | "command" | "form";

async function requireUser(action: Action, policy: Protected, user: SessionUser | null) {
  if (!user) {
    if (action === "command") {
      error(401, "Please sign in");
    }
    redirect(303, authRoutes.login);
  }
  if (typeof policy.authorized === "function" && !(await policy.authorized(user))) {
    error(403, "Forbidden");
  }
  return user;
}

type Handler<A extends readonly unknown[], C, T> = (...args: readonly [...A, C]) => Result<T>;
type Call<A extends readonly unknown[], T> =
  | readonly [Handler<A, Auth<Context>, T>]
  | readonly [Protected, Handler<A, Auth<Context>, T>]
  | readonly [Anonymous, Handler<A, Auth<Context, SessionUser | null>, T>];

function isAnonymous<A extends readonly unknown[], T>(
  call: Call<A, T>,
): call is readonly [Anonymous, Handler<A, Auth<Context, SessionUser | null>, T>] {
  return call.length === 2 && call[0].authorized === false;
}

function authorize<A extends readonly unknown[], T>(action: Action, call: Call<A, T>) {
  return async (...args: A) => {
    const { request, cookies, locals, getClientAddress, fetch } = getRequestEvent();
    const context = { request, cookies, locals, getClientAddress, fetch };
    if (isAnonymous(call)) {
      return call[1](...args, { ...context, user: locals.user });
    }
    const policy = call.length === 1 ? ({ authorized: true } as const) : call[0];
    const user = await requireUser(action, policy, locals.user);
    const run = call.length === 1 ? call[0] : call[1];
    return run(...args, { ...context, user });
  };
}

type Options<S, A extends readonly unknown[], T> = Call<[], T> | readonly [S, ...Call<A, T>];

function hasSchema<S extends StandardSchemaV1, A extends readonly unknown[], T>(
  args: Options<S, A, T>,
): args is readonly [S, ...Call<A, T>] {
  return "~standard" in args[0];
}

export function query<T>(run: Handler<[], Auth<QueryContext>, T>): RemoteQueryFunction<void, T>;
export function query<T>(
  policy: Protected,
  run: Handler<[], Auth<QueryContext>, T>,
): RemoteQueryFunction<void, T>;
export function query<T>(
  policy: Anonymous,
  run: Handler<[], Auth<QueryContext, SessionUser | null>, T>,
): RemoteQueryFunction<void, T>;
export function query<S extends StandardSchemaV1, T>(
  schema: S,
  run: Handler<[StandardSchemaV1.InferOutput<S>], Auth<QueryContext>, T>,
): RemoteQueryFunction<StandardSchemaV1.InferInput<S>, T, StandardSchemaV1.InferOutput<S>>;
export function query<S extends StandardSchemaV1, T>(
  schema: S,
  policy: Protected,
  run: Handler<[StandardSchemaV1.InferOutput<S>], Auth<QueryContext>, T>,
): RemoteQueryFunction<StandardSchemaV1.InferInput<S>, T, StandardSchemaV1.InferOutput<S>>;
export function query<S extends StandardSchemaV1, T>(
  schema: S,
  policy: Anonymous,
  run: Handler<[StandardSchemaV1.InferOutput<S>], Auth<QueryContext, SessionUser | null>, T>,
): RemoteQueryFunction<StandardSchemaV1.InferInput<S>, T, StandardSchemaV1.InferOutput<S>>;
export function query<S extends StandardSchemaV1, T>(
  ...args: Options<S, [StandardSchemaV1.InferOutput<S>], T>
) {
  if (hasSchema(args)) {
    const [schema, ...call] = args;
    return kitQuery(schema, authorize("query", call));
  }
  const run = authorize("query", args);
  return kitQuery(() => run());
}

export function command<T>(run: Handler<[], Auth<Context>, T>): RemoteCommand<void, T>;
export function command<T>(
  policy: Protected,
  run: Handler<[], Auth<Context>, T>,
): RemoteCommand<void, T>;
export function command<T>(
  policy: Anonymous,
  run: Handler<[], Auth<Context, SessionUser | null>, T>,
): RemoteCommand<void, T>;
export function command<S extends StandardSchemaV1, T>(
  schema: S,
  run: Handler<[StandardSchemaV1.InferOutput<S>], Auth<Context>, T>,
): RemoteCommand<StandardSchemaV1.InferInput<S>, T>;
export function command<S extends StandardSchemaV1, T>(
  schema: S,
  policy: Protected,
  run: Handler<[StandardSchemaV1.InferOutput<S>], Auth<Context>, T>,
): RemoteCommand<StandardSchemaV1.InferInput<S>, T>;
export function command<S extends StandardSchemaV1, T>(
  schema: S,
  policy: Anonymous,
  run: Handler<[StandardSchemaV1.InferOutput<S>], Auth<Context, SessionUser | null>, T>,
): RemoteCommand<StandardSchemaV1.InferInput<S>, T>;
export function command<S extends StandardSchemaV1, T>(
  ...args: Options<S, [StandardSchemaV1.InferOutput<S>], T>
) {
  if (hasSchema(args)) {
    const [schema, ...call] = args;
    return kitCommand(schema, authorize("command", call));
  }
  const run = authorize("command", args);
  return kitCommand(() => run());
}

type FormSchema = StandardSchemaV1<RemoteFormInput, object>;
const validatedForm: <S extends FormSchema, T>(
  schema: S,
  run: (
    data: StandardSchemaV1.InferOutput<S>,
    issue: RemoteFormInvalidField<StandardSchemaV1.InferInput<S>>,
  ) => Result<T>,
) => RemoteForm<StandardSchemaV1.InferInput<S>, T> = kitForm;

export function form<T>(run: Handler<[], Auth<Context>, T>): RemoteForm<void, T>;
export function form<T>(policy: Protected, run: Handler<[], Auth<Context>, T>): RemoteForm<void, T>;
export function form<T>(
  policy: Anonymous,
  run: Handler<[], Auth<Context, SessionUser | null>, T>,
): RemoteForm<void, T>;
export function form<S extends FormSchema, T>(
  schema: S,
  run: Handler<
    [StandardSchemaV1.InferOutput<S>, RemoteFormInvalidField<StandardSchemaV1.InferInput<S>>],
    Auth<Context>,
    T
  >,
): RemoteForm<StandardSchemaV1.InferInput<S>, T>;
export function form<S extends FormSchema, T>(
  schema: S,
  policy: Protected,
  run: Handler<
    [StandardSchemaV1.InferOutput<S>, RemoteFormInvalidField<StandardSchemaV1.InferInput<S>>],
    Auth<Context>,
    T
  >,
): RemoteForm<StandardSchemaV1.InferInput<S>, T>;
export function form<S extends FormSchema, T>(
  schema: S,
  policy: Anonymous,
  run: Handler<
    [StandardSchemaV1.InferOutput<S>, RemoteFormInvalidField<StandardSchemaV1.InferInput<S>>],
    Auth<Context, SessionUser | null>,
    T
  >,
): RemoteForm<StandardSchemaV1.InferInput<S>, T>;
export function form<S extends FormSchema, T>(
  ...args: Options<
    S,
    [StandardSchemaV1.InferOutput<S>, RemoteFormInvalidField<StandardSchemaV1.InferInput<S>>],
    T
  >
) {
  if (hasSchema(args)) {
    const [schema, ...call] = args;
    return validatedForm(schema, authorize("form", call));
  }
  const run = authorize("form", args);
  return kitForm(() => run());
}

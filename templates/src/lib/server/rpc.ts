import { command as publicCommand, form as publicForm, query as publicQuery } from "$app/server";
import type {
  RemoteCommand,
  RemoteForm,
  RemoteFormInput,
  RemoteFormInvalidField,
  RemoteQueryFunction,
} from "$app/server";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import { error, redirect } from "@sveltejs/kit";
import { currentUser } from "./auth/session.ts";
import type { User } from "./auth/session.ts";

export { getRequestEvent, prerender } from "$app/server";
export { currentUser, publicCommand, publicForm, publicQuery };
export type { User };

type Result<T> = T | Promise<T>;
type Handler<T> = (user: User) => Result<T>;
type Validated<S extends StandardSchemaV1, T> = (
  data: StandardSchemaV1.InferOutput<S>,
  user: User,
) => Result<T>;

async function requireUser(action: "query" | "command" | "form") {
  const user = await currentUser();
  if (user) {
    return user;
  }
  if (action === "command") {
    error(401, "Please sign in");
  }
  return redirect(303, "/login");
}

export function query<T>(run: Handler<T>): RemoteQueryFunction<void, T>;
export function query<S extends StandardSchemaV1, T>(
  schema: S,
  run: Validated<S, T>,
): RemoteQueryFunction<StandardSchemaV1.InferInput<S>, T, StandardSchemaV1.InferOutput<S>>;
export function query<S extends StandardSchemaV1, T>(
  ...args: readonly [Handler<T>] | readonly [S, Validated<S, T>]
) {
  if (args.length === 1) {
    return publicQuery(async () => args[0](await requireUser("query")));
  }
  const [schema, run] = args;
  return publicQuery(schema, async (data) => run(data, await requireUser("query")));
}

export function command<T>(run: Handler<T>): RemoteCommand<void, T>;
export function command<S extends StandardSchemaV1, T>(
  schema: S,
  run: Validated<S, T>,
): RemoteCommand<StandardSchemaV1.InferInput<S>, T>;
export function command<S extends StandardSchemaV1, T>(
  ...args: readonly [Handler<T>] | readonly [S, Validated<S, T>]
) {
  if (args.length === 1) {
    return publicCommand(async () => args[0](await requireUser("command")));
  }
  const [schema, run] = args;
  return publicCommand(schema, async (data) => run(data, await requireUser("command")));
}

type FormSchema = StandardSchemaV1<RemoteFormInput, object>;
type FormHandler<S extends FormSchema, T> = (
  data: StandardSchemaV1.InferOutput<S>,
  issue: RemoteFormInvalidField<StandardSchemaV1.InferInput<S>>,
  user: User,
) => Result<T>;

const validatedForm: <S extends FormSchema, T>(
  schema: S,
  run: (
    data: StandardSchemaV1.InferOutput<S>,
    issue: RemoteFormInvalidField<StandardSchemaV1.InferInput<S>>,
  ) => Result<T>,
) => RemoteForm<StandardSchemaV1.InferInput<S>, T> = publicForm;

export function form<T>(run: Handler<T>): RemoteForm<void, T>;
export function form<S extends FormSchema, T>(
  schema: S,
  run: FormHandler<S, T>,
): RemoteForm<StandardSchemaV1.InferInput<S>, T>;
export function form<S extends FormSchema, T>(
  ...args: readonly [Handler<T>] | readonly [S, FormHandler<S, T>]
) {
  if (args.length === 1) {
    return publicForm(async () => args[0](await requireUser("form")));
  }
  const [schema, run] = args;
  return validatedForm(schema, async (data, issue) => run(data, issue, await requireUser("form")));
}

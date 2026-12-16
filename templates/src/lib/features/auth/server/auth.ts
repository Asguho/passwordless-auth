import { error } from "@sveltejs/kit";
import { Result } from "better-result";
import { Users } from "../queries/users.ts";
import { Sessions } from "../queries/sessions.ts";

export async function signIn(email: string, userAgent: string) {
  let user = await Users.getByEmail(email);
  if (!user) {
    const userResult = await Users.create({ email });
    user = userResult.match({ ok: (u) => u, err: (e) => error(500, e) });
  }

  const session = await Sessions.create(user.id, userAgent);

  return { session, user: { ...user, sessionId: session.id } };
}

export async function removeSession(sessionId: number, userId: number) {
  const result = await Sessions.deleteById(sessionId, userId);
  if (Result.isError(result)) {
    error(500, result.error);
  }
}

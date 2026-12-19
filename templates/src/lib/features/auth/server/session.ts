import type { Cookies } from "@sveltejs/kit";
import { Sessions } from "../queries/sessions.ts";
import type { User } from "../queries/users.ts";
import { authCookies, registrationCookie, sessionCookie, userCookie } from "./cookies.ts";

export async function createSession(
  user: Readonly<User>,
  { cookies, request }: { readonly cookies: Readonly<Cookies>; readonly request: Request },
) {
  const userAgent = request.headers.get("user-agent") ?? "unknown";
  const session = await Sessions.create(user.id, userAgent);
  registrationCookie.delete(cookies);
  await sessionCookie.set(cookies, session);
  await userCookie.set(cookies, { ...user, sessionId: session.id });
}

export function clearAuthentication({
  cookies,
  locals,
}: {
  readonly cookies: Readonly<Cookies>;
  readonly locals: App.Locals;
}) {
  locals.user = null;
  for (const cookie of authCookies) {
    cookie.delete(cookies);
  }
}

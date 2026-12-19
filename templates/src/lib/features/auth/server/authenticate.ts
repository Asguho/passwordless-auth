import type { Cookies } from "@sveltejs/kit";
import { userCookie, sessionCookie } from "./cookies.ts";
import { Users } from "../queries/users.ts";
import { Sessions } from "../queries/sessions.ts";

export async function authenticate(cookies: Readonly<Cookies>) {
  const session = await sessionCookie.get(cookies);
  if (!session) {
    return null;
  }

  const cached = await userCookie.get(cookies);
  if (cached && cached.id === session.userId && cached.sessionId === session.id) {
    return cached;
  }

  const user = await Users.getById(session.userId);
  if (!user || !(await Sessions.refresh(session.id, user.id))) {
    return null;
  }

  const authenticated = { ...user, sessionId: session.id };
  await userCookie.set(cookies, authenticated);
  await sessionCookie.set(cookies, session);
  return authenticated;
}

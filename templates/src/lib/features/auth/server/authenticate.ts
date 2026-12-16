import type { Cookies } from "@sveltejs/kit";
import { userCookie, sessionCookie } from "./cookies.ts";
import { Users } from "../queries/users.ts";
import { Sessions } from "../queries/sessions.ts";

export async function authenticate(cookies: Readonly<Cookies>) {
  const session = await sessionCookie.verify(cookies.get(sessionCookie.name));
  if (!session) {
    return null;
  }

  const cached = await userCookie.verify(cookies.get(userCookie.name));
  if (cached && cached.id === session.userId && cached.sessionId === session.id) {
    return cached;
  }

  const user = await Users.getById(session.userId);
  if (!user || !(await Sessions.refresh(session.id, user.id))) {
    return null;
  }

  const authenticated = { ...user, sessionId: session.id };
  cookies.set(...(await userCookie.create(authenticated)));
  cookies.set(...(await sessionCookie.create(session)));
  return authenticated;
}

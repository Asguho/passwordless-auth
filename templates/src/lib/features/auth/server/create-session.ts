import type { Cookies } from "@sveltejs/kit";
import { Sessions } from "../queries/sessions.ts";
import type { User } from "../queries/users.ts";
import { registrationCookie, sessionCookie, userCookie } from "./cookies.ts";

export async function createSession(
  user: Readonly<User>,
  cookies: Readonly<Cookies>,
  userAgent: string,
) {
  const session = await Sessions.create(user.id, userAgent);
  cookies.delete(registrationCookie.name, registrationCookie.options);
  cookies.set(...(await sessionCookie.create(session)));
  cookies.set(...(await userCookie.create({ ...user, sessionId: session.id })));
}

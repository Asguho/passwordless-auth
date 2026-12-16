import { Result } from "better-result";
import type { Handle } from "@sveltejs/kit/hooks";
import { userCookie, sessionCookie } from "#lib/server/auth/session.ts";
import { Users } from "../queries/users.ts";
import { Sessions } from "../queries/sessions.ts";

async function refreshUser(sessionId: number, userId: number) {
  const user = await Users.getById(userId);
  if (!user) {
    return null;
  }

  const updatedSessionResult = await Sessions.refresh(sessionId, user.id);
  if (Result.isError(updatedSessionResult)) {
    return null;
  }

  return { ...user, sessionId };
}

export const handleAuth: Handle = async ({ event, resolve }: Readonly<Parameters<Handle>[0]>) => {
  const { cookies, locals } = event;
  locals.authUser = null;
  const session = await sessionCookie.verify(cookies.get(sessionCookie.name));
  if (!session) {
    return resolve(event);
  }

  const cached = await userCookie.verify(cookies.get(userCookie.name));
  if (cached && cached.id === session.userId && cached.sessionId === session.id) {
    locals.authUser = cached;
    return resolve(event);
  }

  const user = await refreshUser(session.id, session.userId);
  if (user) {
    locals.authUser = user;
    cookies.set(...(await userCookie.create(user)));
    cookies.set(...(await sessionCookie.create(session)));
  }
  return resolve(event);
};

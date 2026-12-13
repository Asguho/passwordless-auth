import { dev } from "$app/env";
import { getRequestEvent } from "$app/server";
import { findUser } from "./store.ts";

export const sessionCookie = dev ? "auth-session" : "__Host-auth-session";
export const challengeCookie = dev ? "auth-challenge" : "__Host-auth-challenge";
export const cookieOptions = { httpOnly: true, sameSite: "lax", path: "/", secure: !dev } as const;

export function currentUser() {
  const session = getRequestEvent().cookies.get(sessionCookie);
  return session === undefined ? null : findUser(session);
}

export type User = NonNullable<Awaited<ReturnType<typeof currentUser>>>;

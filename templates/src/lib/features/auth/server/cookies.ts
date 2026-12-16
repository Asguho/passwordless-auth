import { dev } from "$app/env";
import { AUTH_SECRET } from "$app/env/private";
import { z } from "zod";
import { jwtCookies } from "#lib/server/jwt/index.ts";
import type { SessionUser } from "../queries/users.ts";

const createJwtCookie = await jwtCookies(AUTH_SECRET, !dev);

export const userCookie = createJwtCookie<SessionUser>({
  name: "user",
  schema: z.object({ id: z.number(), email: z.string(), name: z.string(), sessionId: z.number() }),
  expiration: 5 * 60,
});

export const sessionCookie = createJwtCookie({
  name: "session",
  schema: z.object({ id: z.number(), userId: z.number() }),
  expiration: 30 * 24 * 60 * 60,
});

export const codeLifetime = 5 * 60;

export const verificationCookie = createJwtCookie({
  name: "verification",
  schema: z.object({ email: z.string(), nonce: z.string() }),
  expiration: codeLifetime,
});

export const registrationCookie = createJwtCookie({
  name: "registration",
  schema: z.object({ email: z.string() }),
  expiration: 15 * 60,
});

export const authCookies = [
  userCookie,
  sessionCookie,
  verificationCookie,
  registrationCookie,
] as const;

import { dev } from "$app/env";
import { AUTH_SECRET } from "$app/env/private";
import { z } from "zod";
import { jwtCookies } from "./jwt.ts";

export const FIVE_MINUTES_IN_SECONDS = 5 * 60;
const THIRTY_DAYS_IN_SECONDS = 30 * 24 * 60 * 60;
const userSchema = z.object({ id: z.number(), email: z.string(), sessionId: z.number() });
export type User = Readonly<z.infer<typeof userSchema>>;

const createJwtCookie = await jwtCookies(AUTH_SECRET, !dev);

export const userCookie = createJwtCookie({
  name: "user",
  schema: userSchema,
  expiration: FIVE_MINUTES_IN_SECONDS,
});

export const sessionCookie = createJwtCookie({
  name: "session",
  schema: z.object({ id: z.number(), userId: z.number() }),
  expiration: THIRTY_DAYS_IN_SECONDS,
});

export const verificationCookie = createJwtCookie({
  name: "verification",
  schema: z.object({ email: z.string(), nonce: z.string() }),
  expiration: FIVE_MINUTES_IN_SECONDS,
});

export const authCookies = [userCookie, sessionCookie, verificationCookie] as const;

declare global {
  namespace App {
    interface Locals {
      authUser: User | null;
    }
  }
}

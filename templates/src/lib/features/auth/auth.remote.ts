import { resolve } from "$app/paths";
import { form, query } from "#lib/server/rpc.ts";
import { invalid, redirect } from "@sveltejs/kit";
import { z } from "zod";
import { invalidateVerification, sendOTPCode, verifyOTP } from "#lib/server/auth/auth.ts";
import {
  authCookies,
  userCookie,
  sessionCookie,
  verificationCookie,
} from "#lib/server/auth/session.ts";
import { signIn, removeSession } from "./server/auth.ts";
import { Sessions } from "./queries/sessions.ts";

export const loginWithEmail = form(
  z.object({
    email: z.string().trim().max(254).toLowerCase().pipe(z.email("Enter a valid email address.")),
  }),
  { authorized: false },
  async ({ email }, _issue, { cookies, getClientAddress }) => {
    const nonce = crypto.randomUUID();
    await sendOTPCode(email, nonce, getClientAddress());
    const previous = await verificationCookie.verify(cookies.get(verificationCookie.name));
    if (previous) {
      invalidateVerification(previous.nonce);
    }
    cookies.set(...(await verificationCookie.create({ email, nonce })));
    redirect(303, resolve("/otp"));
  },
);

export const verifyOTPForm = form(
  z.object({ _code: z.string().regex(/^[0-9]{6}$/u) }),
  { authorized: false },
  async ({ _code: otp }, _issue, { cookies, request, getClientAddress }) => {
    const payload = await verificationCookie.verify(cookies.get(verificationCookie.name));
    if (!payload) {
      redirect(303, resolve("/login"));
    }
    const { email, nonce } = payload;
    if (!verifyOTP(otp, email, nonce, getClientAddress())) {
      invalid("OTP not valid. Try resending it");
    }
    const { user, session } = await signIn(email, request.headers.get("user-agent") ?? "unknown");
    cookies.delete(verificationCookie.name, verificationCookie.options);
    cookies.set(...(await sessionCookie.create(session)));
    cookies.set(...(await userCookie.create(user)));
    redirect(303, resolve("/profile"));
  },
);

export const getUser = query({ authorized: false }, ({ user }) => user);
export const getUserOrLogin = query(({ user }) => user);
export const getAllSessions = query(({ user }) => {
  return Sessions.getByUserId(user.id);
});

export const deleteSession = form(
  z.object({ sessionId: z.number() }),
  async ({ sessionId }, _issue, { user, cookies, locals }) => {
    await removeSession(sessionId, user.id);

    if (sessionId === user.sessionId) {
      locals.authUser = null;
      for (const cookie of authCookies) {
        cookies.delete(cookie.name, cookie.options);
      }
      redirect(303, resolve("/login"));
    }

    await getAllSessions().refresh();
  },
);

export const signOut = form(async ({ user, cookies, locals }) => {
  await removeSession(user.sessionId, user.id);
  locals.authUser = null;
  for (const cookie of authCookies) {
    cookies.delete(cookie.name, cookie.options);
  }
  redirect(303, resolve("/login"));
});

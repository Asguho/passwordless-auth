import { authRoutes } from "#lib/server/auth-routes/index.ts";
import { createSession } from "./server/create-session.ts";
import { form, query } from "#lib/server/rpc.ts";
import { invalid, redirect } from "@sveltejs/kit";
import { z } from "zod";
import { sendOTPCode, verifyOTP } from "./server/otp.ts";
import { authCookies, registrationCookie, verificationCookie } from "./server/cookies.ts";
import { Users } from "./queries/users.ts";
import { Sessions } from "./queries/sessions.ts";

export const requestCode = form(
  {
    access: "public",
    input: z.object({
      email: z.string().trim().max(254).toLowerCase().pipe(z.email("Enter a valid email address.")),
    }),
  },
  async ({ email }, { cookies, getClientAddress }) => {
    const nonce = crypto.randomUUID();
    sendOTPCode(email, nonce, getClientAddress());
    cookies.delete(registrationCookie.name, registrationCookie.options);
    cookies.set(...(await verificationCookie.create({ email, nonce })));
    redirect(303, authRoutes.verification);
  },
);

export const verifyCode = form(
  { access: "public", input: z.object({ _code: z.string().regex(/^[0-9]{6}$/u) }) },
  async ({ _code: otp }, { cookies, request, getClientAddress }) => {
    const payload = await verificationCookie.verify(cookies.get(verificationCookie.name));
    if (!payload) {
      redirect(303, authRoutes.login);
    }
    const { email, nonce } = payload;
    if (!verifyOTP(otp, email, nonce, getClientAddress())) {
      invalid("OTP not valid. Try resending it");
    }

    const user = await Users.getByEmail(email);
    cookies.delete(verificationCookie.name, verificationCookie.options);
    if (!user) {
      cookies.set(...(await registrationCookie.create({ email })));
      redirect(303, authRoutes.registration);
    }

    await createSession(user, cookies, request.headers.get("user-agent") ?? "unknown");
    redirect(303, authRoutes.authenticated);
  },
);

export const register = form(
  {
    access: "public",
    input: z.object({
      name: z.string().trim().min(1, "Enter your name.").max(100),
    }),
  },
  async (data, { cookies, request }) => {
    const registration = await registrationCookie.verify(cookies.get(registrationCookie.name));
    if (!registration) {
      redirect(303, authRoutes.login);
    }

    const user = await Users.create({ ...data, email: registration.email });
    if (!user) {
      invalid("This account already exists. Sign in again.");
    }

    await createSession(user, cookies, request.headers.get("user-agent") ?? "unknown");
    redirect(303, authRoutes.authenticated);
  },
);

export const getUser = query({ access: "public" }, ({ user }) => user);
export const getUserOrLogin = query({ access: "authenticated" }, ({ user }) => user);
export const getAllSessions = query({ access: "authenticated" }, ({ user }) => {
  return Sessions.getByUserId(user.id);
});

export const deleteSession = form(
  { access: "authenticated", input: z.object({ sessionId: z.number() }) },
  async ({ sessionId }, { user, cookies, locals }) => {
    await Sessions.deleteById(sessionId, user.id);

    if (sessionId === user.sessionId) {
      locals.user = null;
      for (const cookie of authCookies) {
        cookies.delete(cookie.name, cookie.options);
      }
      redirect(303, authRoutes.login);
    }

    await getAllSessions().refresh();
  },
);

export const signOut = form({ access: "authenticated" }, async ({ user, cookies, locals }) => {
  await Sessions.deleteById(user.sessionId, user.id);
  locals.user = null;
  for (const cookie of authCookies) {
    cookies.delete(cookie.name, cookie.options);
  }
  redirect(303, authRoutes.login);
});

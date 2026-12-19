import { authRoutes } from "#lib/server/auth-routes/index.ts";
import { clearAuthentication, createSession } from "./server/session.ts";
import { form, query } from "#lib/server/rpc.ts";
import { invalid, redirect } from "@sveltejs/kit";
import { z } from "zod";
import { sendOTPCode, verifyOTP } from "./server/otp.ts";
import { registrationCookie, verificationCookie } from "./server/cookies.ts";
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
    registrationCookie.delete(cookies);
    await verificationCookie.set(cookies, { email, nonce });
    redirect(303, authRoutes.verification);
  },
);

export const verifyCode = form(
  { access: "public", input: z.object({ _code: z.string().regex(/^[0-9]{6}$/u) }) },
  async ({ _code: otp }, event) => {
    const { cookies, getClientAddress } = event;
    const payload = await verificationCookie.get(cookies);
    if (!payload) {
      redirect(303, authRoutes.login);
    }
    const { email, nonce } = payload;
    if (!verifyOTP(otp, email, nonce, getClientAddress())) {
      invalid("OTP not valid. Try resending it");
    }

    const user = await Users.getByEmail(email);
    verificationCookie.delete(cookies);
    if (!user) {
      await registrationCookie.set(cookies, { email });
      redirect(303, authRoutes.registration);
    }

    await createSession(user, event);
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
  async (data, event) => {
    const registration = await registrationCookie.get(event.cookies);
    if (!registration) {
      redirect(303, authRoutes.login);
    }

    const user = await Users.create({ ...data, email: registration.email });
    if (!user) {
      invalid("This account already exists. Sign in again.");
    }

    await createSession(user, event);
    redirect(303, authRoutes.authenticated);
  },
);

export const getUser = query({ access: "public" }, ({ user }) => user);
export const getUserOrLogin = query({ access: "authenticated" }, ({ user }) => user);
export const getAllSessions = query({ access: "authenticated" }, ({ user }) =>
  Sessions.getByUserId(user.id),
);

export const deleteSession = form(
  { access: "authenticated", input: z.object({ sessionId: z.number() }) },
  async ({ sessionId }, event) => {
    const { user } = event;
    await Sessions.deleteById(sessionId, user.id);

    if (sessionId === user.sessionId) {
      clearAuthentication(event);
      redirect(303, authRoutes.login);
    }

    await getAllSessions().refresh();
  },
);

export const signOut = form({ access: "authenticated" }, async (event) => {
  const { user } = event;
  await Sessions.deleteById(user.sessionId, user.id);
  clearAuthentication(event);
  redirect(303, authRoutes.login);
});

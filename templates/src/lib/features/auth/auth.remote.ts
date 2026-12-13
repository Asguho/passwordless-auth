import { resolve } from "$app/paths";
import { invalid, redirect } from "@sveltejs/kit";
import {
  email as validEmail,
  maxLength,
  object,
  pipe,
  regex,
  string,
  toLowerCase,
  trim,
  uuid,
} from "valibot";
import { challengeCookie, cookieOptions, sessionCookie } from "#lib/server/auth/session.ts";
import { deliverCode } from "#lib/server/auth/delivery.ts";
import {
  beginLogin,
  codeLifetime,
  discardChallenge,
  revokeSession,
  sessionLifetime,
  sessionsFor,
  verifyCode,
} from "#lib/server/auth/store.ts";
import {
  currentUser,
  form,
  getRequestEvent,
  publicForm,
  publicQuery,
  query,
} from "#lib/server/rpc.ts";

const emailAddress = pipe(
  string(),
  trim(),
  maxLength(254),
  validEmail("Enter a valid email address."),
  toLowerCase(),
);
const codeField = pipe(string(), regex(/^[0-9]{6}$/u, "Enter all six digits."));

export const loginWithEmail = publicForm(object({ email: emailAddress }), async ({ email }) => {
  const event = getRequestEvent();
  const login = await beginLogin(
    email,
    event.getClientAddress(),
    event.cookies.get(challengeCookie),
  );
  if (!login) {
    invalid("Too many requests. Try again in 15 minutes.");
  }
  try {
    await deliverCode(email, login.code);
  } catch {
    await discardChallenge(login.challenge);
    invalid("We couldn't send a code. Please try again later.");
  }
  event.cookies.set(challengeCookie, login.challenge, { ...cookieOptions, maxAge: codeLifetime });
  redirect(303, resolve("/otp"));
});

export const verifyOTPForm = publicForm(object({ _code: codeField }), async ({ _code: code }) => {
  const { cookies, request } = getRequestEvent();
  const challenge = cookies.get(challengeCookie);
  if (challenge === undefined) {
    redirect(303, resolve("/login"));
  }
  const session = await verifyCode(
    challenge,
    code,
    request.headers.get("user-agent") ?? "Unknown device",
    cookies.get(sessionCookie),
  );
  if (session === null) {
    invalid("That code is invalid or expired. Try again or request a new one.");
  }
  cookies.delete(challengeCookie, cookieOptions);
  cookies.set(sessionCookie, session, { ...cookieOptions, maxAge: sessionLifetime });
  redirect(303, resolve("/profile"));
});

export const getUser = publicQuery(currentUser);

export const profile = query(async (user) => ({ user, sessions: await sessionsFor(user.id) }));

function clearSession() {
  const { cookies } = getRequestEvent();
  cookies.delete(sessionCookie, cookieOptions);
  cookies.delete(challengeCookie, cookieOptions);
  redirect(303, resolve("/login"));
}

export const signOut = form(async (user) => {
  await revokeSession(user.id, user.sessionId);
  clearSession();
});

export const deleteSession = form(
  object({ id: pipe(string(), uuid()) }),
  async ({ id }, _issue, user) => {
    await revokeSession(user.id, id);
    if (id === user.sessionId) {
      clearSession();
    }
    await profile().refresh();
  },
);

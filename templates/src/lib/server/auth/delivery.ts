import { dev } from "$app/env";
import { PASSWORDLESS_EMAIL_TOKEN, PASSWORDLESS_EMAIL_URL } from "$app/env/private";
import { FIVE_MINUTES_IN_SECONDS as codeLifetime } from "./session.ts";

export async function deliverCode(email: string, code: string) {
  const url = PASSWORDLESS_EMAIL_URL;
  const token = PASSWORDLESS_EMAIL_TOKEN;
  if (dev && !url && !token) {
    process.stdout.write(`Local sign-in code for ${email}: ${code}\n`);
    return;
  }
  if (!url || !token || new URL(url).protocol !== "https:") {
    throw new Error("Configure PASSWORDLESS_EMAIL_URL and PASSWORDLESS_EMAIL_TOKEN");
  }
  const response = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ email, code, expiresInSeconds: codeLifetime }),
  });
  if (!response.ok) {
    throw new Error("Email delivery failed");
  }
}

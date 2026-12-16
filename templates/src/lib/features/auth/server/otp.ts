import { createHmac } from "node:crypto";
import { AUTH_SECRET } from "$app/env/private";
import { generateTOTP, verifyTOTPWithGracePeriod } from "@oslojs/otp";
import { dev } from "$app/env";
import { invalid } from "@sveltejs/kit";
import { codeLifetime } from "./cookies.ts";
import { createRateLimiter } from "#lib/server/rate-limit/index.ts";

const secret = Buffer.from(AUTH_SECRET, "base64");
const rateLimiter = createRateLimiter(10, 1000 * 60 * 15);

function otpKey(email: string, nonce: string) {
  return createHmac("sha256", secret).update(email).update(nonce).digest();
}

export function sendOTPCode(email: string, nonce: string, address: string) {
  rateLimiter.check(address);
  rateLimiter.check(email);

  if (dev) {
    const code = generateTOTP(otpKey(email, nonce), codeLifetime, 6);
    console.log(`Local sign-in code for ${email}: ${code}`);
    return;
  }
  invalid("No email provider configured.");
}

export function verifyOTP(otp: string, email: string, nonce: string, address: string) {
  rateLimiter.check(address);
  rateLimiter.check(email);

  return verifyTOTPWithGracePeriod(otpKey(email, nonce), codeLifetime, 6, otp, codeLifetime);
}

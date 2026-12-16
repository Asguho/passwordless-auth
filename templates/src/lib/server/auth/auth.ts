import { invalid } from "@sveltejs/kit";
import { Result } from "better-result";
import { createHmac } from "node:crypto";
import { AUTH_SECRET } from "$app/env/private";
import { generateTOTP, verifyTOTPWithGracePeriod } from "@oslojs/otp";
import { deliverCode } from "./delivery.ts";
import { FIVE_MINUTES_IN_SECONDS as FIVE_MINUTES } from "./session.ts";
import { createRateLimiter } from "./rate-limiter.ts";

const secret = Buffer.from(AUTH_SECRET, "base64");
const rateLimiter = createRateLimiter(10, 1000 * 60 * 15);
const used = new Set<string>();

function otpKey(email: string, nonce: string) {
  return createHmac("sha256", secret).update(email).update(nonce).digest();
}

export function invalidateVerification(nonce: string) {
  used.add(nonce);
  setTimeout(() => {
    used.delete(nonce);
  }, FIVE_MINUTES * 1000).unref();
}

export async function sendOTPCode(email: string, nonce: string, address: string) {
  rateLimiter.check(address);
  rateLimiter.check(email);

  const otp = generateTOTP(otpKey(email, nonce), FIVE_MINUTES, 6);
  const result = await Result.tryPromise(() => deliverCode(email, otp));
  if (Result.isError(result)) {
    invalid("We couldn’t send a code. Please try again later.");
  }
}

export function verifyOTP(otp: string, email: string, nonce: string, address: string) {
  rateLimiter.check(address);
  rateLimiter.check(email);

  if (
    used.has(nonce) ||
    !verifyTOTPWithGracePeriod(otpKey(email, nonce), FIVE_MINUTES, 6, otp, FIVE_MINUTES)
  ) {
    return false;
  }
  invalidateVerification(nonce);
  return true;
}

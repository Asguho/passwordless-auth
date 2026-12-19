import {
  joseAlgorithmHS256,
  createJWTSignatureMessage,
  encodeJWT,
  JWSRegisteredHeaders,
  JWTRegisteredClaims,
  parseJWT,
} from "@oslojs/jwt";
import { Result } from "better-result";
import type { Cookies } from "@sveltejs/kit";
import type { z } from "zod";

const headerJSON = JSON.stringify({ alg: joseAlgorithmHS256, typ: "JWT" });

async function createSigner(secretBase64: string) {
  const secret = Buffer.from(secretBase64, "base64");
  if (secret.length !== 32) {
    throw new Error("Generate AUTH_SECRET with openssl rand -base64 32");
  }

  const key = await crypto.subtle.importKey(
    "raw",
    secret,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );

  async function sign(payloadJSON: string) {
    const signatureBuffer = await crypto.subtle.sign(
      "HMAC",
      key,
      new Uint8Array(createJWTSignatureMessage(headerJSON, payloadJSON)),
    );
    return encodeJWT(headerJSON, payloadJSON, new Uint8Array(signatureBuffer));
  }

  async function verify(jwt: string) {
    const [header, payload, signature, signatureMessage] = parseJWT(jwt);
    const headerParameters = new JWSRegisteredHeaders(header);
    if (headerParameters.algorithm() !== joseAlgorithmHS256) {
      throw new Error("Unsupported algorithm");
    }
    const validSignature = await crypto.subtle.verify(
      "HMAC",
      key,
      new Uint8Array(signature),
      new Uint8Array(signatureMessage),
    );
    if (!validSignature) {
      throw new Error("Invalid signature");
    }

    return payload;
  }

  return { sign, verify };
}

function validateClaims(payload: object, name: string) {
  const claims = new JWTRegisteredClaims(payload);
  if (!claims.hasExpiration() || !claims.verifyExpiration()) {
    throw new Error("Expired token");
  }
  if (!("purpose" in payload) || payload.purpose !== name || !("value" in payload)) {
    throw new Error("Wrong cookie");
  }

  return payload.value;
}

export async function jwtCookies(secretBase64: string, secure: boolean) {
  const signer = await createSigner(secretBase64);
  const options = { path: "/", httpOnly: true, secure, sameSite: "lax" } as const;

  return function createJwtCookie<T extends object>({
    name,
    schema,
    expiration,
  }: {
    readonly name: string;
    readonly schema: Pick<z.ZodType<T>, "parse">;
    readonly expiration: number;
  }) {
    const cookieName = secure ? "__Host-" + name : name;
    return {
      async set(cookies: Readonly<Pick<Cookies, "set">>, payload: T) {
        const now = Math.floor(Date.now() / 1000);
        const payloadJSON = JSON.stringify({
          iat: now,
          exp: now + expiration,
          purpose: name,
          value: schema.parse(payload),
        });
        const token = await signer.sign(payloadJSON);
        const expires = new Date((now + expiration) * 1000);
        cookies.set(cookieName, token, { ...options, expires });
      },
      async get(cookies: Readonly<Pick<Cookies, "get">>) {
        const token = cookies.get(cookieName);
        if (token === undefined) {
          return null;
        }
        const result = await Result.tryPromise(async () => {
          const payload = await signer.verify(token);
          return schema.parse(validateClaims(payload, name));
        });
        return result.unwrapOr(null);
      },
      delete(cookies: Readonly<Pick<Cookies, "delete">>) {
        cookies.delete(cookieName, options);
      },
    };
  };
}

import { createHash, createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { and, desc, eq, gt, lt, lte, sql } from "drizzle-orm";
import { db } from "#lib/server/db/index.ts";
import {
  authChallenge,
  authRateLimit,
  authSession,
  authUser,
} from "#lib/server/db/passwordless.ts";

export const codeLifetime = 5 * 60;
export const sessionLifetime = 30 * 24 * 60 * 60;
const windowMs = 15 * 60 * 1000;

const token = () => randomBytes(32).toString("base64url");
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const proof = (secret: string, code: string) =>
  createHmac("sha256", secret).update(code).digest("hex");

async function consume(key: string, limit: number, now: number) {
  const [reservation] = await db
    .insert(authRateLimit)
    .values({ key: digest(key), count: 1, expiresAt: now + windowMs })
    .onConflictDoUpdate({
      target: authRateLimit.key,
      set: { count: sql`${authRateLimit.count} + 1` },
      setWhere: lt(authRateLimit.count, limit),
    })
    .returning({ key: authRateLimit.key });
  return reservation !== undefined;
}

export async function beginLogin(email: string, address: string, previous: string | undefined) {
  const now = Date.now();
  await db.delete(authRateLimit).where(lte(authRateLimit.expiresAt, now));
  if (!(await consume(`address:${address}`, 15, now))) {
    return null;
  }
  if (!(await consume(`email:${email}`, 3, now))) {
    return null;
  }

  await db.delete(authSession).where(lte(authSession.expiresAt, now));
  await db.delete(authChallenge).where(lte(authChallenge.expiresAt, now));
  if (previous !== undefined) {
    await discardChallenge(previous);
  }
  const challenge = token();
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  await db.insert(authChallenge).values({
    id: digest(challenge),
    email,
    codeHash: proof(challenge, code),
    attempts: 5,
    expiresAt: now + codeLifetime * 1000,
  });
  return { challenge, code };
}

export async function discardChallenge(challenge: string) {
  await db.delete(authChallenge).where(eq(authChallenge.id, digest(challenge)));
}

type LoginTransaction = Pick<
  Parameters<Parameters<typeof db.transaction>[0]>[0],
  "insert" | "delete" | "update"
>;

async function loginTransaction<T>(run: (tx: Readonly<LoginTransaction>) => Promise<T>) {
  try {
    return await db.transaction(run);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "SQLITE_BUSY")) {
      throw error;
    }
    await delay(25);
    return db.transaction(run);
  }
}

export function verifyCode(
  challenge: string,
  code: string,
  userAgent: string,
  previous: string | undefined,
) {
  return loginTransaction(async (tx) => {
    const now = Date.now();
    const active = and(
      eq(authChallenge.id, digest(challenge)),
      gt(authChallenge.expiresAt, now),
      gt(authChallenge.attempts, 0),
    );
    const [claimed] = await tx
      .delete(authChallenge)
      .where(and(active, eq(authChallenge.codeHash, proof(challenge, code))))
      .returning({ email: authChallenge.email });
    if (claimed === undefined) {
      await tx
        .update(authChallenge)
        .set({ attempts: sql`${authChallenge.attempts} - 1` })
        .where(active);
      return null;
    }

    const { email } = claimed;
    const [user] = await tx
      .insert(authUser)
      .values({ id: randomUUID(), email })
      .onConflictDoUpdate({ target: authUser.email, set: { email } })
      .returning({ id: authUser.id });
    if (user === undefined) {
      throw new Error("Could not establish an account");
    }
    if (previous !== undefined) {
      await tx.delete(authSession).where(eq(authSession.tokenHash, digest(previous)));
    }
    const session = token();
    await tx.insert(authSession).values({
      id: randomUUID(),
      tokenHash: digest(session),
      userId: user.id,
      userAgent: userAgent.slice(0, 256),
      createdAt: now,
      expiresAt: now + sessionLifetime * 1000,
    });
    return session;
  });
}

export async function findUser(session: string) {
  const [user] = await db
    .select({ id: authUser.id, email: authUser.email, sessionId: authSession.id })
    .from(authSession)
    .innerJoin(authUser, eq(authUser.id, authSession.userId))
    .where(and(eq(authSession.tokenHash, digest(session)), gt(authSession.expiresAt, Date.now())));
  return user ?? null;
}

export function sessionsFor(userId: string) {
  return db
    .select({
      id: authSession.id,
      userAgent: authSession.userAgent,
      createdAt: authSession.createdAt,
    })
    .from(authSession)
    .where(and(eq(authSession.userId, userId), gt(authSession.expiresAt, Date.now())))
    .orderBy(desc(authSession.createdAt));
}

export async function revokeSession(userId: string, sessionId: string) {
  await db
    .delete(authSession)
    .where(and(eq(authSession.userId, userId), eq(authSession.id, sessionId)));
}

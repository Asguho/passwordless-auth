import { and, desc, eq } from "drizzle-orm";
import { Result } from "better-result";
import { db } from "#lib/server/db/index.ts";
import { sessionTable } from "#lib/server/db/schema.ts";
import { getFirstOrThrow } from "./helpers.ts";

export const Sessions = {
  create(userId: number, userAgent: string) {
    return db
      .insert(sessionTable)
      .values({
        userId,
        userAgent,
      })
      .returning()
      .then(getFirstOrThrow);
  },

  refresh(sessionId: number, userId: number) {
    return Result.tryPromise({
      try: () =>
        db
          .update(sessionTable)
          .set({ issuedAt: new Date() })
          .where(and(eq(sessionTable.id, sessionId), eq(sessionTable.userId, userId)))
          .returning()
          .then(getFirstOrThrow),
      catch: () => "Failed to update refresh session",
    });
  },

  getByUserId(userId: number) {
    return db
      .select()
      .from(sessionTable)
      .where(eq(sessionTable.userId, userId))
      .orderBy(desc(sessionTable.issuedAt));
  },

  deleteById(sessionId: number, userId: number) {
    return Result.tryPromise({
      try: () =>
        db
          .delete(sessionTable)
          .where(and(eq(sessionTable.id, sessionId), eq(sessionTable.userId, userId))),
      catch: () => "Failed to delete session",
    });
  },
};

import { and, desc, eq } from "drizzle-orm";
import { db, sessionTable, getFirstOrNull, getFirstOrThrow } from "#lib/server/db/index.ts";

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
    return db
      .update(sessionTable)
      .set({ issuedAt: new Date() })
      .where(and(eq(sessionTable.id, sessionId), eq(sessionTable.userId, userId)))
      .returning()
      .then(getFirstOrNull);
  },

  getByUserId(userId: number) {
    return db
      .select()
      .from(sessionTable)
      .where(eq(sessionTable.userId, userId))
      .orderBy(desc(sessionTable.issuedAt));
  },

  deleteById(sessionId: number, userId: number) {
    return db
      .delete(sessionTable)
      .where(and(eq(sessionTable.id, sessionId), eq(sessionTable.userId, userId)));
  },
};

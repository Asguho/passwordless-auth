import { eq } from "drizzle-orm";
import { db, userTable, type sessionTable, getFirstOrNull } from "#lib/server/db/index.ts";

export type User = typeof userTable.$inferSelect;
export type SessionUser = Readonly<User & { sessionId: typeof sessionTable.$inferSelect.id }>;

export const Users = {
  getByEmail(email: string) {
    return db.select().from(userTable).where(eq(userTable.email, email)).then(getFirstOrNull);
  },

  getById(userId: number) {
    return db.select().from(userTable).where(eq(userTable.id, userId)).then(getFirstOrNull);
  },

  create(user: Readonly<typeof userTable.$inferInsert>) {
    return db
      .insert(userTable)
      .values(user)
      .onConflictDoNothing({ target: userTable.email })
      .returning()
      .then(getFirstOrNull);
  },
};

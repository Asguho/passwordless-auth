import { eq } from "drizzle-orm";
import { Result } from "better-result";
import { db } from "#lib/server/db/index.ts";
import { userTable } from "#lib/server/db/schema.ts";
import { getFirstOrNull, getFirstOrThrow } from "./helpers.ts";

export const Users = {
  getByEmail(email: string) {
    return db.select().from(userTable).where(eq(userTable.email, email)).then(getFirstOrNull);
  },

  getById(userId: number) {
    return db.select().from(userTable).where(eq(userTable.id, userId)).then(getFirstOrNull);
  },

  create(user: Readonly<typeof userTable.$inferInsert>) {
    return Result.tryPromise({
      try: () =>
        db
          .insert(userTable)
          .values(user)
          .onConflictDoUpdate({ target: userTable.email, set: { email: user.email } })
          .returning()
          .then(getFirstOrThrow),
      catch: () => "Failed to create user",
    });
  },
};

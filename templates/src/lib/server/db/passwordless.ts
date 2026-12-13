import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

type IndexedColumn = Parameters<ReturnType<typeof index>["on"]>[0];

function indexes<T extends Readonly<Record<string, IndexedColumn>>>(
  ...keys: ReadonlyArray<readonly [keyof T, string]>
) {
  return (table: T) => keys.map(([column, name]) => index(name).on(table[column]));
}

const milliseconds = (name: string) => integer(name);

export const authUser = sqliteTable("auth_user", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
});

export const authSession = sqliteTable(
  "auth_session",
  {
    id: text("id").primaryKey(),
    tokenHash: text("token_hash").notNull().unique(),
    userId: text("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    userAgent: text("user_agent").notNull(),
    createdAt: milliseconds("created_at").notNull(),
    expiresAt: milliseconds("expires_at").notNull(),
  },
  indexes(["userId", "auth_session_user"], ["expiresAt", "auth_session_expiry"]),
);

export const authChallenge = sqliteTable(
  "auth_challenge",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull(),
    expiresAt: milliseconds("expires_at").notNull(),
  },
  indexes(["expiresAt", "auth_challenge_expiry"]),
);

export const authRateLimit = sqliteTable(
  "auth_rate_limit",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull(),
    expiresAt: milliseconds("expires_at").notNull(),
  },
  indexes(["expiresAt", "auth_rate_limit_expiry"]),
);

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type AdminRole = "owner" | "house_admin";

const houseGrants = () => ({
  allHouses: boolean("all_houses").notNull().default(false),
  siteIds: text("site_ids").array().notNull().default(sql`'{}'::text[]`),
});

export const adminUsers = pgTable(
  "admin_users",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    role: text("role").$type<AdminRole>().notNull().default("house_admin"),
    ...houseGrants(),
    revokedAt: timestamp("revoked_at", { mode: "date", withTimezone: true }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("admin_users_owner_idx")
      .on(table.role)
      .where(sql`${table.role} = 'owner'`),
    check(
      "admin_users_role_check",
      sql`${table.role} in ('owner', 'house_admin')`,
    ),
  ],
);

export const adminInvitations = pgTable("admin_invitations", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  email: text("email").notNull().unique(),
  tokenHash: text("token_hash").notNull().unique(),
  ...houseGrants(),
  expiresAt: timestamp("expires_at", {
    mode: "date",
    withTimezone: true,
  }).notNull(),
});

export const delegatedCalendarWrites = pgTable(
  "delegated_calendar_writes",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => adminUsers.id),
    siteId: text("site_id").notNull(),
    calendarId: text("calendar_id").notNull(),
    payloadHash: text("payload_hash").notNull(),
    confirmedAt: timestamp("confirmed_at", {
      mode: "date",
      withTimezone: true,
    }),
    eventId: text("event_id").notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.siteId,
        table.calendarId,
        table.eventId,
        table.userId,
        table.payloadHash,
      ],
      name: "delegated_calendar_writes_pk",
    }),
  ],
);

export const adminSessions = pgTable(
  "admin_sessions",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: integer("user_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("admin_sessions_user_id_idx").on(table.userId)],
);

export const adminBootstrapCodes = pgTable(
  "admin_bootstrap_codes",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    codeHash: text("code_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
    usedAt: timestamp("used_at", { mode: "date", withTimezone: true }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("admin_bootstrap_codes_lookup_idx").on(table.usedAt, table.expiresAt),
  ],
);

export const adminLoginAttempts = pgTable(
  "admin_login_attempts",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    clientIpHash: text("client_ip_hash"),
    emailHash: text("email_hash"),
    emailIpHash: text("email_ip_hash"),
    occurredAt: timestamp("occurred_at", {
      mode: "date",
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
    reason: text("reason").notNull(),
  },
  (table) => [
    index("admin_login_attempts_client_ip_idx").on(
      table.clientIpHash,
      table.occurredAt,
    ),
    index("admin_login_attempts_email_idx").on(
      table.emailHash,
      table.occurredAt,
    ),
    index("admin_login_attempts_email_ip_idx").on(
      table.emailIpHash,
      table.occurredAt,
    ),
    index("admin_login_attempts_occurred_at_idx").on(table.occurredAt),
    check(
      "admin_login_attempts_scope_chk",
      sql`${table.clientIpHash} is not null or ${table.emailHash} is not null or ${table.emailIpHash} is not null`,
    ),
  ],
);

export const googleCalendarConnection = pgTable(
  "google_calendar_connection",
  {
    id: integer("id").primaryKey(),
    clientId: text("client_id"),
    encryptedRefreshToken: text("encrypted_refresh_token"),
    revision: text("revision").notNull(),
    stateHash: text("state_hash"),
    sessionHash: text("session_hash"),
    pkceVerifier: text("pkce_verifier"),
    siteId: text("site_id"),
    stateExpiresAt: timestamp("state_expires_at", {
      mode: "date",
      withTimezone: true,
    }),
  },
  (table) => [
    check("google_calendar_connection_singleton", sql`${table.id} = 1`),
  ],
);

export const schema = {
  adminInvitations,
  delegatedCalendarWrites,
  adminBootstrapCodes,
  adminLoginAttempts,
  adminSessions,
  adminUsers,
  googleCalendarConnection,
};

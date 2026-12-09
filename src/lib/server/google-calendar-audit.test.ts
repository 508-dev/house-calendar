import { expect, test } from "bun:test";
import { PgDialect } from "drizzle-orm/pg-core";
import { delegatedCalendarWrites, googleCalendarConnection } from "./db-schema";
import { serverEnv } from "./env";
import { reconcileDelegatedCalendarWrites } from "./google-calendar-audit";
import { sealGoogleToken } from "./google-calendar-oauth";
import { getGoogleOAuthSettings } from "./google-calendar-settings";

test("reconciliation uses durable event metadata without needing the delegate's session", async () => {
  const env = {
    GOOGLE_CALENDAR_CLIENT_ID: "synthetic-client",
    GOOGLE_CALENDAR_CLIENT_SECRET: crypto.randomUUID(),
    GOOGLE_CALENDAR_TOKEN_KEY: Buffer.alloc(32, 7).toString("hex"),
    GOOGLE_CALENDAR_OAUTH_REDIRECT_URI:
      "https://house.example.test/admin/google-calendar/callback",
  };
  const restoreEnv = Object.fromEntries(
    Object.keys(env).map((key) => [key, process.env[key]]),
  );
  const originalFetch = globalThis.fetch;
  const originalDatabaseUrl = serverEnv.DATABASE_URL;
  const originalDb = globalThis.__houseCalendarDb;
  const originalSql = globalThis.__houseCalendarSql;
  const approved = {
    siteId: "tokyo",
    calendarId: "original@example.test",
    eventId: "saved-event",
    userId: 17,
    payloadHash: "saved-request",
  };
  const pending = [
    approved,
    { ...approved, userId: 19 },
    { ...approved, payloadHash: "different-request" },
    { ...approved, eventId: "missing-event" },
  ];
  const confirmed: unknown[][] = [];

  try {
    Object.assign(process.env, env);
    serverEnv.DATABASE_URL = "postgres://test";
    globalThis.__houseCalendarSql =
      (async () => []) as unknown as typeof globalThis.__houseCalendarSql;
    const settings = getGoogleOAuthSettings();
    if (!settings) throw new Error("Synthetic OAuth settings are missing.");
    globalThis.__houseCalendarDb = {
      select: () => ({
        from: (table: unknown) => ({
          where: async () => {
            if (table === delegatedCalendarWrites) return pending;
            expect(table).toBe(googleCalendarConnection);
            return [
              {
                clientId: settings.clientId,
                encryptedRefreshToken: sealGoogleToken(
                  crypto.randomUUID(),
                  settings,
                ),
              },
            ];
          },
        }),
      }),
      update: (table: unknown) => ({
        set: (values: { confirmedAt: Date }) => ({
          where: async (condition: Parameters<PgDialect["sqlToQuery"]>[0]) => {
            expect(table).toBe(delegatedCalendarWrites);
            expect(values.confirmedAt).toBeInstanceOf(Date);
            confirmed.push(new PgDialect().sqlToQuery(condition).params);
          },
        }),
      }),
    } as unknown as typeof globalThis.__houseCalendarDb;
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = new URL(input);
      if (url.hostname === "oauth2.googleapis.com") {
        return Response.json({ access_token: crypto.randomUUID() });
      }
      expect(init?.method).toBeUndefined();
      expect(url.pathname).toStartWith(
        "/calendar/v3/calendars/original%40example.test/events/",
      );
      if (url.pathname.endsWith("/missing-event")) {
        return new Response(null, { status: 404 });
      }
      return Response.json({
        id: approved.eventId,
        extendedProperties: {
          private: {
            houseCalendarAdmin: String(approved.userId),
            houseCalendarPayload: approved.payloadHash,
          },
        },
      });
    }) as typeof fetch;
    expect(await reconcileDelegatedCalendarWrites()).toEqual({
      confirmed: 1,
      unresolved: 3,
      failed: 0,
    });
    expect(confirmed).toEqual([Object.values(approved)]);
  } finally {
    for (const [key, value] of Object.entries(restoreEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    globalThis.fetch = originalFetch;
    globalThis.__houseCalendarDb = originalDb;
    globalThis.__houseCalendarSql = originalSql;
    serverEnv.DATABASE_URL = originalDatabaseUrl;
  }
});

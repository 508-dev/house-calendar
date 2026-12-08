import { and, eq, isNull } from "drizzle-orm";
import { ensureAuthSchema } from "./auth";
import { getDb } from "./db";
import { delegatedCalendarWrites } from "./db-schema";
import { readGoogleEvent } from "./google-calendar-events";
import { getGoogleAccessToken } from "./google-calendar-oauth";
import { getGoogleOAuthSettings } from "./google-calendar-settings";

type DelegatedWrite = Pick<
  typeof delegatedCalendarWrites.$inferInsert,
  "siteId" | "calendarId" | "eventId" | "userId" | "payloadHash"
>;

export async function recordDelegatedWriteIntent(write: DelegatedWrite) {
  await getDb()
    .insert(delegatedCalendarWrites)
    .values(write)
    .onConflictDoNothing();
}

export async function confirmDelegatedWrite(write: DelegatedWrite) {
  const table = delegatedCalendarWrites;
  await getDb()
    .update(table)
    .set({ confirmedAt: new Date() })
    .where(
      and(
        eq(table.siteId, write.siteId),
        eq(table.calendarId, write.calendarId),
        eq(table.eventId, write.eventId),
        eq(table.userId, write.userId),
        eq(table.payloadHash, write.payloadHash),
        isNull(table.confirmedAt),
      ),
    );
}

export async function reconcileDelegatedCalendarWrites() {
  await ensureAuthSchema();
  const table = delegatedCalendarWrites;
  const pending = await getDb()
    .select()
    .from(table)
    .where(isNull(table.confirmedAt));
  if (pending.length === 0) return { confirmed: 0, unresolved: 0, failed: 0 };

  const settings = getGoogleOAuthSettings();
  const accessToken = settings && (await getGoogleAccessToken(settings));
  if (!accessToken)
    throw new Error("Reconnect Google Calendar before reconciling writes.");

  let confirmed = 0;
  let failed = 0;
  for (const write of pending) {
    try {
      const event = await readGoogleEvent({ ...write, accessToken });
      const properties = event?.extendedProperties?.private;
      if (
        properties?.houseCalendarAdmin === String(write.userId) &&
        properties.houseCalendarPayload === write.payloadHash
      ) {
        await confirmDelegatedWrite(write);
        confirmed++;
      }
    } catch {
      failed++;
    }
  }

  return { confirmed, unresolved: pending.length - confirmed - failed, failed };
}

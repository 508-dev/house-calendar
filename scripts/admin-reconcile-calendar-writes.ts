import { closeDb } from "../src/lib/server/db";
import { reconcileDelegatedCalendarWrites } from "../src/lib/server/google-calendar-audit";

try {
  const { confirmed, unresolved, failed } =
    await reconcileDelegatedCalendarWrites();
  console.log(
    `Calendar write audit: ${confirmed} confirmed, ${unresolved} unresolved, ${failed} failed.`,
  );
  if (failed) process.exitCode = 1;
} catch {
  console.error(
    "Calendar write reconciliation failed. Check database and Google Calendar connectivity.",
  );
  process.exitCode = 1;
} finally {
  await closeDb();
}

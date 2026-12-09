import { afterEach, describe, expect, mock, test } from "bun:test";
import {
  appConfigSchema,
  configToHouseConfig,
  getDefaultSiteId,
  getSiteConfig,
} from "@/lib/config/config";
import exampleConfig from "../../../config/config.example.json";

const EMPTY_ICS = `BEGIN:VCALENDAR
VERSION:2.0
END:VCALENDAR
`;

const TIMED_ONLY_ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:cleaner-1
SUMMARY:Cleaner 1pm-3:30pm JST
DTSTART;TZID=Asia/Tokyo:20260429T130000
DTEND;TZID=Asia/Tokyo:20260429T153000
END:VEVENT
BEGIN:VEVENT
UID:test-private-1
CLASS:PRIVATE
SUMMARY:Test Event
DTSTART:20260429T081500Z
DTEND:20260429T111500Z
END:VEVENT
END:VCALENDAR
`;

mock.module("server-only", () => ({}));

const { invalidateCalendarData, loadCalendarData, projectAdminAvailability } =
  await import("./calendar-data");

const originalFetch = globalThis.fetch;
const originalNodeEnv = process.env.NODE_ENV;
const appConfig = appConfigSchema.parse(exampleConfig);
const siteId = getDefaultSiteId(appConfig);
const siteConfig = getSiteConfig(appConfig, siteId);

if (!siteConfig) {
  throw new Error("Example config must include the default site.");
}

const houseConfig = configToHouseConfig(siteConfig);
const calendarEnvVar =
  "envVar" in siteConfig.calendars[0] ? siteConfig.calendars[0].envVar : null;
const originalCalendarUrl = calendarEnvVar
  ? process.env[calendarEnvVar]
  : undefined;

function setNodeEnv(value: string | undefined) {
  if (value === undefined) {
    Reflect.deleteProperty(process.env, "NODE_ENV");
    return;
  }

  Object.defineProperty(process.env, "NODE_ENV", {
    configurable: true,
    enumerable: true,
    value,
    writable: true,
  });
}

function setCalendarUrl(value: string | undefined) {
  if (!calendarEnvVar) {
    return;
  }

  if (value === undefined) {
    Reflect.deleteProperty(process.env, calendarEnvVar);
    return;
  }

  Object.defineProperty(process.env, calendarEnvVar, {
    configurable: true,
    enumerable: true,
    value,
    writable: true,
  });
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  setNodeEnv(originalNodeEnv);
  setCalendarUrl(originalCalendarUrl);
});

test("invalidating a house leaves other houses cached", async () => {
  setNodeEnv("production");
  const sites = appConfig.sites.map((site, index) => ({
    ...site,
    calendars: [
      {
        id: "test",
        label: "Test",
        provider: "ics" as const,
        url: `https://example.test/${index}`,
      },
    ],
  }));
  const fetchFeed = mock(
    async (_url: string, _options: RequestInit) => new Response(EMPTY_ICS),
  );
  globalThis.fetch = fetchFeed as unknown as typeof fetch;
  const now = new Date("2026-04-19T00:00:00.000Z");

  try {
    await Promise.all(
      sites.map((siteConfig) =>
        loadCalendarData({ appConfig, siteConfig, forceRefresh: true, now }),
      ),
    );
    expect(fetchFeed).toHaveBeenCalledTimes(2);
    invalidateCalendarData(sites[0].site.id);
    await Promise.all(
      sites.map((siteConfig) =>
        loadCalendarData({ appConfig, siteConfig, now }),
      ),
    );
    expect(fetchFeed).toHaveBeenCalledTimes(3);
    expect(fetchFeed.mock.calls[2]).toEqual([
      "https://example.test/0",
      { cache: "no-store" },
    ]);
  } finally {
    for (const site of sites) invalidateCalendarData(site.site.id);
  }
});

describe("loadCalendarData", () => {
  test("uses sample data in development when ICS imports no all-day events", async () => {
    setNodeEnv("development");
    setCalendarUrl("https://example.com/calendar.ics");
    globalThis.fetch = mock(
      async () => new Response(EMPTY_ICS, { status: 200 }),
    ) as unknown as typeof fetch;

    const result = await loadCalendarData({
      appConfig,
      forceRefresh: true,
      houseConfig,
      now: new Date("2026-04-19T00:00:00.000Z"),
      siteConfig,
      siteId,
    });

    expect(result.source).toBe("sample");
    expect(result.importedEventCount).toBe(0);
    expect(result.warnings).toContain(
      "No all-day ICS events were imported. Showing sample data in development.",
    );
  });

  test("keeps the real empty state in production when ICS imports no all-day events", async () => {
    setNodeEnv("production");
    setCalendarUrl("https://example.com/calendar.ics");
    globalThis.fetch = mock(
      async () => new Response(EMPTY_ICS, { status: 200 }),
    ) as unknown as typeof fetch;

    const result = await loadCalendarData({
      appConfig,
      forceRefresh: true,
      houseConfig,
      now: new Date("2026-04-19T00:00:00.000Z"),
      siteConfig,
      siteId,
    });

    expect(result.source).toBe("ics");
    expect(result.eventInterpretations).toEqual([]);
    expect(result.importedEventCount).toBe(0);
    expect(result.warnings).toContain("No all-day ICS events were imported.");
    expect(
      result.warnings.some((warning) => warning.includes("sample data")),
    ).toBeFalse();
    expect(result.availability.every((day) => day.status === "available")).toBe(
      true,
    );
  });

  test("shows timed day events in production without counting them as all-day stays", async () => {
    setNodeEnv("production");
    setCalendarUrl("https://example.com/calendar.ics");
    globalThis.fetch = mock(
      async () => new Response(TIMED_ONLY_ICS, { status: 200 }),
    ) as unknown as typeof fetch;

    const result = await loadCalendarData({
      appConfig,
      forceRefresh: true,
      houseConfig,
      now: new Date("2026-04-19T00:00:00.000Z"),
      siteConfig,
      siteId,
    });

    const eventDay = result.availability.find(
      (day) => day.date === "2026-04-29",
    );

    expect(result.source).toBe("ics");
    expect(result.importedEventCount).toBe(0);
    expect(result.eventInterpretations).toHaveLength(2);
    expect(result.eventInterpretations.map((row) => row.raw.id)).toEqual([
      "cleaner-1",
      "test-private-1",
    ]);
    expect(result.warnings).toContain("No all-day ICS events were imported.");
    expect(eventDay?.events).toEqual([
      {
        allDay: false,
        endDate: "2026-04-29T06:30:00.000Z",
        id: "cleaner-1",
        startDate: "2026-04-29T04:00:00.000Z",
        title: "Cleaner 1pm-3:30pm JST",
      },
    ]);
  });
});

test("delegated availability hides unconfirmed capacity and keeps known occupancy when one feed fails", async () => {
  setNodeEnv("production");
  const site = {
    ...siteConfig,
    calendars: [
      {
        id: "live",
        label: "Live",
        provider: "ics" as const,
        url: "https://example.test/live",
      },
      {
        id: "failed",
        label: "Private feed",
        provider: "ics" as const,
        url: "https://example.test/failed",
      },
    ],
  };
  const feed = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:private-stay-1
CLASS:PRIVATE
SUMMARY:Private Guest stays (guest room)
DTSTART;VALUE=DATE:20260429
DTEND;VALUE=DATE:20260501
END:VEVENT
END:VCALENDAR`;
  globalThis.fetch = mock(async (url: string) =>
    url.endsWith("/live")
      ? new Response(feed)
      : new Response(null, { status: 503 }),
  ) as unknown as typeof fetch;

  try {
    const data = await loadCalendarData({
      appConfig,
      houseConfig,
      siteConfig: site,
      forceRefresh: true,
      now: new Date("2026-04-28T00:00:00.000Z"),
    });
    expect(data.feedsComplete).toBe(false);
    const projected = projectAdminAvailability(
      data.availability,
      data.feedsComplete,
    );
    const clearDay = projected.find(({ date }) => date === "2026-04-28");
    const occupiedDay = projected.find(({ date }) => date === "2026-04-29");
    expect(clearDay?.status).toBe("unknown");
    expect(clearDay?.rooms.map(({ status }) => status)).toEqual([
      "unknown",
      "unknown",
    ]);
    expect(occupiedDay?.status).toBe("partial");
    expect(
      occupiedDay?.rooms.find(({ id }) => id === "guest-room")?.status,
    ).toBe("occupied");
    expect(occupiedDay?.rooms.find(({ id }) => id === "my-room")?.status).toBe(
      "unknown",
    );
    expect(occupiedDay?.events).toEqual([]);
    expect(occupiedDay?.presence).toEqual([]);
    expect(JSON.stringify(projected)).not.toContain("Private");
    const complete = projectAdminAvailability(data.availability, true);
    expect(complete.find(({ date }) => date === "2026-04-28")?.status).toBe(
      "available",
    );
  } finally {
    invalidateCalendarData(site.site.id);
  }
});

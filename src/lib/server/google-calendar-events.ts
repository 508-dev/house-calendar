import { createHash } from "node:crypto";
import { z } from "zod";
import { configToHouseConfig, type SiteConfig } from "@/lib/config/config";
import { buildStayTitle } from "@/lib/house/stay-form";
import { googleEventsUrl, googleFetch } from "./google-calendar-settings";

const eventFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4_000).optional(),
};

export const calendarEventInput = z
  .union([
    z.strictObject({
      ...eventFields,
      startDate: z.iso.date(),
      checkoutDate: z.iso.date(),
    }),
    z.strictObject({
      ...eventFields,
      startDateTime: z.iso.datetime({ offset: true }),
      endDateTime: z.iso.datetime({ offset: true }),
      showAsViewerNote: z.boolean().default(false),
    }),
  ])
  .refine((event) => {
    if ("startDate" in event) return event.checkoutDate > event.startDate;
    return Date.parse(event.endDateTime) > Date.parse(event.startDateTime);
  });

const structuredStayInput = z
  .strictObject({
    startDate: z.iso.date(),
    checkoutDate: z.iso.date(),
    description: eventFields.description,
    stay: z.strictObject({
      guestName: z.string().max(200),
      status: z.enum(["confirmed", "tentative"]).optional(),
      target: z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("room"), roomId: z.string().min(1) }),
        z.strictObject({ kind: z.literal("house") }),
        z.strictObject({ kind: z.literal("unassigned") }),
      ]),
    }),
  })
  .refine(({ startDate, checkoutDate }) => checkoutDate > startDate);

type StructuredStayInput = z.output<typeof structuredStayInput>;

export function resolveCalendarEventInput(body: unknown, site: SiteConfig) {
  const structured = structuredStayInput.safeParse(body);
  if (!structured.success) {
    return {
      input: calendarEventInput.safeParse(body),
      structured: undefined,
      issue: undefined,
    };
  }

  const { stay, ...dates } = structured.data;
  const house = configToHouseConfig(site);
  const title = buildStayTitle(stay.guestName, stay.target, house, stay.status);
  const roomId = stay.target.kind === "room" ? stay.target.roomId : null;
  const issue = title
    ? undefined
    : roomId && !house.rooms.some((room) => room.id === roomId)
      ? ("room_not_configured" as const)
      : ("stay_title_unrecognized" as const);
  return {
    input: calendarEventInput.safeParse({ ...dates, title }),
    structured: structured.data,
    issue,
  };
}

type CalendarEventInput = z.output<typeof calendarEventInput>;
type EndDateMode = SiteConfig["calendarInterpretation"]["allDayEndDateMode"];

function nextDate(date: string): string {
  const day = new Date(date);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().split("T")[0];
}

function eventPayload(event: CalendarEventInput, endDateMode: EndDateMode) {
  const text = {
    summary: event.title,
    description: event.description || undefined,
  };
  if ("startDate" in event) {
    return {
      ...text,
      visibility: "private",
      start: { date: event.startDate },
      end: {
        date:
          endDateMode === "checkout_day"
            ? nextDate(event.checkoutDate)
            : event.checkoutDate,
      },
    };
  }
  return {
    ...text,
    visibility: event.showAsViewerNote ? "default" : "private",
    start: { dateTime: new Date(event.startDateTime).toISOString() },
    end: { dateTime: new Date(event.endDateTime).toISOString() },
  };
}

function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function calendarEventId(siteId: string, key: string): string {
  return fingerprint([siteId, key.toLowerCase()]);
}

export function structuredStayFingerprint({
  startDate,
  checkoutDate,
  description,
  stay,
}: StructuredStayInput): string {
  const { target } = stay;
  return fingerprint([
    "structured_stay",
    startDate,
    checkoutDate,
    description || "",
    stay.guestName,
    target.kind,
    target.kind === "room" ? target.roomId : null,
    ...(stay.status === "tentative" ? ["tentative"] : []),
  ]);
}

export function makeGoogleEvent(
  site: SiteConfig,
  idempotencyKey: string,
  input: CalendarEventInput,
  {
    delegatedUserId,
    structured,
  }: { delegatedUserId?: number; structured?: StructuredStayInput } = {},
) {
  const event = eventPayload(
    input,
    site.calendarInterpretation.allDayEndDateMode,
  );
  return {
    ...event,
    id: calendarEventId(site.site.id, idempotencyKey),
    extendedProperties: {
      private: {
        houseCalendarPayload: structured
          ? structuredStayFingerprint(structured)
          : fingerprint(event),
        ...(delegatedUserId === undefined
          ? {}
          : { houseCalendarAdmin: String(delegatedUserId) }),
      },
    },
  };
}

const googleEventResponse = z.object({
  id: z.string(),
  htmlLink: z.string().optional(),
  status: z.string().optional(),
  extendedProperties: z
    .object({
      private: z.record(z.string(), z.string()).optional(),
    })
    .optional(),
});

function eventLink(link: string | undefined): string | null {
  if (!link || !URL.canParse(link)) return null;
  const url = new URL(link);
  if (url.username || url.password) return null;
  if (url.origin === "https://calendar.google.com") return url.href;
  if (
    url.origin === "https://www.google.com" &&
    url.pathname === "/calendar/event"
  )
    return url.href;
  return null;
}

function eventResult(
  event: z.output<typeof googleEventResponse>,
  properties = event.extendedProperties?.private,
) {
  const actor = properties?.houseCalendarAdmin;
  const payloadHash = properties?.houseCalendarPayload;
  return {
    eventId: event.id,
    eventUrl: eventLink(event.htmlLink),
    ...(actor &&
    /^[1-9][0-9]{0,9}$/.test(actor) &&
    Number(actor) <= 2_147_483_647 &&
    payloadHash
      ? { delegatedWrite: { userId: Number(actor), payloadHash } }
      : {}),
  };
}

type GoogleEventLookup = {
  accessToken: string;
  calendarId: string;
  eventId: string;
};

export async function readGoogleEvent({
  accessToken,
  calendarId,
  eventId,
}: GoogleEventLookup) {
  const url = googleEventsUrl(calendarId);
  url.pathname += `/${encodeURIComponent(eventId)}`;
  const response = await googleFetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (response.status === 404 || response.status === 410) return null;
  if (!response.ok) throw new Error("Google event lookup failed.");
  const existing = googleEventResponse.parse(await response.json());
  if (existing.id !== eventId) throw new Error("Unexpected Google event ID.");
  return existing;
}

export async function replayGoogleEvent(
  lookup: GoogleEventLookup,
  payloadHash: string,
) {
  const existing = await readGoogleEvent(lookup);
  if (!existing) return { kind: "missing" } as const;
  if (
    existing.status === "cancelled" ||
    existing.extendedProperties?.private?.houseCalendarPayload !== payloadHash
  )
    return { kind: "conflict" } as const;
  return { kind: "replayed", ...eventResult(existing) } as const;
}

export async function insertGoogleEvent({
  accessToken,
  calendarId,
  event,
}: {
  accessToken: string;
  calendarId: string;
  event: ReturnType<typeof makeGoogleEvent>;
}) {
  const url = googleEventsUrl(calendarId);
  const insertion = await googleFetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(event),
  });
  if (insertion.status === 403 || insertion.status === 404) {
    return { kind: "calendar_access" } as const;
  }
  if (insertion.status === 409) {
    const result = await replayGoogleEvent(
      { accessToken, calendarId, eventId: event.id },
      event.extendedProperties.private.houseCalendarPayload,
    );
    return result.kind === "missing" ? ({ kind: "conflict" } as const) : result;
  }
  if (!insertion.ok) throw new Error("Google event request failed.");

  const created = googleEventResponse.parse(await insertion.json());
  if (created.id !== event.id) throw new Error("Unexpected Google event ID.");
  return {
    kind: "created",
    ...eventResult(created, event.extendedProperties.private),
  } as const;
}

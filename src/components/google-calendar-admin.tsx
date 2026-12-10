import { type FormEvent, useEffect, useRef, useState } from "react";
import type { DateRange } from "react-day-picker";
import {
  StayAccommodation,
  type StayCalendarData,
  StayDatePicker,
} from "@/components/stay-calendar";
import { Button } from "@/components/ui/button";
import { DialogClose } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { dateTimeInTimeZoneToIso, formatCalendarDate } from "@/lib/house/date";
import type { StayStatus, StayTarget } from "@/lib/house/stay-form";
import type { HouseConfig } from "@/lib/house/types";

type CalendarAdminData =
  | { status: "unavailable"; canDisconnect?: boolean }
  | {
      status: "connected" | "disconnected" | "reconnect";
      sourceLabel?: string;
      showViewerNotes: boolean;
      includesCheckoutDay: boolean;
    };

const notices: ReadonlyMap<string, string> = new Map([
  ["disconnected", "Google Calendar disconnected."],
  [
    "manual_revoke",
    "Local access was removed. Remove access in your Google Account to finish revoking the grant.",
  ],
  ["unavailable", "Check the Google Calendar and ICS settings for this house."],
  ["failed", "The Google Calendar request failed. Try again."],
  ["cancelled", "Google Calendar authorization was cancelled."],
  [
    "calendar_access",
    "The Google account could not access the configured calendar as owner.",
  ],
  [
    "consent_required",
    "Google did not grant offline event access. Connect again and allow calendar event access.",
  ],
  [
    "superseded",
    "This connection request was replaced. Open the latest connection request.",
  ],
]);

const eventModes = [
  { id: "stay", label: "Stay" },
  { id: "timed", label: "Timed event" },
  { id: "all-day", label: "Other all-day" },
] as const;

function localTimeToIso(value: FormDataEntryValue | null, timezone: string) {
  if (typeof value !== "string") return null;
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!parts) return null;
  const [, year, month, day, hour, minute] = parts.map(Number);
  return dateTimeInTimeZoneToIso(
    { year, month, day, hour, minute, second: 0 },
    timezone,
  );
}

export function GoogleCalendarAdmin({
  data,
  siteId,
  house,
  stayCalendar,
  notice,
  isOwner,
  inDialog = false,
  initialStayDates,
}: {
  data: CalendarAdminData;
  siteId: string;
  house: Pick<HouseConfig, "timezone"> & {
    rooms: Pick<HouseConfig["rooms"][number], "id" | "name">[];
  };
  isOwner: boolean;
  stayCalendar: StayCalendarData | null;
  notice?: string;
  inDialog?: boolean;
  initialStayDates?: DateRange;
}) {
  const [mode, setMode] = useState<(typeof eventModes)[number]["id"]>("stay");
  const [dates, setDates] = useState<DateRange | undefined>(initialStayDates);
  const [target, setTarget] = useState<StayTarget | null>(null);
  const [stayStatus, setStayStatus] = useState<StayStatus>("confirmed");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [error, setError] = useState<string>();
  const [created, setCreated] = useState<{
    eventUrl: string | null;
    stayStatus?: StayStatus;
  }>();
  const lastRequest = useRef<{ body: string; key: string }>(undefined);
  const pending = useRef(false);
  const doneButton = useRef<HTMLButtonElement>(null);
  const status =
    data.status === "connected" && needsReconnect ? "reconnect" : data.status;
  const actionUrl = `/admin/${siteId}/google-calendar`;
  const connectionNotice = isOwner && notice ? notices.get(notice) : undefined;
  const isStay = mode === "stay";
  const timed = mode === "timed";
  const timezone = house.timezone;
  const targetName =
    target?.kind === "room"
      ? (house.rooms.find((room) => room.id === target.roomId)?.name ?? "Room")
      : "Whole house";

  useEffect(() => setReady(true), []);
  useEffect(() => {
    if (inDialog && created) doneButton.current?.focus();
  }, [created, inDialog]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setError(undefined);
    setCreated(undefined);

    let range: object;
    if (timed) {
      const startDateTime = localTimeToIso(fields.get("start"), timezone);
      const endDateTime = localTimeToIso(fields.get("end"), timezone);
      if (!startDateTime || !endDateTime) {
        setError(`Enter valid start and end times in ${timezone}.`);
        return;
      }
      range = {
        startDateTime,
        endDateTime,
        showAsViewerNote: fields.get("showAsViewerNote") === "on",
      };
    } else {
      if (!dates?.from || !dates.to) {
        setError(
          isStay
            ? "Select arrival and checkout dates."
            : "Select start and end dates.",
        );
        return;
      }
      range = {
        startDate: formatCalendarDate(dates.from),
        checkoutDate: formatCalendarDate(dates.to),
      };
    }

    if (isStay && !target) {
      setError("Select a room, the whole house, or unassigned.");
      return;
    }
    const body = JSON.stringify({
      ...(isStay
        ? {
            stay: {
              guestName: String(fields.get("guest") ?? ""),
              target,
              ...(stayStatus === "tentative" ? { status: stayStatus } : {}),
            },
          }
        : { title: fields.get("title") }),
      description: fields.get("description"),
      ...range,
    });
    if (lastRequest.current?.body !== body) {
      lastRequest.current = { body, key: crypto.randomUUID() };
    }

    pending.current = true;
    setBusy(true);
    try {
      const response = await fetch(`/api/sites/${siteId}/events`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": lastRequest.current.key,
        },
        body,
      });
      const result = await response.json();
      if (!response.ok) {
        if (result.error?.code === "google_reconnect_required")
          setNeedsReconnect(true);
        setError(
          result.error?.message ??
            "Calendar creation could not be confirmed. Try again.",
        );
        return;
      }
      setCreated({
        eventUrl: result.eventUrl,
        stayStatus: isStay ? stayStatus : undefined,
      });
      form.reset();
      setDates(undefined);
      setTarget(null);
      setStayStatus("confirmed");
      lastRequest.current = undefined;
    } catch {
      setError(
        "Calendar creation could not be confirmed. Submit the same event to retry.",
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      className={
        inDialog
          ? undefined
          : "rounded-[2rem] border border-[color:var(--app-card-border)] bg-[color:var(--app-card)] p-6 shadow-[var(--app-shadow)] sm:p-8"
      }
    >
      {!inDialog && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">
            {status === "connected" ? "Create event" : "Google Calendar"}
          </h2>
          {status === "connected" && (
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-[var(--app-accent-strong)]">
              Google Calendar connected
            </span>
          )}
        </div>
      )}
      {!inDialog && data.status !== "unavailable" && data.sourceLabel && (
        <p className="mt-2 text-sm text-[var(--app-muted)]">
          {data.sourceLabel}
        </p>
      )}
      {connectionNotice && (
        <p role="status" className="mt-3 text-sm">
          {connectionNotice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-[var(--app-danger)]">
          {error}
        </p>
      )}
      {status === "unavailable" && !connectionNotice && (
        <p className="mt-3 text-sm text-[var(--app-muted)]">
          Google Calendar writes are unavailable for this house.
        </p>
      )}
      {!isOwner &&
        !inDialog &&
        (status === "disconnected" || status === "reconnect") && (
          <p className="mt-3 text-sm text-[var(--app-muted)]">
            Ask the owner to connect Google Calendar.
          </p>
        )}
      {isOwner &&
        !inDialog &&
        status !== "unavailable" &&
        status !== "connected" && (
          <form
            action={`${actionUrl}?action=connect`}
            method="post"
            className="mt-4"
          >
            <Button type="submit">
              {status === "reconnect"
                ? "Reconnect Google Calendar"
                : "Connect Google Calendar"}
            </Button>
          </form>
        )}
      {inDialog && needsReconnect && (
        <p className="mt-3 text-sm text-[var(--app-muted)]">
          {isOwner ? (
            <a className="underline" href={`/admin/${siteId}`}>
              Reconnect in admin
            </a>
          ) : (
            "Ask the owner to reconnect Google Calendar."
          )}
        </p>
      )}
      {data.status === "connected" &&
        status === "connected" &&
        (!inDialog || !created) &&
        stayCalendar && (
          <form
            className={inDialog ? "space-y-4" : "mt-5 space-y-4"}
            method="post"
            action={`/api/sites/${siteId}/events`}
            onSubmit={submit}
          >
            <fieldset disabled={busy || !ready} className="space-y-4">
              <fieldset
                aria-label="Event type"
                className="flex flex-wrap gap-1 rounded-xl bg-[var(--app-background-strong)]/60 p-1"
              >
                {eventModes
                  .filter(({ id }) => isOwner || id !== "all-day")
                  .map(({ id, label }) => (
                    <Button
                      key={id}
                      type="button"
                      aria-pressed={mode === id}
                      variant="ghost"
                      className="h-auto flex-1 px-2 py-2 text-xs sm:text-sm aria-pressed:bg-white aria-pressed:shadow-sm"
                      onClick={() => {
                        setMode(id);
                        setError(undefined);
                      }}
                    >
                      {label}
                    </Button>
                  ))}
              </fieldset>
              {isStay && (
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">
                    Stay status
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {(["confirmed", "tentative"] as const).map((option) => (
                      <Button
                        key={option}
                        type="button"
                        variant={
                          stayStatus === option ? "secondary" : "outline"
                        }
                        aria-pressed={stayStatus === option}
                        className="capitalize aria-pressed:border-[var(--app-accent)]"
                        onClick={() => setStayStatus(option)}
                      >
                        {option}
                      </Button>
                    ))}
                  </div>
                </fieldset>
              )}
              {timed ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="googleEventStart">Starts</Label>
                      <Input
                        id="googleEventStart"
                        name="start"
                        type="datetime-local"
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="googleEventEnd">Ends</Label>
                      <Input
                        id="googleEventEnd"
                        name="end"
                        type="datetime-local"
                        required
                      />
                    </div>
                  </div>
                  <p className="text-sm text-[var(--app-muted)]">
                    Times are in {timezone}.
                  </p>
                </>
              ) : (
                <div
                  className={
                    isStay
                      ? inDialog
                        ? "grid gap-5 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]"
                        : "grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]"
                      : "max-w-md"
                  }
                >
                  <StayDatePicker
                    data={stayCalendar}
                    today={stayCalendar.today}
                    range={dates}
                    onRangeChange={setDates}
                    target={target}
                    targetName={targetName}
                    isStay={isStay}
                  />
                  {isStay && (
                    <StayAccommodation
                      rooms={house.rooms}
                      target={target}
                      onTargetChange={setTarget}
                      data={stayCalendar}
                      range={dates}
                    />
                  )}
                </div>
              )}
              {!timed && dates?.to && data.includesCheckoutDay && (
                <p className="text-xs text-[var(--app-muted)]">
                  Google Calendar also shows the event on the checkout date.
                </p>
              )}
              {isStay ? (
                <div className="space-y-2">
                  <Label htmlFor="googleEventGuest">
                    Guest name (optional)
                  </Label>
                  <Input id="googleEventGuest" name="guest" maxLength={120} />
                </div>
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="googleEventTitle">Title</Label>
                  <Input
                    key={mode}
                    id="googleEventTitle"
                    name="title"
                    required
                    maxLength={200}
                  />
                </div>
              )}
              <details className="text-sm">
                <summary className="w-fit cursor-pointer font-medium text-[var(--app-muted)]">
                  Description (optional)
                </summary>
                <Textarea
                  aria-label="Description"
                  name="description"
                  className="mt-2"
                  maxLength={4000}
                />
              </details>
              {timed && data.showViewerNotes && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="showAsViewerNote" />
                  Allow viewers to see this timed note
                </label>
              )}
              <Button type="submit" disabled={busy}>
                {busy ? "Creating…" : isStay ? "Create stay" : "Create event"}
              </Button>
            </fieldset>
          </form>
        )}
      {created && (
        <p role="status" className="mt-4 text-sm">
          {created.stayStatus === "tentative"
            ? "Tentative stay created."
            : created.stayStatus
              ? "Stay created."
              : "Event created."}{" "}
          House availability updates after Google’s ICS feed catches up.
          {created.eventUrl && (
            <>
              {" "}
              <a
                href={created.eventUrl}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                Open in Google Calendar
              </a>
            </>
          )}
        </p>
      )}
      {inDialog && created && (
        <DialogClose asChild>
          <Button className="mt-4" type="button" ref={doneButton}>
            Done
          </Button>
        </DialogClose>
      )}
      {isOwner &&
        !inDialog &&
        (status === "connected" ||
          status === "reconnect" ||
          (data.status === "unavailable" && data.canDisconnect)) && (
          <details className="mt-5 border-t border-[var(--app-card-border)] pt-3 text-sm">
            <summary className="w-fit cursor-pointer text-[var(--app-muted)]">
              Manage connection
            </summary>
            <form
              action={`${actionUrl}?action=disconnect`}
              method="post"
              className="mt-3"
            >
              <Button type="submit" variant="outline">
                Disconnect Google Calendar for all houses
              </Button>
            </form>
          </details>
        )}
    </section>
  );
}

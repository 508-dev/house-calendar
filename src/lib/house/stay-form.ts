import { differenceInCalendarDays, parseISO } from "date-fns";
import { parseEventTitle } from "./parser";
import type { DailyAvailability, HouseConfig } from "./types";

export type StayStatus = "confirmed" | "tentative";

export type StayTarget =
  | { kind: "room"; roomId: string }
  | { kind: "house" }
  | { kind: "unassigned" };

export type StayCalendarDay = Pick<DailyAvailability, "date" | "status"> & {
  rooms: Array<Pick<DailyAvailability["rooms"][number], "id" | "status">>;
};

export type StayNightStatus = "free" | "tentative" | "occupied" | "unknown";

export function getStayNightStatus(
  day: StayCalendarDay | undefined,
  target: StayTarget | null,
  feedsComplete: boolean,
): StayNightStatus {
  if (!day) return "unknown";

  const status =
    target?.kind === "room"
      ? (day.rooms.find((room) => room.id === target.roomId)?.status ??
        "unknown")
      : getWholeHouseStatus(day);
  return status === "free" && !feedsComplete ? "unknown" : status;
}

function getWholeHouseStatus(day: StayCalendarDay): StayNightStatus {
  if (
    day.status === "partial" ||
    day.status === "unavailable" ||
    day.rooms.some((room) => room.status === "occupied")
  ) {
    return "occupied";
  }
  if (day.status === "available") return "free";
  return day.status;
}

export function summarizeStayNights(
  days: StayCalendarDay[],
  startDate: string,
  checkoutDate: string,
  target: StayTarget,
  feedsComplete: boolean,
): Record<StayNightStatus, number> {
  const nights = differenceInCalendarDays(
    parseISO(checkoutDate),
    parseISO(startDate),
  );
  const counts = { free: 0, tentative: 0, occupied: 0, unknown: nights };
  for (const day of days) {
    if (day.date >= startDate && day.date < checkoutDate) {
      const status = getStayNightStatus(day, target, feedsComplete);
      counts.unknown--;
      counts[status]++;
    }
  }
  return counts;
}

export function buildStayTitle(
  name: string,
  target: StayTarget,
  house: HouseConfig,
  status: StayStatus = "confirmed",
): string | null {
  // The parser uses the first bracket group for the room. Keep it for the
  // selected accommodation even if the entered guest name has a nickname.
  const guest =
    name
      .replace(/[()[\]]/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "Guest";
  const room =
    target.kind === "room"
      ? house.rooms.find((room) => room.id === target.roomId)
      : undefined;
  const hints =
    target.kind === "room"
      ? room
        ? [room.name, ...room.aliases]
        : []
      : [target.kind === "house" ? "whole house" : "unassigned"];
  const scope = target.kind === "unassigned" ? "unassigned_room" : target.kind;

  const matches = (title: string) => {
    if (title.length > 200) return false;
    const parsed = parseEventTitle(title, house);
    return (
      parsed.type === "stay" &&
      parsed.scope === scope &&
      parsed.stayStatus === status &&
      (parsed.personId !== undefined || parsed.guestName === guest) &&
      (target.kind !== "room" || parsed.roomId === target.roomId)
    );
  };

  const marker = status === "tentative" ? ", tentative" : "";
  const endings = hints.map((hint) => `stays (${hint}${marker})`);
  // Names containing calendar keywords can change the interpretation when
  // placed before the stay verb. The parser treats the suffix as a literal name.
  return (
    endings.map((ending) => `${guest} ${ending}`).find(matches) ??
    endings.map((ending) => `Guest ${ending} — ${guest}`).find(matches) ??
    null
  );
}

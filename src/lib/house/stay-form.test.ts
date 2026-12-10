import { expect, test } from "bun:test";
import exampleConfig from "../../../config/config.example.json";
import { configToHouseConfig, siteConfigSchema } from "../config/config";
import { parseEventTitle } from "./parser";
import {
  buildStayTitle,
  getStayNightStatus,
  type StayCalendarDay,
  summarizeStayNights,
} from "./stay-form";

const house = configToHouseConfig(
  siteConfigSchema.parse(exampleConfig.sites[0]),
);
const room = { kind: "room", roomId: "guest-room" } as const;
const wholeHouse = { kind: "house" } as const;
const unassigned = { kind: "unassigned" } as const;

test("the structured editor creates titles the existing parser recognizes", () => {
  for (const [target, expected] of [
    [room, { scope: "room", roomId: "guest-room" }],
    [wholeHouse, { scope: "house" }],
    [unassigned, { scope: "unassigned_room" }],
  ] as const) {
    const title = buildStayTitle("Avery (friend)", target, house);
    expect(title).not.toBeNull();
    expect(parseEventTitle(title ?? "", house)).toMatchObject({
      ...expected,
      type: "stay",
      stayStatus: "confirmed",
    });
  }
  expect(buildStayTitle("", room, house)).toBe("Guest stays (Guest room)");
  expect(
    buildStayTitle("Avery", { kind: "room", roomId: "removed-room" }, house),
  ).toBeNull();
});

test("tentative stays round-trip for rooms, whole houses, and unassigned stays", () => {
  for (const [target, scope] of [
    [room, "room"],
    [wholeHouse, "house"],
    [unassigned, "unassigned_room"],
  ] as const) {
    const title = buildStayTitle("Avery", target, house, "tentative");
    expect(title).not.toBeNull();
    expect(parseEventTitle(title ?? "", house)).toMatchObject({
      scope,
      type: "stay",
      stayStatus: "tentative",
      guestName: "Avery",
    });
  }
});

test("calendar keywords in a guest name cannot silently change stay status or scope", () => {
  const confirmed = buildStayTitle("Avery Maybe", room, house);
  expect(confirmed).toBe("Guest stays (Guest room) — Avery Maybe");
  expect(parseEventTitle(confirmed ?? "", house)).toMatchObject({
    roomId: "guest-room",
    guestName: "Avery Maybe",
    stayStatus: "confirmed",
    visibility: "private",
  });

  const guestWithStayKeywords = buildStayTitle(
    "Avery Maybe Stay",
    room,
    house,
    "tentative",
  );
  expect(parseEventTitle(guestWithStayKeywords ?? "", house)).toMatchObject({
    guestName: "Avery Maybe Stay",
    stayStatus: "tentative",
  });

  const nameRule = {
    ...house,
    rules: [
      {
        match: "^out of japan",
        type: "stay.whole_house",
        visibility: "private",
      } as const,
      ...house.rules,
    ],
  };
  const tentative = buildStayTitle("Out of Japan", room, nameRule, "tentative");
  expect(parseEventTitle(tentative ?? "", nameRule)).toMatchObject({
    scope: "room",
    roomId: "guest-room",
    guestName: "Out of Japan",
    stayStatus: "tentative",
    visibility: "private",
  });
});

test("counts only occupied nights for the selected target and treats missing nights as unknown", () => {
  const days: StayCalendarDay[] = [
    {
      date: "2026-12-04",
      status: "partial",
      rooms: [
        { id: "guest-room", status: "free" },
        { id: "my-room", status: "occupied" },
      ],
    },
    {
      date: "2026-12-05",
      status: "tentative",
      rooms: [{ id: "guest-room", status: "tentative" }],
    },
    {
      date: "2026-12-07",
      status: "unavailable",
      rooms: [{ id: "guest-room", status: "occupied" }],
    },
  ];
  expect(
    summarizeStayNights(days, "2026-12-04", "2026-12-07", room, true),
  ).toEqual({
    free: 1,
    tentative: 1,
    occupied: 0,
    unknown: 1,
  });
  expect(
    summarizeStayNights(days, "2026-12-04", "2026-12-07", wholeHouse, true),
  ).toEqual({
    free: 0,
    tentative: 1,
    occupied: 1,
    unknown: 1,
  });
  expect(getStayNightStatus(days[0], room, false)).toBe("unknown");
  expect(getStayNightStatus(days[0], wholeHouse, false)).toBe("occupied");
});

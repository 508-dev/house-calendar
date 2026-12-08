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

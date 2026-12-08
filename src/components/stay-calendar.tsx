import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { BedDoubleIcon, CircleHelpIcon, HouseIcon } from "lucide-react";
import {
  type DateRange,
  type DayButton,
  labelDayButton,
} from "react-day-picker";
import { Calendar, CalendarDayButton } from "@/components/ui/calendar";
import { formatCalendarDate } from "@/lib/house/date";
import {
  getStayNightStatus,
  type StayCalendarDay,
  type StayNightStatus,
  type StayTarget,
  summarizeStayNights,
} from "@/lib/house/stay-form";
import type { HouseConfig } from "@/lib/house/types";
import { cn } from "@/lib/utils";

export type StayCalendarData = {
  complete: boolean;
  days: StayCalendarDay[];
  today: string;
};

const statuses = {
  free: { label: "Available", color: "bg-emerald-600" },
  occupied: { label: "Occupied", color: "bg-rose-600" },
  tentative: { label: "Tentative", color: "bg-sky-600" },
  unknown: { label: "Unknown", color: "bg-amber-600" },
} satisfies Record<StayNightStatus, { label: string; color: string }>;

const nightStatuses = ["free", "occupied", "tentative", "unknown"] as const;

function formatNightCount(count: number) {
  return `${count} ${count === 1 ? "night" : "nights"}`;
}

function StayCalendarDayButton({
  children,
  ...props
}: React.ComponentProps<typeof DayButton>) {
  const status = nightStatuses.find((status) => props.modifiers[status]);
  return (
    <CalendarDayButton
      {...props}
      className="data-[range-end=true]:bg-white data-[range-end=true]:text-[var(--app-accent-strong)] data-[range-end=true]:ring-1 data-[range-end=true]:ring-[var(--app-accent)]"
    >
      {children}
      {status && (
        <span
          aria-hidden="true"
          className={cn(
            "absolute bottom-1 h-[3px] w-3 rounded-full",
            statuses[status].color,
          )}
        />
      )}
    </CalendarDayButton>
  );
}

export function StayDatePicker({
  data,
  today,
  range,
  onRangeChange,
  target,
  targetName,
  isStay,
}: {
  data: StayCalendarData | null;
  today: string;
  range: DateRange | undefined;
  onRangeChange: (range: DateRange | undefined) => void;
  target: StayTarget | null;
  targetName: string;
  isStay: boolean;
}) {
  const days = new Map(data?.days.map((day) => [day.date, day]));
  const startLabel = isStay ? "Arrival" : "Start date";
  const endLabel = isStay ? "Checkout" : "End date";
  const count =
    range?.from && range.to
      ? differenceInCalendarDays(range.to, range.from)
      : 0;
  const getStatus = (date: Date) =>
    getStayNightStatus(
      days.get(formatCalendarDate(date)),
      target,
      data?.complete ?? false,
    );

  return (
    <div className="min-w-0 space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {[
          { label: startLabel, value: range?.from },
          { label: endLabel, value: range?.to },
        ].map(({ label, value }) => (
          <div
            key={label}
            className="rounded-xl border border-[var(--app-card-border)] bg-white/65 px-3 py-2"
          >
            <span className="block text-xs font-medium text-[var(--app-muted)]">
              {label}
            </span>
            <span className="text-sm font-semibold">
              {value ? format(value, "EEE, MMM d") : "Select date"}
            </span>
          </div>
        ))}
      </div>
      <div className="rounded-2xl border border-[var(--app-card-border)] bg-white/65 p-1">
        <Calendar
          mode="range"
          min={1}
          resetOnSelect
          selected={range}
          onSelect={onRangeChange}
          defaultMonth={range?.from ?? parseISO(today)}
          today={parseISO(today)}
          showOutsideDays={false}
          className="w-full bg-transparent [--cell-size:--spacing(8)]"
          classNames={{
            root: "w-full",
            range_end: "rounded-lg bg-transparent",
          }}
          modifiers={
            isStay
              ? Object.fromEntries(
                  nightStatuses.map((status) => [
                    status,
                    (date: Date) => getStatus(date) === status,
                  ]),
                )
              : undefined
          }
          labels={{
            labelDayButton: (date, modifiers, options, dateLib) =>
              [
                labelDayButton(date, modifiers, options, dateLib),
                modifiers.range_start && startLabel,
                modifiers.range_end && endLabel,
                isStay && statuses[getStatus(date)].label,
              ]
                .filter(Boolean)
                .join(", "),
          }}
          components={{ DayButton: StayCalendarDayButton }}
        />
      </div>
      <div
        className="text-xs font-medium text-[var(--app-muted)]"
        aria-live="polite"
      >
        {count > 0
          ? isStay &&
            `${formatNightCount(count)} · Checkout is the departure day`
          : range?.from
            ? `Select the ${endLabel.toLowerCase()}`
            : `Select ${startLabel.toLowerCase()} and ${endLabel.toLowerCase()}`}
      </div>
      {isStay && (
        <div className="space-y-1.5 border-t border-[var(--app-card-border)] pt-2">
          <p className="text-xs font-medium text-[var(--app-muted)]">
            {targetName} availability
          </p>
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--app-muted)]">
            {Object.values(statuses).map(({ label, color }) => (
              <li className="inline-flex items-center gap-1.5" key={label}>
                <span
                  className={cn("size-1.5 rounded-full", color)}
                  aria-hidden="true"
                />
                {label}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function targetValue(target: StayTarget) {
  return target.kind === "room" ? `room:${target.roomId}` : target.kind;
}

function summarizeTarget(
  data: StayCalendarData | null,
  range: DateRange | undefined,
  target: StayTarget,
) {
  if (target.kind === "unassigned") return "Choose a room later";
  if (!range?.from || !range.to) return undefined;
  const nights = summarizeStayNights(
    data?.days ?? [],
    formatCalendarDate(range.from),
    formatCalendarDate(range.to),
    target,
    data?.complete ?? false,
  );
  const notices = (["occupied", "tentative", "unknown"] as const)
    .filter((status) => nights[status] > 0)
    .map((status) => `${formatNightCount(nights[status])} ${status}`);
  return notices.length ? notices.join(" · ") : "Available for all nights";
}

export function StayAccommodation({
  rooms,
  target,
  onTargetChange,
  data,
  range,
}: {
  rooms: Pick<HouseConfig["rooms"][number], "id" | "name">[];
  target: StayTarget | null;
  onTargetChange: (newTarget: StayTarget) => void;
  data: StayCalendarData | null;
  range: DateRange | undefined;
}) {
  const options = [
    ...rooms.map((room) => ({
      label: room.name,
      target: { kind: "room" as const, roomId: room.id },
      Icon: BedDoubleIcon,
    })),
    {
      label: "Whole house",
      target: { kind: "house" as const },
      Icon: HouseIcon,
    },
    {
      label: "Unassigned",
      target: { kind: "unassigned" as const },
      Icon: CircleHelpIcon,
    },
  ];

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="mb-2 text-sm font-semibold">Accommodation</legend>
      {options.map(({ label, target: option, Icon }) => {
        const value = targetValue(option);
        const summary = summarizeTarget(data, range, option);
        return (
          <label className="block cursor-pointer" key={value}>
            <input
              className="peer sr-only"
              type="radio"
              name="accommodation"
              required
              checked={target ? targetValue(target) === value : false}
              onChange={() => onTargetChange(option)}
              value={value}
            />
            <span className="flex min-w-0 items-center gap-3 rounded-xl border border-[var(--app-card-border)] bg-white/65 px-3 py-2.5 hover:bg-white peer-checked:border-[var(--app-accent)] peer-checked:bg-emerald-50 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--app-accent)]">
              <Icon
                className="size-4 shrink-0 text-[var(--app-accent-strong)]"
                aria-hidden="true"
              />
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{label}</span>
                {summary && (
                  <span className="block text-xs text-[var(--app-muted)]">
                    {summary}
                  </span>
                )}
              </span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

import { format, parseISO } from "date-fns";
import type { ReactNode } from "react";
import { getDayStatusLabel } from "@/components/calendar-utils";
import type { CalendarDateRange } from "@/components/use-calendar-range";
import type { DailyAvailability } from "@/lib/house/types";

export function CalendarRangeSummary({
  range,
  days,
  complete,
  onClear,
  eventAction,
  statusDots,
}: {
  range: CalendarDateRange;
  days: DailyAvailability[];
  complete: boolean;
  onClear: () => void;
  eventAction?: ReactNode;
  statusDots: Record<DailyAvailability["status"], string>;
}) {
  const selected = days.filter(
    ({ date }) => date >= range.startDate && date <= range.endDate,
  );
  const first = parseISO(range.startDate);
  const last = parseISO(range.endDate);
  const sameYear = first.getFullYear() === last.getFullYear();
  const title =
    range.startDate === range.endDate
      ? format(first, "MMM d")
      : `${format(first, sameYear ? "MMM d" : "MMM d, yyyy")} – ${format(last, sameYear ? "MMM d" : "MMM d, yyyy")}`;

  return (
    <section aria-label="Selected dates" className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[var(--app-muted)]">
            Selected dates
          </p>
          <h2
            data-calendar-range-heading
            tabIndex={-1}
            className="mt-1 text-xl font-semibold tracking-tight"
          >
            {title}
          </h2>
        </div>
        <button
          type="button"
          className="min-h-10 rounded-full px-2 text-sm text-[var(--app-muted)] underline-offset-4 hover:underline focus-visible:outline-2"
          onClick={onClear}
        >
          Clear
        </button>
      </div>
      <ul
        aria-label="Availability by date"
        className="max-h-44 divide-y divide-[var(--app-card-border)] overflow-y-auto rounded-xl border border-[var(--app-card-border)] bg-white/60"
      >
        {selected.map((day) => {
          const status =
            day.status === "available" && !complete ? "unknown" : day.status;
          return (
            <li
              key={day.date}
              className="flex items-center justify-between gap-2 px-3 py-2 text-sm"
            >
              <time dateTime={day.date} className="shrink-0 font-medium">
                {format(parseISO(day.date), "EEE, MMM d")}
              </time>
              <span className="inline-flex items-center gap-1.5 text-right">
                <span
                  className={`size-2 shrink-0 rounded-full ${statusDots[status]}`}
                  aria-hidden="true"
                />
                {getDayStatusLabel({ ...day, status })}
              </span>
            </li>
          );
        })}
      </ul>
      {eventAction}
    </section>
  );
}

import { format, parseISO } from "date-fns";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "lucide-react";

type Month = { monthKey: string };

export function CalendarMonthNavigation({
  months,
  activeMonth,
  onJump,
  onToday,
}: {
  months: Month[];
  activeMonth: string;
  onJump: (monthKey: string) => void;
  onToday?: () => void;
}) {
  const activeIndex = Math.max(
    0,
    months.findIndex(({ monthKey }) => monthKey === activeMonth),
  );
  const previous = months[activeIndex - 1];
  const next = months[activeIndex + 1];
  const stepStyle =
    "grid h-11 w-11 shrink-0 place-items-center text-[var(--app-foreground)] outline-none hover:bg-[var(--app-background-strong)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--app-accent)] disabled:opacity-35 disabled:hover:bg-transparent";

  return (
    <fieldset
      aria-label="Calendar navigation"
      className="flex min-w-0 items-center gap-2"
    >
      <div className="flex min-w-0 items-stretch overflow-hidden rounded-full border border-[var(--app-card-border)] bg-white/70">
        <button
          type="button"
          className={stepStyle}
          aria-label="Previous month"
          disabled={!previous}
          onClick={() => previous && onJump(previous.monthKey)}
        >
          <ChevronLeftIcon className="size-4" aria-hidden="true" />
        </button>
        <div className="relative min-w-0 border-x border-[var(--app-card-border)]">
          <select
            className="h-11 w-full min-w-0 appearance-none truncate bg-transparent pr-6 pl-2 text-xs font-semibold sm:pr-7 sm:text-sm outline-none hover:bg-[var(--app-background-strong)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--app-accent)] sm:pl-3"
            aria-label="Jump to month"
            value={months[activeIndex]?.monthKey ?? ""}
            onChange={(event) => onJump(event.currentTarget.value)}
          >
            {months.map(({ monthKey }) => (
              <option value={monthKey} key={monthKey}>
                {format(parseISO(`${monthKey}-01`), "MMM yyyy")}
              </option>
            ))}
          </select>
          <ChevronDownIcon
            className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2"
            aria-hidden="true"
          />
        </div>
        <button
          type="button"
          className={stepStyle}
          aria-label="Next month"
          disabled={!next}
          onClick={() => next && onJump(next.monthKey)}
        >
          <ChevronRightIcon className="size-4" aria-hidden="true" />
        </button>
      </div>
      {onToday && (
        <button
          type="button"
          className="h-11 shrink-0 rounded-full px-3 text-sm font-semibold text-[var(--app-accent-strong)] outline-none hover:bg-[var(--app-accent)]/10 focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]"
          onClick={onToday}
        >
          Today
        </button>
      )}
    </fieldset>
  );
}

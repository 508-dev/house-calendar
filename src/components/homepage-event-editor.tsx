import { addDays, parseISO } from "date-fns";
import { PlusIcon } from "lucide-react";
import { type ComponentProps, lazy, Suspense } from "react";
import type { GoogleCalendarAdmin } from "@/components/google-calendar-admin";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { CalendarDateRange } from "@/components/use-calendar-range";

const EventForm = lazy(async () => ({
  default: (await import("@/components/google-calendar-admin"))
    .GoogleCalendarAdmin,
}));

export function HomepageEventEditor({
  houseName,
  range,
  ...editor
}: ComponentProps<typeof GoogleCalendarAdmin> & {
  houseName: string;
  range?: CalendarDateRange;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant={range ? "default" : "ghost"}
          className={
            range
              ? "h-11 rounded-full px-4"
              : "h-11 rounded-full px-3 text-[var(--app-accent-strong)] hover:bg-[var(--app-accent)]/10"
          }
        >
          <PlusIcon aria-hidden="true" />
          {range ? "Create event for these dates" : "New event"}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)] rounded-2xl bg-[var(--app-card)] p-0 sm:max-w-[48rem]">
        <DialogHeader className="border-b px-5 pt-5 pb-4 pr-12">
          <DialogTitle className="text-xl font-semibold">New event</DialogTitle>
          <DialogDescription>
            {houseName} · {editor.house.timezone}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto px-5 pt-1 pb-5">
          <Suspense
            fallback={
              <p role="status" className="py-3 text-sm">
                Loading event form…
              </p>
            }
          >
            <EventForm
              {...editor}
              inDialog
              initialStayDates={
                range
                  ? {
                      from: parseISO(range.startDate),
                      to: addDays(parseISO(range.endDate), 1),
                    }
                  : undefined
              }
            />
          </Suspense>
        </div>
      </DialogContent>
    </Dialog>
  );
}

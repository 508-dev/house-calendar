import { type MouseEvent, type PointerEvent, useRef, useState } from "react";

export type CalendarDateRange = { startDate: string; endDate: string };

function orderedRange(first: string, last: string): CalendarDateRange {
  return first <= last
    ? { startDate: first, endDate: last }
    : { startDate: last, endDate: first };
}

function dateAt(grid: HTMLDivElement, target: EventTarget | null) {
  const cell =
    target instanceof Element
      ? target.closest<HTMLElement>("[data-calendar-date]")
      : null;
  return cell && grid.contains(cell) ? cell.dataset.calendarDate : undefined;
}

export function useCalendarRange(enabled: boolean, onStart: () => void) {
  const [range, setRange] = useState<CalendarDateRange>();
  const [draft, setDraft] = useState<CalendarDateRange>();
  const [picking, setPicking] = useState(false);
  const [firstDate, setFirstDate] = useState<string>();
  const drag = useRef<{
    id: number;
    first: string;
    last: string;
    moved: boolean;
  }>(null);
  const ignoreClick = useRef(false);

  function clear() {
    setRange(undefined);
    setDraft(undefined);
    setPicking(false);
    setFirstDate(undefined);
    drag.current = null;
  }

  function chooseDate(date: string) {
    if (!picking) return false;
    if (!firstDate) {
      setFirstDate(date);
      return true;
    }
    setRange(orderedRange(firstDate, date));
    setFirstDate(undefined);
    setPicking(false);
    return true;
  }

  function togglePicker() {
    if (picking) {
      setPicking(false);
      setFirstDate(undefined);
    } else {
      clear();
      onStart();
      setPicking(true);
    }
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    ignoreClick.current = false;
    if (
      picking ||
      event.pointerType === "touch" ||
      event.button !== 0 ||
      !event.isPrimary
    )
      return;
    const date = dateAt(event.currentTarget, event.target);
    if (date)
      drag.current = {
        id: event.pointerId,
        first: date,
        last: date,
        moved: false,
      };
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const pointer = drag.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    const date = dateAt(
      event.currentTarget,
      document.elementFromPoint(event.clientX, event.clientY),
    );
    if (!date || date === pointer.last) return;

    if (!pointer.moved) {
      event.currentTarget.setPointerCapture(event.pointerId);
      pointer.moved = true;
      onStart();
    }
    pointer.last = date;
    setDraft(orderedRange(pointer.first, pointer.last));
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const pointer = drag.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    drag.current = null;
    if (!pointer.moved) return;
    ignoreClick.current = true;
    setRange(orderedRange(pointer.first, pointer.last));
    setDraft(undefined);
  }

  function cancelDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    setDraft(undefined);
  }

  function onPointerLeave(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current?.moved) cancelDrag(event);
  }

  function onClickCapture(event: MouseEvent<HTMLDivElement>) {
    if (ignoreClick.current && event.detail > 0) {
      ignoreClick.current = false;
      event.stopPropagation();
    }
  }

  return {
    range: draft ?? range,
    firstDate,
    picking,
    dragging: Boolean(draft),
    clear,
    chooseDate,
    togglePicker,
    handlers: enabled
      ? {
          onPointerDown,
          onPointerMove,
          onPointerUp,
          onPointerLeave,
          onPointerCancel: cancelDrag,
          onLostPointerCapture: cancelDrag,
          onClickCapture,
        }
      : undefined,
  };
}

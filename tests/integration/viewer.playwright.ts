import { expect, type Page, test } from "@playwright/test";
import { format, parse } from "date-fns";

function selectedDatePanel(page: Page) {
  return page.locator("aside section").filter({ hasText: "Selected date" });
}

function upcomingBusyDaysPanel(page: Page) {
  return page
    .locator("aside section")
    .filter({ hasText: "Upcoming busy days" });
}

function firstLine(text: string): string {
  return (
    text
      .split("\n")
      .map((line) => line.trim())
      .find(Boolean) ?? ""
  );
}

function panelDateFromAriaLabel(ariaLabel: string | null): string {
  const match = ariaLabel?.match(/^([A-Z][a-z]+ \d{1,2}, 20\d{2})\./);

  expect(match?.[1]).toBeTruthy();

  return format(parse(match?.[1] ?? "", "MMMM d, yyyy", new Date()), "MMM d");
}

async function waitForCalendarHydration(page: Page, siteId = "tokyo") {
  await expect(page).toHaveURL(
    new RegExp(`/${siteId}#date=\\d{4}-\\d{2}-\\d{2}$`),
  );
}

test("viewer redirects to the default house and switches between houses", async ({
  page,
}) => {
  await page.goto("/");

  await waitForCalendarHydration(page);
  await expect(
    page.getByRole("heading", { exact: true, name: "Tokyo House" }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "House switcher" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { exact: true, name: "Tokyo House" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("View only", { exact: true })).toBeVisible();

  await page.getByRole("link", { exact: true, name: "Taiwan House" }).click();

  await expect(page).toHaveURL(/\/taiwan(?:#date=\d{4}-\d{2}-\d{2})?$/);
  await expect(
    page.getByRole("heading", { exact: true, name: "Taiwan House" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { exact: true, name: "Taiwan House" }),
  ).toHaveAttribute("aria-current", "page");
});

test("selecting an upcoming busy day updates the selected date and hash", async ({
  page,
}) => {
  await page.goto("/tokyo");
  await waitForCalendarHydration(page);

  const initialHash = new URL(page.url()).hash;
  const initialSelectedDate = await selectedDatePanel(page)
    .getByRole("heading")
    .innerText();
  const busyButtons = upcomingBusyDaysPanel(page).getByRole("button");
  await expect(busyButtons.first()).toBeVisible();

  let busyButton = busyButtons.first();
  let selectedDate = "";

  for (let index = 0; index < (await busyButtons.count()); index += 1) {
    const candidateButton = busyButtons.nth(index);
    const candidateDate = firstLine(await candidateButton.innerText());

    if (candidateDate && candidateDate !== initialSelectedDate) {
      busyButton = candidateButton;
      selectedDate = candidateDate;
      break;
    }
  }

  expect(
    selectedDate,
    "expected an upcoming busy day different from the initially selected date",
  ).not.toBe("");

  await busyButton.click();

  await expect(
    selectedDatePanel(page).getByRole("heading", {
      exact: true,
      name: selectedDate,
    }),
  ).toBeVisible();
  await expect.poll(() => new URL(page.url()).hash).not.toBe(initialHash);
  expect(new URL(page.url()).hash).toMatch(/^#date=\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByRole("button", { pressed: true })).toHaveCount(1);
});

test("clicking a calendar day opens the day preview and updates selection", async ({
  page,
}) => {
  await page.goto("/tokyo");
  await waitForCalendarHydration(page);

  const calendarDay = page
    .getByRole("button", { name: /^[A-Z][a-z]+ \d{1,2}, 20\d{2}\. / })
    .first();
  await expect(calendarDay).toBeVisible();

  const ariaLabel = await calendarDay.getAttribute("aria-label");
  const selectedDate = panelDateFromAriaLabel(ariaLabel);

  await calendarDay.click();

  await expect(
    selectedDatePanel(page).getByRole("heading", {
      exact: true,
      name: selectedDate,
    }),
  ).toBeVisible();
  await expect(
    page.locator("div.fixed").filter({
      has: page.getByRole("heading", { exact: true, name: selectedDate }),
    }),
  ).toBeVisible();
});

test("the month selector scrolls the calendar without changing the selected day", async ({
  page,
}) => {
  await page.goto("/tokyo");
  await waitForCalendarHydration(page);
  const selector = page.getByRole("combobox", { name: "Jump to month" });
  const scroller = page.locator("[data-calendar-scroll]");
  const initialHash = new URL(page.url()).hash;
  const initialMonth = await selector.inputValue();
  const lastMonth = await selector
    .locator("option")
    .last()
    .getAttribute("value");
  if (!lastMonth || lastMonth === initialMonth)
    throw new Error("Expected more than one visible month.");

  await expect(
    page.getByRole("button", { name: "Previous month" }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "New event" })).toHaveCount(0);
  await selector.selectOption(lastMonth);
  await expect(selector).toHaveValue(lastMonth);
  await expect(page.getByRole("button", { name: "Next month" })).toBeDisabled();
  await expect
    .poll(() => scroller.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(0);
  expect(new URL(page.url()).hash).toBe(initialHash);
  await expect(
    page.locator(
      `[data-calendar-date="${initialHash.slice("#date=".length)}"]`,
    ),
  ).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(selector).not.toHaveValue(lastMonth);
  await selector.selectOption(lastMonth);
  await scroller.evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect(selector).toHaveValue(initialMonth);
  expect(new URL(page.url()).hash).toBe(initialHash);

  await selector.selectOption(lastMonth);
  await page.getByRole("button", { name: "Today" }).click();
  await expect(selector).toHaveValue(initialMonth);
  expect(new URL(page.url()).hash).toBe(initialHash);
});

test("a date link opens its month on mobile and the controls fit above the grid", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await page.goto("/tokyo");
  await waitForCalendarHydration(page);
  const month = await page
    .getByRole("combobox", { name: "Jump to month" })
    .locator("option")
    .last()
    .getAttribute("value");
  if (!month) throw new Error("Expected a month option.");
  const date = `${month}-01`;
  await page.goto(`/tokyo#date=${date}`);
  await expect(
    page.getByRole("combobox", { name: "Jump to month" }),
  ).toHaveValue(month);
  await expect(page.locator(`[data-calendar-date="${date}"]`)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "Today" })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
});

test("dragging across dates in reverse shows each day's status and preserves the date link", async ({
  page,
}) => {
  await page.goto("/tokyo");
  await waitForCalendarHydration(page);
  const originalHash = new URL(page.url()).hash;
  const dates = page.locator("[data-calendar-date]");
  const first = dates.nth(2);
  const last = dates.nth(5);
  const start = await last.boundingBox();
  const end = await first.boundingBox();
  if (!start || !end) throw new Error("Expected visible dates for dragging.");

  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, {
    steps: 10,
  });
  await page.mouse.up();

  const summary = page.getByRole("region", { name: "Selected dates" });
  await expect(summary.getByRole("listitem")).toHaveCount(4);
  await expect(
    summary.getByRole("listitem").first().locator("time"),
  ).toHaveAttribute(
    "datetime",
    (await first.getAttribute("data-calendar-date")) ?? "",
  );
  await expect(
    summary.getByRole("listitem").last().locator("time"),
  ).toHaveAttribute(
    "datetime",
    (await last.getAttribute("data-calendar-date")) ?? "",
  );
  for (let index = 2; index <= 5; index++) {
    await expect(dates.nth(index)).toHaveAttribute("aria-pressed", "true");
  }
  await expect(
    summary.getByRole("button", { name: "Create event for these dates" }),
  ).toHaveCount(0);
  expect(new URL(page.url()).hash).toBe(originalHash);

  await summary.getByRole("button", { name: "Clear" }).click();
  await expect(summary).toHaveCount(0);
  await expect(selectedDatePanel(page)).toBeVisible();
});

test("touch viewers can pick both endpoints without dragging", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 375, height: 790 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await page.goto("/tokyo");
    await waitForCalendarHydration(page);
    const picker = page.getByRole("button", { name: "Select dates" });
    await picker.tap();
    await expect(page.getByText("Choose the first date.")).toBeVisible();
    const dates = page.locator("[data-calendar-date]");
    await dates.nth(1).tap();
    await expect(page.getByText("Choose the last date.")).toBeVisible();
    await dates.nth(3).tap();
    const summary = page.getByRole("region", { name: "Selected dates" });
    await expect(summary.getByRole("listitem")).toHaveCount(3);
    await expect(picker).toHaveAttribute("aria-pressed", "false");
  } finally {
    await context.close();
  }
});

test("keyboard selection moves focus to the range summary", async ({
  page,
}) => {
  await page.goto("/tokyo");
  await waitForCalendarHydration(page);
  const picker = page.getByRole("button", { name: "Select dates" });
  await picker.focus();
  await picker.press("Enter");
  const dates = page.locator("[data-calendar-date]");
  for (const index of [1, 3]) {
    await dates.nth(index).focus();
    await dates.nth(index).press("Enter");
  }
  const range = page.getByRole("region", { name: "Selected dates" });
  await expect(range.getByRole("heading")).toBeFocused();
  await range.getByRole("button", { name: "Clear" }).click();
  await expect(picker).toBeFocused();
});

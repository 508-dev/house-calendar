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

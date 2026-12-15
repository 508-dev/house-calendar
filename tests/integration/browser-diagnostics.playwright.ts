import { expect, type Page, test } from "@playwright/test";

test.beforeEach(() => {
  test.skip(
    process.env.PLAYWRIGHT_DIAGNOSTICS_FIXTURE !== "1",
    "Requires the local diagnostics fixture.",
  );
});

async function listenForDiagnostics(page: Page) {
  await page.route("**/api/browser-diagnostics", (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.addInitScript(() => {
    const send = window.fetch.bind(window);
    const diagnostics: string[] = [];
    Object.defineProperty(window, "testDiagnostics", { value: diagnostics });
    Object.defineProperty(window, "fetch", {
      value: (input: RequestInfo | URL, init?: RequestInit) => {
        if (input === "/api/browser-diagnostics") {
          diagnostics.push(
            new Headers(init?.headers).get("X-House-Diagnostic") ?? "",
          );
        }
        return send(input, init);
      },
    });
  });
}

async function raiseBrowserError(page: Page) {
  return page.evaluate(() => {
    window.dispatchEvent(
      new ErrorEvent("error", {
        message: "Private guest details in the error",
        filename: "https://house.example.test/private-calendar",
        error: new Error("Private guest details in the stack"),
      }),
    );
    return [
      ...(window as unknown as { testDiagnostics: string[] }).testDiagnostics,
    ];
  });
}

test("browser diagnostics require consent and stop after withdrawal", async ({
  page,
}, testInfo) => {
  await listenForDiagnostics(page);
  const hydrationWarnings: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && message.text().includes("hydrated but")) {
      hydrationWarnings.push(message.text());
    }
  });
  await page.goto("/tokyo");
  const preferences = page.getByRole("button", { name: "Browser diagnostics" });
  await preferences.click();
  const dialog = page.getByRole("dialog", { name: "Browser diagnostics" });

  await expect(dialog.getByText("Off for this browser")).toBeVisible();
  await dialog.screenshot({
    path: testInfo.outputPath("browser-diagnostics.png"),
    animations: "disabled",
    scale: "css",
  });
  expect(await raiseBrowserError(page)).toEqual([]);
  await dialog.getByRole("button", { name: "Decline" }).click();
  expect(await raiseBrowserError(page)).toEqual([]);

  await page.reload();
  await preferences.click();
  await expect(dialog.getByText("Off for this browser")).toBeVisible();
  expect(await raiseBrowserError(page)).toEqual([]);

  await dialog.getByRole("button", { name: "Allow" }).click();
  await expect(dialog.getByText("On for this browser")).toBeVisible();
  const outgoing = page.waitForRequest("**/api/browser-diagnostics");
  expect(await raiseBrowserError(page)).toEqual(["browser_uncaught_error"]);
  const request = await outgoing;
  expect(request.postData()).toBeNull();
  expect(request.headers()["x-house-diagnostic"]).toBe(
    "browser_uncaught_error",
  );
  expect(request.headers().referer).toBeUndefined();

  await dialog.getByRole("button", { name: "Turn off" }).click();
  await expect(dialog.getByText("Off for this browser")).toBeVisible();
  const afterWithdrawal = await page.evaluate(() => {
    window.dispatchEvent(
      new PromiseRejectionEvent("unhandledrejection", {
        promise: Promise.resolve(),
        reason: "Private data after withdrawing",
      }),
    );
    return [
      ...(window as unknown as { testDiagnostics: string[] }).testDiagnostics,
    ];
  });
  expect(afterWithdrawal).toEqual(["browser_uncaught_error"]);
  expect(hydrationWarnings).toEqual([]);
});

test("Global Privacy Control overrides an existing allow choice", async ({
  baseURL,
  page,
}) => {
  await listenForDiagnostics(page);
  await page.context().addCookies([
    {
      name: "house_browser_diagnostics",
      value: "v1.allow",
      url: new URL("/", baseURL).href,
    },
  ]);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true });
  });
  await page.goto("/tokyo");
  await page.getByRole("button", { name: "Browser diagnostics" }).click();
  const dialog = page.getByRole("dialog", { name: "Browser diagnostics" });
  await expect(
    dialog.getByText("Off · Global Privacy Control is active"),
  ).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Allow" })).toHaveCount(0);
  expect(await raiseBrowserError(page)).toEqual([]);
});
